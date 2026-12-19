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
		 deadline>? AND delivery IN ('waiting','ready') ORDER BY rowid LIMIT 1`,
		)
		.get(projectId, requestId, now);
	return row ? withDetails(row) : null;
}
export function deliveredAnswers(
	db: Database,
	projectId: string,
	taskId: string,
) {
	return db
		.query<{ id: string; details: string; answer: string }, [string, string]>(
			`SELECT q.id, q.details, COALESCE(m.text,q.automatic_answer) AS answer FROM project_questions q LEFT JOIN project_messages m ON m.id=q.reply_id
		 WHERE q.project_id=? AND q.task_id=? AND q.delivery='sent' ORDER BY q.rowid`,
		)
		.all(projectId, taskId)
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
) {
	db.run(
		`INSERT INTO project_task_evidence VALUES(?,?,?) ON CONFLICT(project_id,execution_id)
		DO UPDATE SET receipt=excluded.receipt`,
		[projectId, executionId, JSON.stringify(evidence)],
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
export function saveReport(
	db: Database,
	request: ProjectRequest,
	versionId: string,
	status: ProjectReport["status"],
	body: string,
	createdAt: string,
) {
	const id = crypto.randomUUID();
	db.run(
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
}

export function distillation(db: Database, projectId: string) {
	const row = db
		.query<{ content: string }, [string]>(
			"SELECT content FROM project_distillations WHERE project_id=?",
		)
		.get(projectId);
	return row
		? (JSON.parse(row.content) as {
				body: string;
				sources: Array<{ kind: string; id: string }>;
			})
		: null;
}
