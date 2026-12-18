/*
 * Minimal surviving types for archived kanban records (read-only code.task
 * resource adapter and historical card rows). The interactive board was retired
 * in spec/kanban-retirement-2026-12-18.md.
 */

export type KanbanColumn = "todo" | "running" | "finished";
/** Cards in `finished` are either done (completed, awaiting the person) or blocked. */
export type KanbanLabel = "done" | "blocker";
export type RunKind = "task" | "followup" | "commit_push" | "commit" | "push";
export type RunState =
	| "queued"
	| "dispatched"
	| "running"
	| "waiting"
	| "settling"
	| "stopping"
	| "completed"
	| "blocked"
	| "cancelled"
	| "unknown";
export type BlockerReason =
	| "interrupted"
	| "ended"
	| "unknown"
	| "restarted"
	| "tracking_lost"
	| "cancelled"
	| "send_failed"
	| "stopped_by_person"
	| "resume_failed";
