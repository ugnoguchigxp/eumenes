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
			project_id TEXT, requested_project_id TEXT, message_id TEXT,
			created_at TEXT NOT NULL,
			PRIMARY KEY(owner, id),
			CHECK(route IN ('pending', 'general', 'project', 'forgotten')),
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
			id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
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
			FOREIGN KEY(project_id, request_id) REFERENCES project_requests(project_id, id) ON DELETE CASCADE,
			FOREIGN KEY(project_id, version_id) REFERENCES project_document_versions(project_id, id) ON DELETE CASCADE
		);
		CREATE TABLE project_approvals (
			id TEXT PRIMARY KEY, presentation_id TEXT NOT NULL UNIQUE REFERENCES project_presentations(id) ON DELETE CASCADE,
			reply_id TEXT NOT NULL REFERENCES project_messages(id) ON DELETE CASCADE,
			digest TEXT NOT NULL, decision TEXT NOT NULL, delegations TEXT NOT NULL,
			execution_ref TEXT
		);
		CREATE TABLE project_distillations (
			project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
			content TEXT NOT NULL, source_digest TEXT NOT NULL
		);
	`,
	},
	{
		id: "projects/0002-approval-reply-order",
		after: ["projects/0001-init"],
		sql: `
		ALTER TABLE project_intake ADD COLUMN reply_to TEXT;
		ALTER TABLE project_presentations ADD COLUMN after_message INTEGER NOT NULL DEFAULT 0;
		-- Old presentations have no reply boundary. Existing approvals are preserved,
		-- and a new decision needs a reply recorded after this migration.
		UPDATE project_presentations
		SET after_message = COALESCE((SELECT max(rowid) FROM project_messages), 0);

		CREATE TABLE project_messages_next (
			ordinal INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
			project_id TEXT NOT NULL, request_id TEXT NOT NULL,
			conversation_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL,
			created_at TEXT NOT NULL,
			CHECK(role IN ('user', 'assistant')),
			FOREIGN KEY(project_id, request_id) REFERENCES project_requests(project_id, id) ON DELETE CASCADE
		);
		INSERT INTO project_messages_next(ordinal, id, project_id, request_id, conversation_id, role, text, created_at)
		SELECT rowid, id, project_id, request_id, conversation_id, role, text, created_at
		FROM project_messages ORDER BY rowid;

		CREATE TABLE project_approvals_next (
			id TEXT PRIMARY KEY, presentation_id TEXT NOT NULL UNIQUE REFERENCES project_presentations(id) ON DELETE CASCADE,
			reply_id TEXT NOT NULL REFERENCES project_messages_next(id) ON DELETE CASCADE,
			digest TEXT NOT NULL, decision TEXT NOT NULL, delegations TEXT NOT NULL,
			execution_ref TEXT
		);
		INSERT INTO project_approvals_next(rowid, id, presentation_id, reply_id, digest, decision, delegations, execution_ref)
		SELECT rowid, id, presentation_id, reply_id, digest, decision, delegations, execution_ref
		FROM project_approvals;

		-- Replace the dependent table first, retaining foreign-key checks throughout.
		DROP TABLE project_approvals;
		DROP TABLE project_messages;
		ALTER TABLE project_messages_next RENAME TO project_messages;
		ALTER TABLE project_approvals_next RENAME TO project_approvals;
		CREATE INDEX project_messages_by_conversation ON project_messages(conversation_id, created_at);
	`,
	},
	{
		id: "projects/0003-conversation-turn",
		after: ["projects/0002-approval-reply-order"],
		sql: `
		CREATE TABLE project_turn_responses (
			owner TEXT NOT NULL, intake_id TEXT NOT NULL, message_id TEXT NOT NULL,
			PRIMARY KEY(owner, intake_id),
			FOREIGN KEY(owner, intake_id) REFERENCES project_intake(owner,id),
			FOREIGN KEY(message_id) REFERENCES project_messages(id) ON DELETE CASCADE
		);
		CREATE TABLE project_message_documents (
			message_id TEXT PRIMARY KEY REFERENCES project_messages(id) ON DELETE CASCADE,
			project_id TEXT NOT NULL, version_id TEXT NOT NULL,
			FOREIGN KEY(project_id, version_id) REFERENCES project_document_versions(project_id,id) ON DELETE CASCADE
		);
		`,
	},
	{
		id: "projects/0004-project-observations",
		after: ["projects/0003-conversation-turn"],
		sql: `
		CREATE TABLE project_questions (
			id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
			execution_id TEXT NOT NULL, task_id TEXT NOT NULL, details TEXT NOT NULL, deadline INTEGER NOT NULL,
			reply_id TEXT REFERENCES project_messages(id), delivery TEXT NOT NULL DEFAULT 'waiting',
			FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE
		);
		CREATE INDEX project_questions_request ON project_questions(project_id,request_id,delivery);
		CREATE TABLE project_task_evidence (
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			execution_id TEXT NOT NULL, receipt TEXT NOT NULL,
			PRIMARY KEY(project_id,execution_id)
		);
		CREATE TABLE project_reports (
			id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL UNIQUE,
			version_id TEXT NOT NULL, conversation_id TEXT NOT NULL, created_at TEXT NOT NULL,
			status TEXT NOT NULL, body TEXT NOT NULL,
			FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE,
			FOREIGN KEY(project_id,version_id) REFERENCES project_document_versions(project_id,id) ON DELETE CASCADE
		);
		`,
	},
	{
		id: "projects/0005-question-answers",
		after: ["projects/0004-project-observations"],
		// project_questions was empty when its answer columns came: it is recreated with them.
		sql: `
		DROP INDEX project_questions_request;
		DROP TABLE project_questions;
		CREATE TABLE project_questions (
			id TEXT PRIMARY KEY, project_id TEXT NOT NULL, request_id TEXT NOT NULL,
			execution_id TEXT NOT NULL, task_id TEXT NOT NULL, details TEXT NOT NULL, deadline INTEGER NOT NULL,
			created_at TEXT NOT NULL, answered_at TEXT, automatic_answer TEXT, condition_id TEXT,
			reply_id TEXT REFERENCES project_messages(id), delivery TEXT NOT NULL DEFAULT 'waiting',
			FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE
		);
		CREATE INDEX project_questions_request ON project_questions(project_id,request_id,delivery);
		`,
	},
	{
		id: "projects/0005-distillation-work",
		after: ["projects/0004-project-observations"],
		sql: `
 CREATE TABLE project_distillation_work (
   report_id TEXT PRIMARY KEY REFERENCES project_reports(id) ON DELETE CASCADE,
   due_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
 );
 `,
	},
	{
		id: "projects/0006-turn-actions",
		after: [
			"projects/0005-question-answers",
			"projects/0005-distillation-work",
		],
		sql: `
		CREATE TABLE project_turn_actions (
			owner TEXT NOT NULL, intake_id TEXT NOT NULL, action TEXT NOT NULL,
			PRIMARY KEY(owner,intake_id),
			FOREIGN KEY(owner,intake_id) REFERENCES project_intake(owner,id)
		);
		`,
	},
	{
		id: "projects/0007-folders",
		after: ["projects/0006-turn-actions"],
		sql: `
		CREATE TABLE project_folders (
			id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, root TEXT NOT NULL,
			identity TEXT NOT NULL, retired_at TEXT
		);
		CREATE UNIQUE INDEX project_folders_active_path ON project_folders(owner,root) WHERE retired_at IS NULL;
		CREATE UNIQUE INDEX project_folders_active_identity ON project_folders(owner,identity) WHERE retired_at IS NULL;
		CREATE TABLE project_folder_links (
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			folder_id TEXT NOT NULL REFERENCES project_folders(id),
			is_default INTEGER NOT NULL CHECK(is_default IN (0,1)),
			PRIMARY KEY(project_id,folder_id)
		);
		CREATE UNIQUE INDEX project_folders_one_default ON project_folder_links(project_id) WHERE is_default=1;
		CREATE TABLE project_request_folders (
			project_id TEXT NOT NULL, request_id TEXT NOT NULL,
			folder_id TEXT NOT NULL REFERENCES project_folders(id),
			PRIMARY KEY(project_id,request_id),
			FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE
		);
		`,
	},
	{
		id: "projects/0008-remove-distillation",
		after: ["projects/0007-folders"],
		sql: `
		DROP TABLE project_distillation_work;
		DROP TABLE project_distillations;
		`,
	},
	{
		id: "projects/0009-repair-receipts",
		after: ["projects/0008-remove-distillation"],
		sql: `
		CREATE TABLE project_repairs (
			project_id TEXT NOT NULL,
			request_id TEXT NOT NULL,
			version_id TEXT NOT NULL,
			delegation_id TEXT NOT NULL,
			finding_key TEXT NOT NULL,
			edit_execution_id TEXT NOT NULL,
			prior_edit_execution_id TEXT NOT NULL,
			check_execution_id TEXT NOT NULL,
			check_ref TEXT NOT NULL,
			expires_at INTEGER NOT NULL,
			PRIMARY KEY(project_id,request_id,finding_key),
			UNIQUE(project_id,edit_execution_id),
			FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE
		);
		CREATE TABLE project_repair_executions (
			project_id TEXT NOT NULL,
			edit_execution_id TEXT NOT NULL,
			execution_id TEXT NOT NULL,
			PRIMARY KEY(project_id,execution_id),
			FOREIGN KEY(project_id,edit_execution_id)
				REFERENCES project_repairs(project_id,edit_execution_id) ON DELETE CASCADE
		);
		`,
	},
	{
		id: "projects/0010-source-state",
		after: ["projects/0009-repair-receipts"],
		sql: `
		CREATE TABLE project_request_controls (
			project_id TEXT NOT NULL,
			request_id TEXT NOT NULL,
			state TEXT NOT NULL CHECK(state IN ('superseded','withdrawn')),
			PRIMARY KEY(project_id,request_id),
			FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE
		);
		ALTER TABLE project_task_evidence ADD COLUMN request_id TEXT;
		CREATE INDEX project_evidence_request ON project_task_evidence(project_id,request_id);
		`,
	},
	{
		id: "projects/0011-turn-operation-result",
		after: ["projects/0010-source-state"],
		sql: "ALTER TABLE project_turn_actions ADD COLUMN result TEXT;",
	},
	{
		id: "projects/0012-requirements-question",
		after: ["projects/0011-turn-operation-result"],
		sql: `ALTER TABLE project_requests ADD COLUMN requirements_question_id TEXT
			REFERENCES project_messages(id) ON DELETE SET NULL;`,
	},
	{
		id: "projects/0013-directory-baseline",
		after: ["projects/0011-turn-operation-result"],
		sql: "ALTER TABLE project_document_versions ADD COLUMN directory_baseline TEXT;",
	},
	{
		id: "projects/0014-conversation",
		after: [
			"projects/0012-requirements-question",
			"projects/0013-directory-baseline",
		],
		sql: `
 CREATE TABLE project_consultations(
 id TEXT PRIMARY KEY,owner TEXT NOT NULL, conversation_id TEXT NOT NULL,
 project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,request_id TEXT,generation INTEGER,
 revision INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0,
 FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE);
 CREATE INDEX project_consultation_window ON project_consultations(owner,conversation_id,closed);
 CREATE TABLE project_plan_jobs(
 id TEXT PRIMARY KEY, job_key TEXT NOT NULL,project_id TEXT NOT NULL,request_id TEXT NOT NULL,
 status TEXT NOT NULL,version_id TEXT,publication TEXT, created_at TEXT NOT NULL,
 FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE);
 CREATE UNIQUE INDEX project_plan_inflight ON project_plan_jobs(job_key) WHERE status IN ('queued','running');
 CREATE TABLE project_run_states(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL,intake_id TEXT NOT NULL,
 run_id TEXT UNIQUE, conversation_id TEXT NOT NULL, status TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0,
 publication TEXT NOT NULL, envelope TEXT NOT NULL, digest TEXT NOT NULL,
 consultation_id TEXT REFERENCES project_consultations(id) ON DELETE CASCADE,
 plan_id TEXT REFERENCES project_plan_jobs(id) ON DELETE SET NULL, presentation TEXT,
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL, UNIQUE(owner,intake_id),
 FOREIGN KEY(owner,intake_id) REFERENCES project_intake(owner,id));
 CREATE INDEX project_run_window ON project_run_states(owner,conversation_id,seq);
 CREATE TABLE project_consultation_turns(
 seq INTEGER PRIMARY KEY REFERENCES project_run_states(seq) ON DELETE CASCADE,
 consultation_id TEXT NOT NULL REFERENCES project_consultations(id) ON DELETE CASCADE,
 input_id TEXT NOT NULL UNIQUE, input TEXT,answer_id TEXT UNIQUE,answer TEXT,
 revision INTEGER NOT NULL, record TEXT NOT NULL,version_id TEXT, delivered INTEGER NOT NULL DEFAULT 0,
 UNIQUE(consultation_id,revision));
 CREATE TABLE project_consultation_sources(
 id TEXT PRIMARY KEY,seq INTEGER NOT NULL REFERENCES project_consultation_turns(seq) ON DELETE CASCADE,
 ordinal INTEGER NOT NULL,kind TEXT NOT NULL,body TEXT NOT NULL,digest TEXT NOT NULL, basis TEXT NOT NULL,
 valid INTEGER NOT NULL DEFAULT 1, UNIQUE(seq,ordinal));
 CREATE TABLE project_requirement_items(
 id TEXT PRIMARY KEY,project_id TEXT NOT NULL,request_id TEXT NOT NULL, message_id TEXT NOT NULL,
 source_id TEXT REFERENCES project_consultation_sources(id) ON DELETE CASCADE,
 body TEXT NOT NULL,valid INTEGER NOT NULL DEFAULT 1,
 FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE);
 CREATE INDEX project_requirements_by_request ON project_requirement_items(project_id,request_id);
 ALTER TABLE project_document_versions ADD COLUMN adopted TEXT;
 CREATE TABLE project_report_conditions(
 report_id TEXT NOT NULL REFERENCES project_reports(id) ON DELETE CASCADE, condition_id TEXT NOT NULL,
 confirmed INTEGER NOT NULL,proof TEXT NOT NULL, PRIMARY KEY(report_id,condition_id));
 CREATE TABLE project_notices(
 owner TEXT NOT NULL,source_id TEXT NOT NULL,conversation_id TEXT NOT NULL, generation INTEGER NOT NULL,
 request_id TEXT NOT NULL,delivered INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(owner,source_id));
 CREATE TRIGGER project_drop_consultation BEFORE DELETE ON project_consultations BEGIN
 UPDATE project_intake SET body=NULL,route='forgotten',message_id=NULL,project_id=NULL,requested_project_id=NULL,reply_to=NULL
 WHERE owner=OLD.owner AND id IN(SELECT intake_id FROM project_run_states WHERE consultation_id=OLD.id);
 END;
 `,
	},
	{
		id: "projects/0015-conversation-change-control",
		after: ["projects/0014-conversation"],
		sql: `
 CREATE TABLE project_change_control(singleton INTEGER PRIMARY KEY CHECK(singleton=1), stopped INTEGER NOT NULL DEFAULT 0);
 INSERT INTO project_change_control VALUES(1,0);
 CREATE TRIGGER project_drop_notices BEFORE DELETE ON project_requests BEGIN
 DELETE FROM project_notices WHERE request_id=OLD.id;
 END;
 DROP TRIGGER project_drop_consultation;
 CREATE TRIGGER project_drop_consultation BEFORE DELETE ON project_consultations BEGIN
 UPDATE project_intake SET body=NULL,digest='',route='forgotten',message_id=NULL,project_id=NULL,requested_project_id=NULL,reply_to=NULL
 WHERE owner=OLD.owner AND id IN(SELECT intake_id FROM project_run_states WHERE consultation_id=OLD.id);
 END;
 `,
	},

	{
		id: "projects/0016-conversation-notices",
		after: ["projects/0015-conversation-change-control"],
		sql: `
 CREATE INDEX project_notice_delivery ON project_notices(owner,conversation_id,delivered);
 CREATE TRIGGER project_notice_messages AFTER INSERT ON project_messages WHEN NEW.role='assistant' BEGIN
 INSERT INTO project_notices(owner,source_id,conversation_id,generation,request_id)
 SELECT p.owner,NEW.id,r.conversation_id,r.contact_generation,r.id FROM project_requests r JOIN projects p ON p.id=r.project_id
 WHERE r.project_id=NEW.project_id AND r.id=NEW.request_id;
 END;
 CREATE TRIGGER project_notice_questions AFTER INSERT ON project_questions  BEGIN
 INSERT INTO project_notices(owner,source_id,conversation_id,generation,request_id)
 SELECT p.owner,NEW.id,r.conversation_id,r.contact_generation,r.id FROM project_requests r JOIN projects p ON p.id=r.project_id
 WHERE r.project_id=NEW.project_id AND r.id=NEW.request_id;
 END;
 CREATE TRIGGER project_notice_reports AFTER INSERT ON project_reports  BEGIN
 INSERT INTO project_notices(owner,source_id,conversation_id,generation,request_id)
 SELECT p.owner,NEW.id,r.conversation_id,r.contact_generation,r.id FROM project_requests r JOIN projects p ON p.id=r.project_id
 WHERE r.project_id=NEW.project_id AND r.id=NEW.request_id;
 END;

 CREATE TRIGGER project_transfer_notices AFTER UPDATE OF conversation_id ON project_requests
 WHEN NEW.conversation_id<>OLD.conversation_id BEGIN
 UPDATE project_reports SET conversation_id=NEW.conversation_id WHERE project_id=NEW.project_id AND request_id=NEW.id
 AND id IN(SELECT source_id FROM project_notices WHERE request_id=NEW.id AND delivered=0);
 UPDATE project_notices SET conversation_id=NEW.conversation_id,generation=NEW.contact_generation
 WHERE request_id=NEW.id AND delivered=0 AND source_id NOT IN (SELECT id FROM project_messages WHERE project_id=NEW.project_id AND request_id=NEW.id);
 END;
 `,
	},
];
