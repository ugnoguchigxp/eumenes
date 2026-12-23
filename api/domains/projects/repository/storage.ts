import type { Migration } from "../../../infrastructure/sqlite";
import { migrations } from "./migrations";

// Freeze the list shipped in the conversation database. Add future schema
// changes to the dedicated catalog only, never to the host's history.
export const legacyProjectMigrations = migrations;
export const legacyProjectTables = [
	"projects",
	"project_intake",
	"project_requests",
	"project_document_versions",
	"project_presentations",
	"project_messages",
	"project_approvals",
	"project_turn_responses",
	"project_message_documents",
	"project_task_evidence",
	"project_reports",
	"project_questions",
	"project_turn_actions",
	"project_folders",
	"project_folder_links",
	"project_request_folders",
	"project_repairs",
	"project_repair_executions",
	"project_request_controls",
	"project_consultations",
	"project_plan_jobs",
	"project_run_states",
	"project_consultation_turns",
	"project_consultation_sources",
	"project_requirement_items",
	"project_report_conditions",
	"project_notices",
	"project_change_control",
] as const;

export const projectStoreMigrations: readonly Migration[] = [
	...legacyProjectMigrations.map((m) => ({
		...m,
		after: m.after?.filter((id) => id.startsWith("projects/")) ?? [],
	})),
	{
		id: "projects/0017-workspace-guards",
		after: ["projects/0016-conversation-notices"],
		sql: `CREATE TABLE project_workspace_guards(
 workspace_ref TEXT PRIMARY KEY,owner_ref TEXT NOT NULL,epoch TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('held','releasing','unknown')));`,
	},
	{
		id: "projects/0018-preparation",
		after: ["projects/0017-workspace-guards"],
		sql: `CREATE TABLE project_preparations(
 id TEXT PRIMARY KEY REFERENCES project_plan_jobs(id) ON DELETE CASCADE,
 project_id TEXT NOT NULL,request_id TEXT NOT NULL,workspace_ref TEXT NOT NULL,
 goal TEXT NOT NULL,digest TEXT NOT NULL,document TEXT NOT NULL,created_at TEXT NOT NULL,
 message_id TEXT REFERENCES project_messages(id) ON DELETE SET NULL,
 FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE);
 CREATE TABLE project_evaluations(
 project_id TEXT NOT NULL,workspace_ref TEXT NOT NULL,request_id TEXT NOT NULL,stamp TEXT NOT NULL,document TEXT NOT NULL,
 PRIMARY KEY(project_id,workspace_ref),
 FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE);
 CREATE TABLE project_finding_versions(
 project_id TEXT NOT NULL,workspace_ref TEXT NOT NULL,finding_id TEXT NOT NULL,version_id TEXT NOT NULL,
 request_id TEXT NOT NULL,revision TEXT NOT NULL,document TEXT NOT NULL,
 PRIMARY KEY(project_id,workspace_ref,finding_id,version_id),
 FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE);
 CREATE TABLE project_cli_sessions(
 ref TEXT PRIMARY KEY,version_id TEXT NOT NULL,project_id TEXT NOT NULL,request_id TEXT NOT NULL,
 native_id TEXT NOT NULL,generation INTEGER NOT NULL,expires_at INTEGER NOT NULL,first_turn TEXT NOT NULL,closed_at INTEGER,
 FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE);
 CREATE TABLE project_cli_turns(
 session_ref TEXT NOT NULL REFERENCES project_cli_sessions(ref) ON DELETE CASCADE,
 execution_id TEXT NOT NULL,turn_id TEXT NOT NULL,status TEXT NOT NULL,observed INTEGER NOT NULL,input_digest TEXT NOT NULL,
 PRIMARY KEY(session_ref,execution_id,turn_id));`,
	},
	{
		id: "projects/0019-preparation-roles",
		after: ["projects/0018-preparation"],
		sql: `CREATE TABLE project_preparation_progress(
 job_id TEXT PRIMARY KEY REFERENCES project_plan_jobs(id) ON DELETE CASCADE,
 goal TEXT NOT NULL, assignee TEXT, reason TEXT, revision INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE project_preparation_steps(
 id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES project_preparation_progress(job_id) ON DELETE CASCADE,
 role TEXT NOT NULL, generation INTEGER NOT NULL, status TEXT NOT NULL,
 input_digest TEXT NOT NULL, output_digest TEXT, reason TEXT,
 started_at TEXT NOT NULL, finished_at TEXT, UNIQUE(job_id,role,generation));`,
	},
	{
		id: "projects/0020-goal-links",
		after: ["projects/0019-preparation-roles"],
		sql: `CREATE TABLE project_goal_links(
 goal_id TEXT NOT NULL,revision INTEGER NOT NULL,project_id TEXT NOT NULL,request_id TEXT NOT NULL,source_id TEXT NOT NULL,
 PRIMARY KEY(goal_id,revision),UNIQUE(project_id,request_id),
 FOREIGN KEY(project_id,request_id) REFERENCES project_requests(project_id,id) ON DELETE CASCADE);`,
	},
	{
		id: "projects/0021-preparation-policy",
		after: ["projects/0020-goal-links"],
		sql: `ALTER TABLE project_preparation_progress ADD COLUMN external_research TEXT
 CHECK(external_research IN ('when_needed','local_only'));`,
	},
];
export const preparationTables = [
	"project_preparations",
	"project_evaluations",
	"project_finding_versions",
	"project_cli_sessions",
	"project_cli_turns",
	"project_preparation_progress",
	"project_preparation_steps",
	"project_goal_links",
] as const;
