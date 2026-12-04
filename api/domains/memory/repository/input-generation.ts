import type { Database } from "bun:sqlite";

/**
 * A version of everything a captured input's currency rests on in memory's own tables: any write of the memory
 * library (its sequence), a forget, a blocked message, an item's marks and the suppressed topics. Equal values mean
 * no input captured since has become stale through them (time is not among them: validity ends are read apart).
 */
export function inputGeneration(db: Database): string {
	const row = db
		.query(
			`SELECT
 (SELECT value FROM memory_seq WHERE id=1) AS seq,
 (SELECT seq FROM memory_forget_fence WHERE id=1) AS forgets,
 (SELECT count(*)||'.'||coalesce(max(created_at),'') FROM memory_message_block) AS blocks,
 (SELECT count(*)||'.'||coalesce(sum(sensitive),0)||'.'||coalesce(sum(about_other),0) FROM memory_item_mark) AS marks,
 (SELECT count(*)||'.'||coalesce(max(created_at),'') FROM memory_topic_suppression) AS topics`,
		)
		.get() as Record<string, unknown>;
	return [row.seq, row.forgets, row.blocks, row.marks, row.topics].join(":");
}

/** The earliest validity end after `now` among these items (null: none of them ends later). */
export function nextValidityEnd(
	db: Database,
	itemIds: readonly string[],
	now: number,
): number | null {
	if (!itemIds.length) return null;
	const row = db
		.query(
			"SELECT min(valid_until_ms) AS at FROM memory_state_item WHERE item_id IN (SELECT value FROM json_each(?)) AND valid_until_ms > ?",
		)
		.get(JSON.stringify(itemIds), now) as { at: number | null };
	return row.at;
}
