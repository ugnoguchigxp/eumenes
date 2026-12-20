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
];
