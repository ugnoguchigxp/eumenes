import type { Database } from "bun:sqlite";
import type {
	ApprovalInput,
	IntakeInput,
	ProjectMessage,
	ProjectRequest,
	ProjectSummary,
	ProjectVersion,
} from "../contracts";

type IntakeRow = {
	requestId: string;
	conversationId: string;
	digest: string;
	body: string | null;
	route: "pending" | "project" | "forgotten";
	projectId: string | null;
	requestedProjectId: string | null;
	replyTo: string | null;
	messageId: string | null;
	createdAt: string;
};
export function intake(db: Database, owner: string, requestId: string) {
	return db
		.query<IntakeRow, [string, string]>(
			`
		SELECT id AS requestId, conversation_id AS conversationId, digest, body, route,
			project_id AS projectId, requested_project_id AS requestedProjectId, reply_to AS replyTo,
			message_id AS messageId, created_at AS createdAt
		FROM project_intake WHERE owner = ? AND id = ?
	`,
		)
		.get(owner, requestId);
}
export function stage(
	db: Database,
	owner: string,
	input: IntakeInput,
	digest: string,
	at: string,
) {
	db.run(
		`INSERT INTO project_intake(owner, id, conversation_id, digest, body, requested_project_id, created_at, reply_to)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner, id) DO NOTHING`,
		[
			owner,
			input.requestId,
			input.conversationId,
			digest,
			input.text,
			input.projectId ?? null,
			at,
			input.replyTo ? JSON.stringify(input.replyTo) : null,
		],
	);
	return intake(db, owner, input.requestId)!;
}
export function resolveIntake(
	db: Database,
	owner: string,
	id: string,
	ref: { projectId: string; messageId: string },
) {
	db.run(
		`UPDATE project_intake SET body = NULL, reply_to = NULL, route = 'project', project_id = ?, message_id = ?
		WHERE owner = ? AND id = ? AND route = 'pending'`,
		[ref.projectId, ref.messageId, owner, id],
	);
}
export function insertProject(
	db: Database,
	owner: string,
	project: ProjectSummary,
) {
	db.run(
		`INSERT INTO projects(id, owner, title, purpose, updated_at) VALUES (?, ?, ?, ?, ?)`,
		[project.id, owner, project.title, project.purpose, project.updatedAt],
	);
}
export function listProjects(db: Database, owner: string, query = "") {
	return db
		.query<ProjectSummary, [string, string]>(
			`
		SELECT id, title, purpose, updated_at AS updatedAt
		FROM projects WHERE owner = ? AND instr(lower(title || ' ' || purpose), lower(?)) > 0
		ORDER BY updated_at DESC, id`,
		)
		.all(owner, query);
}
export function readProject(db: Database, owner: string, id: string) {
	return db
		.query<ProjectSummary, [string, string]>(
			`
		SELECT id, title, purpose, updated_at AS updatedAt FROM projects WHERE owner = ? AND id = ?
	`,
		)
		.get(owner, id);
}
export function touchProject(db: Database, id: string, at: string) {
	db.run("UPDATE projects SET updated_at = ? WHERE id = ?", [at, id]);
}

const requestFields = `id, project_id AS projectId, input_id AS inputId, conversation_id AS conversationId,
	contact_generation AS contactGeneration, presentation_id AS presentationId, version_id AS versionId,
	previous_id AS previousId`;
export function insertRequest(db: Database, request: ProjectRequest) {
	db.run(
		`INSERT INTO project_requests(project_id, id, input_id, conversation_id, previous_id)
		VALUES (?, ?, ?, ?, ?)`,
		[
			request.projectId,
			request.id,
			request.inputId,
			request.conversationId,
			request.previousId,
		],
	);
}
export function requests(db: Database, projectId: string) {
	return db
		.query<ProjectRequest, [string]>(
			`
		SELECT ${requestFields} FROM project_requests WHERE project_id = ? ORDER BY rowid DESC
	`,
		)
		.all(projectId);
}
export function readRequest(db: Database, projectId: string, id: string) {
	return db
		.query<ProjectRequest, [string, string]>(
			`
		SELECT ${requestFields} FROM project_requests WHERE project_id = ? AND id = ?
	`,
		)
		.get(projectId, id);
}
const messageFields = `m.id, m.project_id AS projectId, m.request_id AS requestId,
	m.conversation_id AS conversationId, m.role, m.text, m.created_at AS createdAt`;
export function insertMessage(db: Database, m: ProjectMessage) {
	db.run(
		`INSERT INTO project_messages(id, project_id, request_id, conversation_id, role, text, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		[
			m.id,
			m.projectId,
			m.requestId,
			m.conversationId,
			m.role,
			m.text,
			m.createdAt,
		],
	);
}
export function message(db: Database, owner: string, id: string) {
	return db
		.query<ProjectMessage, [string, string]>(
			`
		SELECT ${messageFields} FROM project_messages m JOIN projects p ON p.id = m.project_id
		WHERE p.owner = ? AND m.id = ?`,
		)
		.get(owner, id);
}
export function conversationMessages(db: Database, owner: string, id: string) {
	return db
		.query<ProjectMessage, [string, string]>(
			`
		SELECT ${messageFields} FROM project_messages m JOIN projects p ON p.id = m.project_id
		WHERE p.owner = ? AND m.conversation_id = ? ORDER BY m.rowid`,
		)
		.all(owner, id);
}
export function projectMessages(db: Database, id: string) {
	return db
		.query<ProjectMessage, [string]>(
			`
		SELECT ${messageFields} FROM project_messages m WHERE m.project_id = ? ORDER BY m.rowid
	`,
		)
		.all(id);
}

export function insertVersion(db: Database, version: ProjectVersion) {
	db.run(
		`INSERT INTO project_document_versions(id, project_id, request_id, previous_id, hash, document)
		VALUES (?, ?, ?, ?, ?, ?)`,
		[
			version.id,
			version.projectId,
			version.requestId,
			version.previousId,
			version.hash,
			JSON.stringify(version.payload),
		],
	);
}
export function versions(db: Database, projectId: string) {
	return db
		.query<Omit<ProjectVersion, "payload"> & { document: string }, [string]>(
			`
		SELECT id, project_id AS projectId, request_id AS requestId, previous_id AS previousId, hash, document
		FROM project_document_versions WHERE project_id = ? ORDER BY rowid DESC`,
		)
		.all(projectId)
		.map(({ document, ...row }): ProjectVersion => ({
			...row,
			payload: JSON.parse(document),
		}));
}
export function present(
	db: Database,
	request: ProjectRequest,
	versionId: string,
	id: string,
) {
	db.run(
		`INSERT INTO project_presentations(id, project_id, request_id, version_id, conversation_id, contact_generation, after_message)
		VALUES (?, ?, ?, ?, ?, ?, COALESCE((SELECT max(rowid) FROM project_messages), 0))`,
		[
			id,
			request.projectId,
			request.id,
			versionId,
			request.conversationId,
			request.contactGeneration,
		],
	);
	db.run(
		`UPDATE project_requests SET version_id = ?, presentation_id = ? WHERE project_id = ? AND id = ?`,
		[versionId, id, request.projectId, request.id],
	);
}
export function replyFollowsPresentation(
	db: Database,
	replyId: string,
	presentationId: string,
) {
	return !!db
		.query<{ id: string }, [string, string]>(
			`
		SELECT m.id FROM project_messages m JOIN project_presentations p
			ON p.project_id = m.project_id AND p.request_id = m.request_id AND p.conversation_id = m.conversation_id
		WHERE m.id = ? AND p.id = ? AND m.rowid > p.after_message`,
		)
		.get(replyId, presentationId);
}
export function moveContact(
	db: Database,
	request: ProjectRequest,
	conversationId: string,
) {
	db.run(
		`UPDATE project_requests SET conversation_id = ?, contact_generation = contact_generation + 1,
		presentation_id = NULL WHERE project_id = ? AND id = ?`,
		[conversationId, request.projectId, request.id],
	);
}
export function approval(db: Database, id: string) {
	return db
		.query<{ digest: string; executionRef: string | null }, [string]>(
			`
		SELECT digest, execution_ref AS executionRef FROM project_approvals WHERE id = ?`,
		)
		.get(id);
}
export function decisionByPresentation(db: Database, id: string) {
	return db
		.query<
			{ decision: ApprovalInput["decision"]; executionRef: string | null },
			[string]
		>(
			`
		SELECT decision, execution_ref AS executionRef FROM project_approvals WHERE presentation_id = ?`,
		)
		.get(id);
}
export function executionAccepted(db: Database, request: ProjectRequest) {
	return !!db
		.query<{ id: string }, [string, string]>(
			`
		SELECT a.id FROM project_approvals a JOIN project_presentations p ON p.id = a.presentation_id
		WHERE p.project_id = ? AND p.request_id = ? AND a.execution_ref IS NOT NULL LIMIT 1
	`,
		)
		.get(request.projectId, request.id);
}
export function insertApproval(
	db: Database,
	value: ApprovalInput,
	digest: string,
	executionRef: string | null,
) {
	db.run(
		`INSERT INTO project_approvals(id, presentation_id, reply_id, digest, decision, delegations, execution_ref)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		[
			value.operationId,
			value.presentationId,
			value.replyId,
			digest,
			value.decision,
			JSON.stringify(value.delegations),
			executionRef,
		],
	);
}
export function eraseProject(db: Database, id: string) {
	db.run(
		`UPDATE project_intake SET route = 'forgotten', digest = '', body = NULL, message_id = NULL, reply_to = NULL,
		requested_project_id = NULL, project_id = NULL WHERE project_id = ? OR requested_project_id = ?`,
		[id, id],
	);
	db.run(`DELETE FROM projects WHERE id = ?`, [id]);
}
