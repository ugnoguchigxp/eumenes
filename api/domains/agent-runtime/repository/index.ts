import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { AcquisitionMode, Task, TaskDto } from "../contracts";
import { taskExecutionMigration } from "./executions";
export const migration = `
CREATE TABLE agent_tasks(id TEXT PRIMARY KEY,kind TEXT NOT NULL,root_run_id TEXT NOT NULL,parent_task_id TEXT,package_revision_id TEXT,input_json TEXT,state TEXT NOT NULL,phase TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,cancel_epoch INTEGER NOT NULL DEFAULT 0,data_epoch INTEGER NOT NULL DEFAULT 0,report_state TEXT NOT NULL DEFAULT 'none',report_task_id TEXT,current_step INTEGER NOT NULL DEFAULT 0,deadline INTEGER NOT NULL,model_calls INTEGER NOT NULL DEFAULT 0,tool_calls INTEGER NOT NULL DEFAULT 0,json_repairs INTEGER NOT NULL DEFAULT 0,refinements INTEGER NOT NULL DEFAULT 0,job_id TEXT,invocation_id TEXT,error_code TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE UNIQUE INDEX agent_root_once ON agent_tasks(root_run_id) WHERE kind='coordinator';
CREATE TABLE agent_steps(id TEXT PRIMARY KEY,task_id TEXT NOT NULL,ordinal INTEGER NOT NULL,state TEXT NOT NULL,job_id TEXT NOT NULL,inference_request_id TEXT,manifest_digest TEXT,action_kind TEXT,error_code TEXT,UNIQUE(task_id,ordinal));
CREATE TABLE agent_task_bindings(task_id TEXT NOT NULL,kind TEXT NOT NULL,revision_id TEXT NOT NULL,hash TEXT NOT NULL,PRIMARY KEY(task_id,revision_id));
CREATE TABLE agent_reports(task_id TEXT PRIMARY KEY,report_json TEXT NOT NULL,report_digest TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE agent_events(id TEXT PRIMARY KEY,task_id TEXT NOT NULL,root_run_id TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,answer_job_id TEXT,created_at INTEGER NOT NULL,consumed_at INTEGER,UNIQUE(task_id,kind));
CREATE INDEX agent_waiting ON agent_tasks(state,deadline);
`;
/** Appended migration: acquisition-plan JSON, host/model step origin, safe projection storage. */
export const acquisitionMigration = `
ALTER TABLE agent_tasks ADD COLUMN acquisition_plan_json TEXT;
ALTER TABLE agent_tasks ADD COLUMN acquisition_binding_json TEXT;
ALTER TABLE agent_steps ADD COLUMN action_origin TEXT NOT NULL DEFAULT 'model';
ALTER TABLE agent_reports ADD COLUMN safe_projection_json TEXT;
ALTER TABLE agent_reports ADD COLUMN safe_projection_digest TEXT;
ALTER TABLE agent_reports ADD COLUMN acquisition_binding_json TEXT;
`;
export const actionResultMigration = `
CREATE TABLE agent_action_results (
  task_id TEXT PRIMARY KEY,
  invocation_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  receipt_digest TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`;
export const get = (db: Database, id: string) =>
	db.query("SELECT * FROM agent_tasks WHERE id=?").get(id) as Task | null;
const executionScopeColumn = new WeakMap<Database, boolean>();
export const hasExecutionScope = (db: Database) => {
	if (executionScopeColumn.get(db)) return true;
	const ready = (
		db.query("PRAGMA table_info(agent_tasks)").all() as { name: string }[]
	).some((c) => c.name === "execution_call_id");
	if (ready) executionScopeColumn.set(db, true);
	return ready;
};
export const byRoot = (db: Database, id: string) =>
	db
		.query(
			`SELECT * FROM agent_tasks WHERE root_run_id=? AND kind='coordinator'${hasExecutionScope(db) ? " AND execution_call_id IS NULL" : ""}`,
		)
		.get(id) as Task | null;
/** A worker's own coordinator, independent of the originating conversation run. */
export const taskRoot = (db: Database, task: Task) =>
	task.parent_task_id ? get(db, task.parent_task_id) : task;
export const byExecutionCall = (db: Database, callId: string) =>
	db
		.query(
			"SELECT * FROM agent_tasks WHERE kind='coordinator' AND execution_call_id=?",
		)
		.get(callId) as Task | null;
/** Coordinators that are not yet in a terminal state. */
export const activeCoordinators = (db: Database) =>
	db
		.query(
			"SELECT * FROM agent_tasks WHERE kind='coordinator' AND state NOT IN ('completed','failed','cancelled','interrupted')",
		)
		.all() as Task[];
/** Removes the stored reports of every task of one root run. */
export const deleteReports = (db: Database, rootRunId: string) =>
	db
		.query(
			"DELETE FROM agent_reports WHERE task_id IN (SELECT id FROM agent_tasks WHERE root_run_id=?)",
		)
		.run(rootRunId);
function acquisitionMode(t: Task): AcquisitionMode | null {
	try {
		if (t.acquisition_binding_json) {
			const b = JSON.parse(t.acquisition_binding_json);
			// A site failure replaced the saved route with a fresh search on this child.
			if ((b.replacements ?? 0) >= 1) return "rediscover";
			const k = b.initialAction?.kind;
			return k === "host-lookup"
				? "search"
				: k === "candidate-import"
					? "candidate"
					: k === "direct-invoke"
						? "cached"
						: null;
		}
		if (t.acquisition_plan_json) {
			const k = JSON.parse(t.acquisition_plan_json).kind;
			return k === "search-first"
				? "search"
				: k === "candidate"
					? "candidate"
					: k === "direct"
						? "cached"
						: null;
		}
	} catch {
		return null;
	}
	return null;
}
export const dto = (t: Task): TaskDto => ({
	id: t.id,
	kind: t.kind,
	rootRunId: t.root_run_id,
	parentTaskId: t.parent_task_id,
	packageRevisionId: t.package_revision_id,
	status: t.state,
	phase: t.phase,
	modelCalls: t.model_calls,
	toolCalls: t.tool_calls,
	errorCode: t.error_code,
	createdAt: new Date(t.created_at).toISOString(),
	deadlineAt: new Date(t.deadline).toISOString(),
	reportState: t.report_state,
	acquisitionMode: acquisitionMode(t),
});
export function update(
	db: Database,
	t: Task,
	state: string,
	phase = state,
	errorCode: string | null = null,
) {
	if (
		db
			.query(
				"UPDATE agent_tasks SET state=?,phase=?,error_code=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?",
			)
			.run(state, phase, errorCode, Date.now(), t.id, t.revision).changes !== 1
	)
		throw new Error("task_changed");
	return get(db, t.id)!;
}

/** Named migrations of this domain; the SQL above is frozen once deployed. */
const explorationMigration = `ALTER TABLE agent_tasks ADD COLUMN exploration_json TEXT;`;
export const requirementsMigration = `
CREATE TABLE agent_requirement_contracts(task_id TEXT PRIMARY KEY,version INTEGER NOT NULL,contract_json TEXT NOT NULL,contract_digest TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE agent_requirement_drafts(task_id TEXT PRIMARY KEY,contract_digest TEXT NOT NULL,draft_json TEXT NOT NULL,draft_digest TEXT NOT NULL,state TEXT NOT NULL,verification_json TEXT,verification_digest TEXT,created_at INTEGER NOT NULL);
`;
// Repair diagnostics are step state; the task input stays as created.
export const controlRepairMigration = `ALTER TABLE agent_tasks ADD COLUMN control_repair_json TEXT;`;
// Resources a sub-agent read and the links it reported (resource-uri plan §6): task state, not task input.
export const resourcesMigration = `ALTER TABLE agent_tasks ADD COLUMN resources_json TEXT;`;
export const migrations: readonly Migration[] = [
	{ id: "agent-runtime/0001-init", sql: migration },
	{ id: "agent-runtime/0002-acquisition", sql: acquisitionMigration },
	{ id: "agent-runtime/0003-action-result", sql: actionResultMigration },
	{
		id: "agent-runtime/0004-exploration",
		sql: explorationMigration,
		after: ["agent-runtime/0003-action-result"],
	},
	{
		id: "agent-runtime/0005-requirements",
		sql: requirementsMigration,
		after: ["agent-runtime/0004-exploration"],
	},
	{
		id: "agent-runtime/0006-control-repair",
		sql: controlRepairMigration,
		after: ["agent-runtime/0005-requirements"],
	},
	{
		id: "agent-runtime/0007-task-executions",
		sql: taskExecutionMigration,
		after: ["agent-runtime/0006-control-repair"],
	},
	{
		id: "agent-runtime/0008-execution-children",
		sql: `DROP INDEX agent_root_once;
ALTER TABLE agent_tasks ADD COLUMN execution_call_id TEXT;
CREATE UNIQUE INDEX agent_root_once ON agent_tasks(root_run_id) WHERE kind='coordinator' AND execution_call_id IS NULL;
CREATE UNIQUE INDEX agent_execution_call_once ON agent_tasks(execution_call_id) WHERE kind='coordinator' AND execution_call_id IS NOT NULL;
CREATE TABLE agent_execution_model_reservations(id TEXT PRIMARY KEY,task_id TEXT NOT NULL,allocation INTEGER NOT NULL);`,
		after: ["agent-runtime/0007-task-executions"],
	},
	{
		// Result notices once held for the agency layer (the relay was retired; 0011 drops the table).
		id: "agent-runtime/0009-execution-reports",
		sql: `CREATE TABLE agent_execution_reports(event_id TEXT PRIMARY KEY,execution_id TEXT NOT NULL,conversation_id TEXT NOT NULL,state TEXT NOT NULL,held_at INTEGER NOT NULL,released_at INTEGER);
CREATE INDEX agent_execution_reports_conversation ON agent_execution_reports(conversation_id,state);`,
		after: ["agent-runtime/0008-execution-children"],
	},
	{
		// The held reports are read on every commit (agency watch): a partial index keeps that lookup small.
		id: "agent-runtime/0010-execution-reports-held",
		sql: `CREATE INDEX agent_execution_reports_held ON agent_execution_reports(held_at) WHERE state='held';`,
		after: ["agent-runtime/0009-execution-reports"],
	},
	{
		// Result notices are no longer held for the agency (the conversation reports finished work from its TODO
		// ledger): a notice still held is sent as an ordinary one, and the table goes.
		id: "agent-runtime/0011-drop-execution-reports",
		sql: `UPDATE agent_execution_events SET state='pending' WHERE state='accepted' AND id IN (SELECT event_id FROM agent_execution_reports WHERE state='held');
DROP TABLE agent_execution_reports;`,
		after: ["agent-runtime/0010-execution-reports-held"],
	},
	{
		id: "agent-runtime/0012-task-resources",
		sql: resourcesMigration,
		after: ["agent-runtime/0011-drop-execution-reports"],
	},
];
