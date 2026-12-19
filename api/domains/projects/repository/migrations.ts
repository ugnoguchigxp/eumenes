import type { Migration } from "../../../infrastructure/sqlite";

export const migrations: readonly Migration[] = [
	{
		id: "projects/0001-init",
		after: ["conversation/0001-init"],
		sql: `
		CREATE TABLE projects (
			id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
			purpose TEXT NOT NULL, updated_at TEXT NOT NULL
		);
		CREATE INDEX projects_by_owner ON projects(owner, updated_at DESC);
		CREATE TABLE project_intake (
			owner TEXT NOT NULL, id TEXT NOT NULL, conversation_id TEXT NOT NULL,
			digest TEXT NOT NULL, body TEXT, route TEXT NOT NULL DEFAULT 'pending',
			project_id TEXT, requested_project_id TEXT, message_id TEXT, reply_to TEXT,
			created_at TEXT NOT NULL,
			PRIMARY KEY(owner, id),
			CHECK(route IN ('pending', 'project', 'forgotten')),
			CHECK((route = 'pending') = (body IS NOT NULL))
		);
		CREATE INDEX project_intake_pending ON project_intake(owner, conversation_id, route);
		CREATE TABLE project_requests (
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			id TEXT NOT NULL, input_id TEXT NOT NULL UNIQUE, conversation_id TEXT NOT NULL,
			contact_generation INTEGER NOT NULL DEFAULT 0, previous_id TEXT,
			presentation_id TEXT, version_id TEXT,
			PRIMARY KEY(project_id, id),
			FOREIGN KEY(project_id, previous_id) REFERENCES project_requests(project_id, id)
		);
		CREATE TABLE project_messages (
			ordinal INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
			project_id TEXT NOT NULL, request_id TEXT NOT NULL,
			conversation_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL,
			created_at TEXT NOT NULL,
			CHECK(role IN ('user', 'assistant')),
			FOREIGN KEY(project_id, request_id) REFERENCES project_requests(project_id, id) ON DELETE CASCADE
		);
		CREATE INDEX project_messages_by_conversation ON project_messages(conversation_id, created_at);
		CREATE TABLE project_document_versions (
			id TEXT NOT NULL, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
			previous_id TEXT, hash TEXT NOT NULL, document TEXT NOT NULL,
			PRIMARY KEY(project_id, id),
			FOREIGN KEY(project_id, request_id) REFERENCES project_requests(project_id, id) ON DELETE CASCADE,
			FOREIGN KEY(project_id, previous_id) REFERENCES project_document_versions(project_id, id)
		);
		CREATE TABLE project_presentations (
			id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
			version_id TEXT NOT NULL, conversation_id TEXT NOT NULL, contact_generation INTEGER NOT NULL,
			after_message INTEGER NOT NULL,
			FOREIGN KEY(project_id, request_id) REFERENCES project_requests(project_id, id) ON DELETE CASCADE,
			FOREIGN KEY(project_id, version_id) REFERENCES project_document_versions(project_id, id) ON DELETE CASCADE
		);
		CREATE TABLE project_approvals (
			id TEXT PRIMARY KEY, presentation_id TEXT NOT NULL UNIQUE REFERENCES project_presentations(id) ON DELETE CASCADE,
			reply_id TEXT NOT NULL REFERENCES project_messages(id) ON DELETE CASCADE,
			digest TEXT NOT NULL, decision TEXT NOT NULL, delegations TEXT NOT NULL,
			execution_ref TEXT
		);
	`,
	},
];
