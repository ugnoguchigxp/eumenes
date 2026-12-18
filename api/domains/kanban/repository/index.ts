import type { Database } from "bun:sqlite";
import type { BlockerReason, KanbanColumn, KanbanLabel } from "../contracts";

export { migrations } from "./migrations";

export type CardRow = {
	id: string;
	revision: number;
	title: string;
	prompt: string;
	column: KanbanColumn;
	label: KanbanLabel | null;
	reason: BlockerReason | null;
	reviewed: boolean;
	commitPushReported: boolean;
	projectId: string;
	executorId: string;
	hasExecutionHistory: boolean;
	sessionRef: string | null;
	claudeSessionId: string | null;
	currentRunId: string | null;
	lastReport: string | null;
	files: string[];
	position: number;
	createdAt: number;
	updatedAt: number;
};

type RawCard = {
	id: string;
	revision: number;
	title: string;
	prompt: string;
	column_name: KanbanColumn;
	label: KanbanLabel | null;
	reason: BlockerReason | null;
	reviewed: number;
	commit_push_reported: number;
	project_id: string;
	executor_id: string;
	has_execution_history: number;
	session_ref: string | null;
	claude_session_id: string | null;
	current_run_id: string | null;
	last_report: string | null;
	files_json: string;
	position: number;
	created_at: number;
	updated_at: number;
};

const toCard = (row: RawCard): CardRow => ({
	id: row.id,
	revision: row.revision,
	title: row.title,
	prompt: row.prompt,
	column: row.column_name,
	label: row.label,
	reason: row.reason,
	reviewed: row.reviewed === 1,
	commitPushReported: row.commit_push_reported === 1,
	projectId: row.project_id,
	executorId: row.executor_id,
	hasExecutionHistory: row.has_execution_history === 1,
	sessionRef: row.session_ref,
	claudeSessionId: row.claude_session_id,
	currentRunId: row.current_run_id,
	lastReport: row.last_report,
	files: JSON.parse(row.files_json) as string[],
	position: row.position,
	createdAt: row.created_at,
	updatedAt: row.updated_at,
});

export function getCard(db: Database, id: string): CardRow | null {
	const row = db
		.query("SELECT * FROM kanban_cards WHERE id=?")
		.get(id) as RawCard | null;
	return row ? toCard(row) : null;
}

export const allCards = (db: Database): CardRow[] =>
	(
		db
			.query(
				`SELECT * FROM kanban_cards ORDER BY
  CASE column_name WHEN 'todo' THEN 0 WHEN 'running' THEN 1 ELSE 2 END, position, id`,
			)
			.all() as RawCard[]
	).map(toCard);
