import type { Migration } from "../infrastructure/sqlite";

const storageMigration: Migration = {
	id: "app-development/0003-storage-lifecycle",
	after: ["app-development/0002-workflow-web-routes"],
	sql: `
CREATE TABLE app_development_storage (
 scope TEXT NOT NULL, app_id TEXT NOT NULL, storage_id TEXT UNIQUE, storage_revision INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('active','initializing','deleting','deleted')),
 operation_id TEXT, job_id TEXT, save_json TEXT, error_code TEXT,
 PRIMARY KEY(scope,app_id)
);`,
};

const requestContextMigration: Migration = {
	id: "app-development/0004-request-context",
	after: ["app-development/0003-storage-lifecycle"],
	sql: `ALTER TABLE app_development_works ADD COLUMN request_context_json TEXT;
ALTER TABLE app_development_storage ADD COLUMN state_revision INTEGER NOT NULL DEFAULT 0;`,
};

const storageRecoveryMigration: Migration = {
	id: "app-development/0005-save-recovery",
	after: ["app-development/0004-request-context"],
	sql: "ALTER TABLE app_development_storage ADD COLUMN prepared_plan_json TEXT; ALTER TABLE app_development_storage ADD COLUMN reopen_requested INTEGER NOT NULL DEFAULT 0;",
};

const publishedMigrations: readonly Migration[] = [
	{
		id: "app-development/0001-init",
		after: [
			"ui-compositions/0004-workflow-screens",
			"pipelines/0003-workflow-runs",
		],
		sql: `
CREATE TABLE app_development_works (
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, session_id TEXT NOT NULL UNIQUE, app_id TEXT NOT NULL,
 saved_revision INTEGER NOT NULL, revision INTEGER NOT NULL, draft_json TEXT,
 request TEXT, conversation_id TEXT, busy_run_id TEXT, rejected_json TEXT, updated_at INTEGER NOT NULL
);
CREATE INDEX app_development_works_scope ON app_development_works(scope, updated_at DESC);
CREATE TABLE app_development_versions (
 scope TEXT NOT NULL, app_id TEXT NOT NULL, revision INTEGER NOT NULL, title TEXT NOT NULL,
 draft_json TEXT NOT NULL, digest TEXT NOT NULL, value_json TEXT NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(scope, app_id, revision)
);
CREATE TABLE app_development_receipts (
 scope TEXT NOT NULL, operation_id TEXT NOT NULL, digest TEXT NOT NULL, value_json TEXT NOT NULL,
 PRIMARY KEY(scope, operation_id)
);`,
	},
	{
		id: "app-development/0002-workflow-web-routes",
		after: ["app-development/0001-init"],
		sql: `
CREATE TABLE app_development_web_routes (
 scope TEXT NOT NULL, workflow_id TEXT NOT NULL, revision INTEGER NOT NULL, step_id TEXT NOT NULL,
 target_key TEXT NOT NULL, url TEXT NOT NULL,
 PRIMARY KEY(scope, workflow_id, revision, step_id, target_key)
);`,
	},
	storageMigration,
	requestContextMigration,
	storageRecoveryMigration,
];

/** Composed with the app data migration so the catalog changes in the same transaction. */
const retireAppDevelopmentRegistration = `
CREATE TEMP TABLE retiring_app_capabilities(key TEXT PRIMARY KEY);
INSERT INTO retiring_app_capabilities VALUES
 ('toolchain:app.develop'), ('package:app-development.studio'),
 ('profile:app-development.studio'), ('skill:app-development.studio'),
 ('skill:app-development.review'), ('skill:app-development.source-ui'),
 ('tool:app-development.review');

CREATE TABLE retired_app_development_documents AS
 SELECT * FROM capability_documents WHERE bundle_id='app-development' OR bundle_id GLOB 'workflow-schema:*';

CREATE TEMP TABLE app_development_retirement_dependencies (
 ready INTEGER NOT NULL CONSTRAINT app_development_retirement_dependency CHECK (ready = 1)
);
WITH RECURSIVE affected(id) AS (
 SELECT id FROM capability_revisions WHERE item_key IN (SELECT key FROM retiring_app_capabilities)
 UNION SELECT id FROM retired_app_development_documents
 UNION SELECT revision_id FROM capability_dependencies JOIN affected ON dependency_revision_id=affected.id
), published(json) AS (
 SELECT r.definition_json FROM capability_items AS i JOIN capability_revisions AS r ON r.id=i.active_revision_id
 WHERE i.enabled=1 AND i.key NOT IN (SELECT key FROM retiring_app_capabilities)
 UNION ALL
 SELECT d.document_json FROM capability_artifact_pointers AS p JOIN capability_documents AS d ON d.id=p.active_revision_id
 WHERE p.artifact_id<>'app-development.studio'
)
INSERT INTO app_development_retirement_dependencies
SELECT NOT (
 EXISTS (SELECT 1 FROM capability_items WHERE enabled=1
   AND key NOT IN (SELECT key FROM retiring_app_capabilities) AND active_revision_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM published, json_tree(published.json) AS node
   WHERE node.type='text' AND (node.value IN ('app.develop','adapter:app-development@1')
     OR node.value IN (SELECT id FROM retired_app_development_documents)))
);
DROP TABLE app_development_retirement_dependencies;

DELETE FROM capability_toolchain_vectors
 WHERE revision_id IN (SELECT id FROM capability_revisions WHERE item_key='toolchain:app.develop');
DELETE FROM capability_search WHERE key IN (SELECT key FROM retiring_app_capabilities);
DELETE FROM capability_items WHERE key IN (SELECT key FROM retiring_app_capabilities);
DELETE FROM capability_artifact_pointers WHERE artifact_id='app-development.studio';
DELETE FROM capability_documents WHERE id IN (SELECT id FROM retired_app_development_documents);
DROP TABLE retiring_app_capabilities;
`;

// Frozen migrations are still applied on old and fresh databases. Only the new
// migration changes the published schema and keeps the user data as history.
export const retiredAppDevelopmentMigrations: readonly Migration[] = [
	...publishedMigrations,
	{
		id: "app-development/0006-retire",
		after: [
			"app-development/0005-save-recovery",
			"agent-runtime/0007-task-executions",
			"capabilities/0014-retire-agency-todos",
			"dialogue/0008-specialist-sessions",
			"markdown/0006-generated-documents",
			"pipelines/0004-workflow-progress",
			"scheduler/0001-init",
		],
		sql: `
CREATE TEMP TABLE app_development_retirement_ready (
 ready INTEGER NOT NULL CONSTRAINT app_development_retirement_busy CHECK (ready = 1)
);
INSERT INTO app_development_retirement_ready
SELECT NOT (
 EXISTS (SELECT 1 FROM scheduler_schedules
   WHERE target_kind='workflow.run' AND state IN ('active','paused'))
 OR EXISTS (SELECT 1 FROM workflow_runs WHERE state IN ('accepted','running','publishing'))
 OR EXISTS (SELECT 1 FROM app_development_storage WHERE state IN ('initializing','deleting'))
 OR EXISTS (SELECT 1 FROM app_development_works WHERE busy_run_id IS NOT NULL)
 OR EXISTS (SELECT 1 FROM dialogue_specialist_sessions
   WHERE toolchain_id='app.develop' AND state<>'ended')
 OR EXISTS (SELECT 1 FROM queue_jobs
   WHERE kind IN ('app-development.storage','workflow.progress')
     AND state IN ('queued','running','retry_wait','cancel_requested'))
 OR EXISTS (SELECT 1 FROM agent_executions
   WHERE json_extract(source_json,'$.origin')='workflow'
     AND state IN ('queued','deciding','waiting_child','waiting_user','stopping'))
 OR EXISTS (SELECT 1 FROM markdown_generated
   WHERE json_extract(input_json,'$.ownerRef') GLOB 'workflow:*' AND state='pending')
);
DROP TABLE app_development_retirement_ready;

${retireAppDevelopmentRegistration}

ALTER TABLE app_development_works RENAME TO retired_app_development_works;
ALTER TABLE app_development_versions RENAME TO retired_app_development_versions;
ALTER TABLE app_development_storage RENAME TO retired_app_development_storage;
ALTER TABLE ui_workflow_screens RENAME TO retired_ui_workflow_screens;
ALTER TABLE workflow_definition_revisions RENAME TO retired_workflow_definition_revisions;
ALTER TABLE workflow_runs RENAME TO retired_workflow_runs;
DROP TABLE app_development_receipts;
DROP TABLE app_development_web_routes;
DROP TABLE workflow_save_receipts;
DROP TABLE workflow_schedules;
DROP TABLE workflow_checkpoints;
`,
	},
];
