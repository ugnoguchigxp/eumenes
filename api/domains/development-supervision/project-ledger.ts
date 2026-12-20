import type { Database } from "bun:sqlite";
import type { Migration } from "../../infrastructure/sqlite";

export const projectSupervisionTables = [
	"development_supervision_project_runs",
	"development_supervision_project_tasks",
] as const;
export const projectSupervisionMigration: Migration = {
	id: "development-supervision/0003-project",
	after: ["development-supervision/0002-owner"],
	sql: `
		CREATE TABLE development_supervision_project_runs (
			id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL UNIQUE, version_id TEXT NOT NULL,
			deadline INTEGER NOT NULL, settled INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0
		);
		CREATE TABLE development_supervision_project_tasks (
			id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES development_supervision_project_runs(id),
			item_id TEXT NOT NULL, workspace TEXT NOT NULL, assignee TEXT NOT NULL,
			execution_id TEXT NOT NULL UNIQUE, state TEXT NOT NULL, observed INTEGER NOT NULL,
			seq INTEGER NOT NULL DEFAULT -1, question_id TEXT,
			UNIQUE(run_id, item_id),
			CHECK(state IN ('queued','starting','running','waiting','unknown','finished','failed','stopped'))
		);
		CREATE INDEX development_supervision_project_open ON development_supervision_project_runs(settled);
	`,
};
export type ProjectRunRef = {
	id: string;
	projectId: string;
	requestId: string;
	versionId: string;
	deadline: number;
	settled: number;
	revoked: number;
};
export type ProjectTaskState =
	| "queued"
	| "starting"
	| "running"
	| "waiting"
	| "unknown"
	| "finished"
	| "failed"
	| "stopped";
export type ProjectTaskRef = {
	id: string;
	runId: string;
	itemId: string;
	workspace: string;
	assignee: "claude-code" | "codex-cli";
	executionId: string;
	state: ProjectTaskState;
	observed: number;
	seq: number;
	questionId: string | null;
};
const columns = `id, project_id AS projectId, request_id AS requestId, version_id AS versionId, deadline, settled, revoked`;
const taskColumns = `id, run_id AS runId, item_id AS itemId, workspace, assignee, execution_id AS executionId,
	state, observed, seq, question_id AS questionId`;

export const projectTaskTerminal = (task: ProjectTaskRef) =>
	task.state === "finished" ||
	task.state === "failed" ||
	task.state === "stopped";

export const projectSupervision = {
	workspaceHistory(db: Database, workspace: string) {
		return db
			.query<
				{
					projectId: string;
					requestId: string;
					versionId: string;
					runId: string;
					itemId: string;
					executionId: string;
					state: string;
					seq: number;
				},
				[string]
			>(
				`
 SELECT r.project_id AS projectId,r.request_id AS requestId,r.version_id AS versionId,t.run_id AS runId,t.item_id AS itemId,t.execution_id AS executionId,t.state,t.seq FROM development_supervision_project_tasks t JOIN development_supervision_project_runs r ON r.id=t.run_id WHERE t.workspace=? ORDER BY t.rowid`,
			)
			.all(workspace);
	},
	accept(
		db: Database,
		input: {
			projectId: string;
			requestId: string;
			versionId: string;
			deadline: number;
			tasks: Array<{
				id: string;
				workspaceRef: string;
				assignee: ProjectTaskRef["assignee"];
			}>;
		},
		at: number,
	) {
		const id = crypto.randomUUID();
		db.run(
			`INSERT INTO development_supervision_project_runs(id, project_id, request_id, version_id, deadline)
			VALUES(?,?,?,?,?)`,
			[id, input.projectId, input.requestId, input.versionId, input.deadline],
		);
		for (const task of input.tasks)
			db.run(
				`INSERT INTO development_supervision_project_tasks(id, run_id, item_id, workspace, assignee, execution_id, state, observed)
			 VALUES(?,?,?,?,?,?,'queued',?)`,
				[
					crypto.randomUUID(),
					id,
					task.id,
					task.workspaceRef,
					task.assignee,
					crypto.randomUUID(),
					at,
				],
			);
		return id;
	},
	byId(db: Database, id: string) {
		return db
			.query<ProjectRunRef, [string]>(
				`SELECT ${columns} FROM development_supervision_project_runs WHERE id=?`,
			)
			.get(id);
	},
	open(db: Database, projectId?: string) {
		return db
			.query<ProjectRunRef, [string | null, string | null]>(
				`SELECT ${columns} FROM development_supervision_project_runs
			WHERE settled=0 AND (? IS NULL OR project_id=?) ORDER BY rowid`,
			)
			.all(projectId ?? null, projectId ?? null);
	},
	tasks(db: Database, runId: string) {
		return db
			.query<ProjectTaskRef, [string]>(
				`SELECT ${taskColumns}
			FROM development_supervision_project_tasks WHERE run_id=? ORDER BY rowid`,
			)
			.all(runId);
	},
	completedWorkspaceTasks(
		db: Database,
		projectId: string,
		requestId: string,
		workspace: string,
	): ProjectTaskRef[] {
		const run = db
			.query<{ id: string }, [string, string]>(
				`
			SELECT id FROM development_supervision_project_runs
			WHERE project_id=? AND request_id=? AND settled=1 AND revoked=0
		`,
			)
			.get(projectId, requestId);
		return run
			? projectSupervision
					.tasks(db, run.id)
					.filter(
						(task) => task.workspace === workspace && task.state === "finished",
					)
			: [];
	},
	executionsForRequest(db: Database, projectId: string, requestId: string) {
		return db
			.query<{ id: string }, [string, string]>(
				`
			SELECT t.execution_id AS id FROM development_supervision_project_tasks t
			JOIN development_supervision_project_runs r ON r.id=t.run_id
			WHERE r.project_id=? AND r.request_id=?
		`,
			)
			.all(projectId, requestId)
			.map(({ id }) => id);
	},
	task(db: Database, id: string) {
		return db
			.query<ProjectTaskRef, [string]>(
				`SELECT ${taskColumns}
			FROM development_supervision_project_tasks WHERE id=?`,
			)
			.get(id);
	},
	taskByExecution(db: Database, executionId: string) {
		return db
			.query<ProjectTaskRef, [string]>(
				`
			SELECT ${taskColumns} FROM development_supervision_project_tasks WHERE execution_id=?
		`,
			)
			.get(executionId);
	},
	workspaceBusy(db: Database, workspace: string) {
		return !!db
			.query(
				`
			SELECT 1 FROM development_supervision_project_tasks t
			JOIN development_supervision_project_runs r ON r.id=t.run_id
			WHERE t.workspace=? AND r.settled=0 AND t.state NOT IN ('finished','failed','stopped')
			LIMIT 1
		`,
			)
			.get(workspace);
	},
	update(
		db: Database,
		task: ProjectTaskRef,
		next: {
			state: ProjectTaskState;
			seq?: number;
			questionId?: string | null;
			executionId?: string;
		},
		at: number,
	) {
		return (
			db.run(
				`UPDATE development_supervision_project_tasks
			SET state=?, seq=?, question_id=?, execution_id=?, observed=?
			WHERE id=? AND state=? AND seq=? AND execution_id=?`,
				[
					next.state,
					next.seq ?? task.seq,
					next.questionId ?? null,
					next.executionId ?? task.executionId,
					at,
					task.id,
					task.state,
					task.seq,
					task.executionId,
				],
			).changes === 1
		);
	},
	revoke(db: Database, projectId: string) {
		db.run(
			"UPDATE development_supervision_project_runs SET revoked=1 WHERE project_id=? AND settled=0",
			[projectId],
		);
	},
	cancel(db: Database, projectId: string, requestId: string) {
		return (
			db.run(
				"UPDATE development_supervision_project_runs SET revoked=1 WHERE project_id=? AND request_id=? AND settled=0",
				[projectId, requestId],
			).changes > 0
		);
	},
	settle(db: Database, id: string) {
		db.run(
			"UPDATE development_supervision_project_runs SET settled=1 WHERE id=?",
			[id],
		);
	},
};
