import type { Database } from "bun:sqlite";

/** True when the conversation has a queued or running run (read-only; the conversation index serves it). */
export function conversationHasActiveRun(
	db: Database,
	conversationId: string,
): boolean {
	return (
		db
			.query(
				"SELECT 1 FROM dialogue_runs WHERE conversation_id=? AND status IN ('queued','running') LIMIT 1",
			)
			.get(conversationId) !== null
	);
}

/** The conversations that have a queued or running run, in one read (the agency host checks all of them at once). */
export function conversationsWithActiveRun(db: Database): Set<string> {
	return new Set(
		(
			db
				.query(
					"SELECT DISTINCT conversation_id FROM dialogue_runs WHERE status IN ('queued','running')",
				)
				.all() as { conversation_id: string }[]
		).map((row) => row.conversation_id),
	);
}
