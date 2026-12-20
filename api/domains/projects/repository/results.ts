import type { Database } from "bun:sqlite";
import type { ProjectRequest } from "../contracts";
import { message, readRequest } from "./index";

export type ProjectQuestion = {
	id: string;
	projectId: string;
	requestId: string;
	executionId: string;
	taskId: string;
	prompt: string;
	options?: string[];
	kind?: "question" | "permission";
	deadline: number;
	createdAt: string;
	automatic?: { answer: string; conditionId: string };
};
export type Evidence = {
	ref: string;
	kind: "read" | "edit" | "check" | "edit_conflict";
	targetRevision: string;
	inputDigest?: string;
	editDigest?: string;
	verificationBasis?: string;
	path?: string;
	passed?: boolean;
	exitCode?: number;
	check?: { executable: string; args: string[]; cwd: string };
};
export type ProjectReport = {
	id: string;
	projectId: string;
	requestId: string;
	versionId: string;
	conversationId: string;
	createdAt: string;
	status: "completed" | "remaining";
	body: string;
};
type QuestionRow = Omit<
	ProjectQuestion,
	"prompt" | "options" | "kind" | "automatic"
> & {
	details: string;
	replyId: string | null;
	delivery: "waiting" | "ready" | "sent" | "closed";
	automaticAnswer: string | null;
	conditionId: string | null;
};
const fields = `id,project_id AS projectId,request_id AS requestId,execution_id AS executionId,task_id AS taskId,
	details,deadline,created_at AS createdAt,reply_id AS replyId,delivery,automatic_answer AS automaticAnswer,condition_id AS conditionId`;
function withDetails<T extends QuestionRow>({ details, ...row }: T) {
	const content: Pick<ProjectQuestion, "prompt" | "options" | "kind"> =
		JSON.parse(details);
	return { ...row, ...content };
}
export function saveQuestion(db: Database, value: ProjectQuestion) {
	const {
		id,
		projectId,
		requestId,
		executionId,
		taskId,
		deadline,
		createdAt,
		automatic,
		...details
	} = value;
	db.run(
		`INSERT INTO project_questions(id,project_id,request_id,execution_id,task_id,details,deadline,created_at,automatic_answer,condition_id,delivery)
		VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
		[
			id,
			projectId,
			requestId,
			executionId,
			taskId,
			JSON.stringify(details),
			deadline,
			createdAt,
			automatic?.answer ?? null,
			automatic?.conditionId ?? null,
			automatic ? "ready" : "waiting",
		],
	);
}
export function pendingQuestion(
	db: Database,
	projectId: string,
	requestId: string,
	now: number,
) {
	const row = db
		.query<QuestionRow, [string, string, number]>(
			`SELECT ${fields} FROM project_questions WHERE project_id=? AND request_id=? AND
		 deadline>? AND delivery='waiting'
		 ORDER BY json_extract(details,'$.kind')='permission', rowid LIMIT 1`,
		)
		.get(projectId, requestId, now);
	return row ? withDetails(row) : null;
}
export function deliveredAnswers(
	db: Database,
	projectId: string,
	taskId: string,
) {
	return sentAnswers(db, projectId, taskId, "task_id");
}
export function requestAnswers(
	db: Database,
	projectId: string,
	requestId: string,
) {
	return sentAnswers(db, projectId, requestId, "request_id");
}
function sentAnswers(
	db: Database,
	projectId: string,
	id: string,
	column: "task_id" | "request_id",
) {
	return db
		.query<{ id: string; details: string; answer: string }, [string, string]>(
			`SELECT q.id, q.details, COALESCE(m.text,q.automatic_answer) AS answer FROM project_questions q LEFT JOIN project_messages m ON m.id=q.reply_id
		 WHERE q.project_id=? AND q.${column}=? AND q.delivery='sent' ORDER BY q.rowid`,
		)
		.all(projectId, id)
		.map(({ id, details, answer }) => ({
			id,
			prompt: (JSON.parse(details) as { prompt: string }).prompt,
			answer,
		}));
}
export function questionCount(db: Database, projectId: string, taskId: string) {
	return (
		db
			.query<{ n: number }, [string, string]>(
				"SELECT count(*) AS n FROM project_questions WHERE project_id=? AND task_id=?",
			)
			.get(projectId, taskId)?.n ?? 0
	);
}
export function answerQuestion(
	db: Database,
	owner: string,
	input: {
		projectId: string;
		requestId: string;
		replyId: string;
		conversationId: string;
		contactGeneration: number;
		questionId: string;
	},
	now: number,
) {
	const request = readRequest(db, input.projectId, input.requestId);
	const reply = message(db, owner, input.replyId);
	if (
		!request ||
		request.conversationId !== input.conversationId ||
		request.contactGeneration !== input.contactGeneration ||
		reply?.requestId !== request.id ||
		reply.conversationId !== request.conversationId
	)
		return false;
	const question = pendingQuestion(db, request.projectId, request.id, now);
	if (
		!question ||
		question.id !== input.questionId ||
		question.kind === "permission" ||
		question.delivery !== "waiting"
	)
		return false;
	return (
		db.run(
			`UPDATE project_questions SET reply_id=?,delivery='ready' WHERE id=? AND delivery='waiting'`,
			[reply.id, question.id],
		).changes === 1
	);
}
export function questionForExecution(
	db: Database,
	executionId: string,
	questionId: string,
) {
	const row = db
		.query<QuestionRow & { answer: string | null }, [string, string]>(
			`SELECT q.${fields
				.split(",")
				.map((part) => part.trim())
				.join(
					",q.",
				)}, COALESCE(m.text,q.automatic_answer) AS answer FROM project_questions q
		 LEFT JOIN project_messages m ON m.id=q.reply_id WHERE q.execution_id=? AND q.id=?`,
		)
		.get(executionId, questionId);
	return row ? withDetails(row) : null;
}
export function closeQuestion(
	db: Database,
	id: string,
	state: "sent" | "closed",
) {
	db.run(
		`UPDATE project_questions SET delivery=?, answered_at=CASE WHEN ?='sent' THEN ? ELSE answered_at END
		WHERE id=? AND delivery IN ('waiting','ready')`,
		[state, state, new Date().toISOString(), id],
	);
}
export function automaticAnswers(
	db: Database,
	projectId: string,
	requestId: string,
) {
	return db
		.query<{ answer: string; conditionId: string }, [string, string]>(
			`SELECT automatic_answer AS answer, condition_id AS conditionId FROM project_questions
		 WHERE project_id=? AND request_id=? AND answered_at IS NOT NULL AND automatic_answer IS NOT NULL`,
		)
		.all(projectId, requestId);
}
export function resultEvidence(
	db: Database,
	projectId: string,
	executionId: string,
	evidence: Evidence[],
	requestId: string,
) {
	db.run(
		`INSERT INTO project_task_evidence(project_id,execution_id,receipt,request_id) VALUES(?,?,?,?)
		ON CONFLICT(project_id,execution_id) DO UPDATE SET receipt=excluded.receipt,request_id=excluded.request_id`,
		[projectId, executionId, JSON.stringify(evidence), requestId],
	);
}
export function evidenceOf(
	db: Database,
	projectId: string,
	executionId: string,
): Evidence[] {
	const row = db
		.query<{ receipt: string }, [string, string]>(
			`SELECT receipt FROM project_task_evidence WHERE project_id=? AND execution_id=?`,
		)
		.get(projectId, executionId);
	return row ? JSON.parse(row.receipt) : [];
}

type RepairRef = {
	priorEditExecutionId: string;
	checkExecutionId: string;
	checkRef: string;
};

export function repairForExecution(
	db: Database,
	projectId: string,
	executionId: string,
) {
	return db
		.query<
			RepairRef & { editExecutionId: string; expiresAt: number },
			[string, string]
		>(
			`
		SELECT prior_edit_execution_id AS priorEditExecutionId,
			check_execution_id AS checkExecutionId, check_ref AS checkRef,
			r.edit_execution_id AS editExecutionId, r.expires_at AS expiresAt
		FROM project_repair_executions e JOIN project_repairs r
		ON e.project_id=r.project_id AND e.edit_execution_id=r.edit_execution_id
		WHERE e.project_id=? AND e.execution_id=?
	`,
		)
		.get(projectId, executionId);
}

export function linkRepairExecution(
	db: Database,
	projectId: string,
	editExecutionId: string,
	executionId: string,
) {
	db.run("INSERT INTO project_repair_executions VALUES(?,?,?)", [
		projectId,
		editExecutionId,
		executionId,
	]);
}

export function reserveRepair(
	db: Database,
	run: { projectId: string; requestId: string; versionId: string },
	delegation: { id: string; maxAttempts: number; expiresAt: number },
	repair: RepairRef & { findingKey: string; editExecutionId: string },
) {
	const count =
		db
			.query<{ count: number }, [string, string, string, string]>(
				`
		SELECT count(*) AS count FROM project_repairs WHERE project_id=? AND request_id=? AND version_id=? AND delegation_id=?
	`,
			)
			.get(run.projectId, run.requestId, run.versionId, delegation.id)?.count ??
		0;
	if (count >= delegation.maxAttempts) return false;
	return (
		db.run(
			`
		INSERT INTO project_repairs VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
	`,
			[
				run.projectId,
				run.requestId,
				run.versionId,
				delegation.id,
				repair.findingKey,
				repair.editExecutionId,
				repair.priorEditExecutionId,
				repair.checkExecutionId,
				repair.checkRef,
				delegation.expiresAt,
			],
		).changes === 1
	);
}
const reportFields = `id,project_id AS projectId,request_id AS requestId,version_id AS versionId,
	conversation_id AS conversationId,created_at AS createdAt,status,body`;
export function reports(db: Database, projectId: string) {
	return db
		.query<ProjectReport, [string]>(
			`SELECT ${reportFields} FROM project_reports
		WHERE project_id=? ORDER BY rowid DESC`,
		)
		.all(projectId);
}
export function conversationReports(
	db: Database,
	owner: string,
	conversationId: string,
) {
	return db
		.query<ProjectReport, [string, string]>(
			`SELECT ${reportFields
				.split(",")
				.map((part) => "r." + part.trim())
				.join(",")}
		FROM project_reports r JOIN projects p ON p.id=r.project_id WHERE p.owner=? AND r.conversation_id=? ORDER BY r.rowid`,
		)
		.all(owner, conversationId);
}
export type ReportCondition = {
	conditionId: string;
	confirmed: boolean;
	proof: {
		ref: string;
		targetRevision?: string;
		executionId: string;
		passed: boolean;
		exitCode?: number;
	}[];
};
export function reportConditions(db: Database, id: string) {
	return db
		.query<{ conditionId: string; confirmed: number; proof: string }, [string]>(
			"SELECT condition_id AS conditionId,confirmed,proof FROM project_report_conditions WHERE report_id=?",
		)
		.all(id)
		.map((c) => ({
			...c,
			confirmed: !!c.confirmed,
			proof: JSON.parse(c.proof) as ReportCondition["proof"],
		}));
}
export function saveReport(
	db: Database,
	request: ProjectRequest,
	versionId: string,
	status: ProjectReport["status"],
	body: string,
	createdAt: string,
	conditions: ReportCondition[] = [],
) {
	const id = crypto.randomUUID();
	const result = db.run(
		`INSERT INTO project_reports VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(request_id) DO NOTHING`,
		[
			id,
			request.projectId,
			request.id,
			versionId,
			request.conversationId,
			createdAt,
			status,
			body,
		],
	);
	if (!result.changes) {
		const existing = db
			.query<{ id: string }, [string, string]>(
				"SELECT id FROM project_reports WHERE request_id=? AND project_id=?",
			)
			.get(request.id, request.projectId);
		if (!existing) throw new Error("project_revision_changed");
		return { id: existing.id, created: false };
	}
	for (const c of conditions)
		db.run("INSERT INTO project_report_conditions VALUES(?,?,?,?)", [
			id,
			c.conditionId,
			Number(c.confirmed),
			JSON.stringify(c.proof),
		]);
	return { id, created: true };
}
