import type { Migration } from "../infrastructure/sqlite";

// Web Blender, the older parametric 3D studio and the person model were removed on 2026-12-19
// (spec/retire-web-blender-person-model-pipeline-collaboration-2026-12-19.md). Their applied
// migrations stay here byte for byte so deployed databases still open; the drops below remove
// their tables. FROZEN: never edit the published entries.

const webBlenderPublished: readonly Migration[] = [
	{
		id: "web-blender/0001-work",
		after: ["usage/0001-rates"],
		sql: `
CREATE TABLE blender_work (id TEXT PRIMARY KEY, run TEXT);
CREATE TABLE blender_requests (id TEXT PRIMARY KEY, job TEXT NOT NULL, outcome TEXT NOT NULL);
CREATE TABLE blender_saved (id TEXT PRIMARY KEY, sceneId TEXT NOT NULL, revision INTEGER NOT NULL, glbHash TEXT NOT NULL, label TEXT NOT NULL, createdAt TEXT NOT NULL, UNIQUE(sceneId, revision));
`,
	},
	{
		id: "web-blender/0002-library",
		after: ["web-blender/0001-work"],
		sql: `
 CREATE TABLE blender_legacy (id TEXT PRIMARY KEY,title TEXT, deleted INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE blender_links (scene TEXT NOT NULL,legacy TEXT NOT NULL,project INTEGER NOT NULL, PRIMARY KEY (scene,legacy));
 `,
	},
];

const parametric3dPublished: readonly Migration[] = [
	{
		id: "parametric3d/0001-init",
		after: ["queue/0001-init"],
		sql: `
CREATE TABLE parametric3d_projects (
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, title TEXT NOT NULL,
 script TEXT NOT NULL, inspect_json TEXT, saved_revision INTEGER NOT NULL,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX parametric3d_projects_scope_updated ON parametric3d_projects(scope, updated_at DESC);
CREATE TABLE parametric3d_works (
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, session_id TEXT NOT NULL UNIQUE,
 project_id TEXT REFERENCES parametric3d_projects(id),
 base_saved_revision INTEGER NOT NULL, draft_revision INTEGER NOT NULL,
 busy_run_id TEXT, title TEXT NOT NULL, script TEXT NOT NULL,
 inspect_json TEXT, rejected_json TEXT, updated_at INTEGER NOT NULL
);
CREATE TABLE parametric3d_receipts (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, receipt_json TEXT NOT NULL, input_digest TEXT
);
CREATE TABLE parametric3d_revisions (
 scope TEXT PRIMARY KEY, revision INTEGER NOT NULL
);
`,
	},
	{
		id: "parametric3d/0002-versions",
		after: ["parametric3d/0001-init"],
		sql: `
CREATE TABLE parametric3d_versions (
 project_id TEXT NOT NULL REFERENCES parametric3d_projects(id),
 version INTEGER NOT NULL, title TEXT NOT NULL, script TEXT NOT NULL,
 inspect_json TEXT, created_at INTEGER NOT NULL,
 PRIMARY KEY (project_id, version)
);
INSERT INTO parametric3d_versions(project_id,version,title,script,inspect_json,created_at)
 SELECT id,1,title,script,inspect_json,updated_at FROM parametric3d_projects;
`,
	},
];

const personModelPublished: readonly Migration[] = [
	{
		id: "person-model/0001-models",
		after: ["queue/0001-init"],
		sql: `
CREATE TABLE person_models (
 id TEXT PRIMARY KEY,
 scope TEXT NOT NULL, principal TEXT NOT NULL,
 name TEXT NOT NULL, topics_json TEXT NOT NULL,
 revision INTEGER NOT NULL, draft_revision INTEGER NOT NULL, draft_json TEXT NOT NULL,
 capture_generation INTEGER NOT NULL, evidence_floor INTEGER NOT NULL, capture_since TEXT,
 published_id TEXT UNIQUE, published_version INTEGER,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX person_models_owner ON person_models(scope, principal, updated_at DESC);
CREATE TABLE person_model_works (
 id TEXT PRIMARY KEY, session_id TEXT UNIQUE NOT NULL,
 model_id TEXT REFERENCES person_models(id) ON DELETE CASCADE, busy_run_id TEXT
);
CREATE TABLE person_model_intakes (
 run_id TEXT PRIMARY KEY, work_id TEXT NOT NULL REFERENCES person_model_works(id) ON DELETE CASCADE,
 model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 session_id TEXT NOT NULL, epoch INTEGER NOT NULL, generation INTEGER NOT NULL,
 conversation_id TEXT NOT NULL, input_id TEXT NOT NULL, input_revision TEXT NOT NULL,
 question_id TEXT, context_json TEXT NOT NULL
);
CREATE TABLE person_model_captures (
 id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL, input_json TEXT NOT NULL, reply_json TEXT NOT NULL,
 question_id TEXT, context_json TEXT NOT NULL,
 job_id TEXT, deadline INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','applied','stale','failed'))
);
CREATE INDEX person_model_captures_recent ON person_model_captures(model_id);
CREATE TABLE person_model_corrections (
 id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 base_revision INTEGER NOT NULL, generation INTEGER NOT NULL,
 tree_id TEXT NOT NULL, node_id TEXT NOT NULL, text TEXT NOT NULL
);
CREATE INDEX person_model_corrections_node ON person_model_corrections(model_id, tree_id, node_id, base_revision);
CREATE TABLE person_model_versions (
 model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, draft_revision INTEGER NOT NULL,
 trees_json TEXT NOT NULL, evidence_json TEXT NOT NULL,
 allowed INTEGER NOT NULL, permission_revision INTEGER NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY (model_id, version)
);
CREATE TABLE person_model_operations (
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, receipt_json TEXT NOT NULL
);
`,
	},
	{
		id: "person-model/0002-replays",
		after: ["person-model/0001-models"],
		sql: `
CREATE TABLE person_model_replays (
 id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, permission_revision INTEGER NOT NULL, revision INTEGER NOT NULL,
 method TEXT NOT NULL CHECK(method IN ('tree','excerpts')),
 evaluation_ref TEXT,
 FOREIGN KEY (model_id, version) REFERENCES person_model_versions(model_id, version) ON DELETE CASCADE
);
CREATE INDEX person_model_replays_model ON person_model_replays(model_id, id);
CREATE TABLE person_model_replay_turns (
 id TEXT PRIMARY KEY, replay_id TEXT NOT NULL REFERENCES person_model_replays(id) ON DELETE CASCADE,
 prior_revision INTEGER NOT NULL, request_text TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','completed','cancelled','failed')),
 job_id TEXT, deadline INTEGER NOT NULL,
 answer_json TEXT,
 UNIQUE(replay_id, prior_revision)
);
`,
	},
	{
		id: "person-model/0003-evaluations",
		after: ["person-model/0002-replays"],
		sql: `
CREATE TABLE person_model_evaluations (
 model_id TEXT PRIMARY KEY REFERENCES person_models(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 payload TEXT NOT NULL
);
`,
	},
	{
		id: "person-model/0004-conflicts",
		after: ["person-model/0001-models"],
		sql: `CREATE TABLE person_model_conflicts (
 model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 tree_id TEXT NOT NULL, node_id TEXT NOT NULL, draft_revision INTEGER NOT NULL,
 evidence_json TEXT NOT NULL, question_id TEXT, active INTEGER NOT NULL,
 PRIMARY KEY (model_id, tree_id, node_id)
);`,
	},
];

export const retiredModelingMigrations: readonly Migration[] = [
	...webBlenderPublished,
	{
		id: "web-blender/0003-retired-drop",
		after: ["web-blender/0002-library"],
		sql: `
DROP TABLE IF EXISTS blender_links;
DROP TABLE IF EXISTS blender_legacy;
DROP TABLE IF EXISTS blender_saved;
DROP TABLE IF EXISTS blender_requests;
DROP TABLE IF EXISTS blender_work;
`,
	},
	...parametric3dPublished,
	{
		id: "parametric3d/0003-retired-drop",
		after: [
			"parametric3d/0002-versions",
			"capabilities/0015-retire-parametric-models",
		],
		sql: `
DROP TABLE IF EXISTS parametric3d_versions;
DROP TABLE IF EXISTS parametric3d_works;
DROP TABLE IF EXISTS parametric3d_receipts;
DROP TABLE IF EXISTS parametric3d_revisions;
DROP TABLE IF EXISTS parametric3d_projects;
`,
	},
	...personModelPublished,
	{
		id: "person-model/0005-retired-drop",
		after: ["person-model/0003-evaluations", "person-model/0004-conflicts"],
		sql: `
DROP TABLE IF EXISTS person_model_replay_turns;
DROP TABLE IF EXISTS person_model_replays;
DROP TABLE IF EXISTS person_model_evaluations;
DROP TABLE IF EXISTS person_model_conflicts;
DROP TABLE IF EXISTS person_model_corrections;
DROP TABLE IF EXISTS person_model_captures;
DROP TABLE IF EXISTS person_model_intakes;
DROP TABLE IF EXISTS person_model_works;
DROP TABLE IF EXISTS person_model_versions;
DROP TABLE IF EXISTS person_model_operations;
DROP TABLE IF EXISTS person_models;
`,
	},
];
