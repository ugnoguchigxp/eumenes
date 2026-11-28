import type { Database } from "bun:sqlite";
import { latestEvent, retractionReady } from ".";
export type HistoryRow = {
	id: string;
	role: "user" | "assistant";
	created_at: string;
	size: number;
};
const live = (db: Database) =>
	retractionReady(db) ? " AND retracted_at IS NULL" : "";
export function historyBound(
	db: Database,
	conversationId: string,
	exclude?: string,
): string | null {
	return (
		(
			db
				.query(
					`SELECT id FROM messages WHERE conversation_id=?${exclude ? " AND rowid < (SELECT rowid FROM messages WHERE id=? AND conversation_id=?)" : ""}${live(db)} ORDER BY rowid DESC LIMIT 1`,
				)
				.get(
					...(exclude
						? [conversationId, exclude, conversationId]
						: [conversationId]),
				) as { id: string } | null
		)?.id ?? null
	);
}
/** A finite metadata batch is selected before any text is inspected. Rowids never leave SQL. */
export function historyBatch(
	db: Database,
	conversationId: string,
	bound: string | null,
	last: string | null,
	includeLast: boolean,
	limit: number,
	/**
	 * The search's own time range, applied in SQL (as instants): the batch holds only messages it could match, so the
	 * scan bound is spent inside the range and an old period is reached directly.
	 */
	range: { from?: string; until?: string } = {},
): HistoryRow[] {
	if (!bound) return [];
	const params: Array<string | number> = [
		conversationId,
		bound,
		conversationId,
	];
	if (last) params.push(last, conversationId);
	if (range.from) params.push(range.from);
	if (range.until) params.push(range.until);
	params.push(limit);
	return db
		.query(
			`SELECT id,role,created_at,length(text) AS size FROM messages WHERE conversation_id=? AND rowid <= (SELECT rowid FROM messages WHERE id=? AND conversation_id=?)${last ? ` AND rowid ${includeLast ? "<=" : "<"} (SELECT rowid FROM messages WHERE id=? AND conversation_id=?)` : ""}${range.from ? " AND julianday(created_at) >= julianday(?)" : ""}${range.until ? " AND julianday(created_at) < julianday(?)" : ""}${live(db)} ORDER BY rowid DESC LIMIT ?`,
		)
		.all(...params) as HistoryRow[];
}
export function historyChunk(
	db: Database,
	conversationId: string,
	messageId: string,
	start: number,
	count: number,
): string {
	return (
		(
			db
				.query(
					`SELECT substr(text,?,?) AS text FROM messages WHERE id=? AND conversation_id=?${live(db)}`,
				)
				.get(start + 1, count, messageId, conversationId) as {
				text: string;
			} | null
		)?.text ?? ""
	);
}
export function historyIdentity(db: Database, id: string) {
	const event = latestEvent(db, id);
	if (
		!event ||
		!event.digest ||
		["retracted", "superseded"].includes(event.revision)
	)
		throw new Error("history_source_unavailable");
	return { revision: event.revision, digest: event.digest };
}
/** Read the accepted interval, independent of newer messages appended to the conversation. */
export function historyRange(
	db: Database,
	conversationId: string,
	input: { first: string; before: string; after?: string },
) {
	const find = (id: string) =>
		db
			.query(
				`SELECT rowid AS ordinal FROM messages WHERE conversation_id=? AND id=?${live(db)}`,
			)
			.get(conversationId, id) as { ordinal: number } | null;
	const first = find(input.first),
		before = find(input.before),
		after = input.after ? find(input.after) : null;
	if (
		!first ||
		!before ||
		first.ordinal >= before.ordinal ||
		(input.after &&
			(!after ||
				after.ordinal < first.ordinal ||
				after.ordinal >= before.ordinal))
	)
		throw new Error("history_ref_invalid");
	const limit = 16;
	const rows = db
		.query(
			`SELECT id,role,created_at,length(text) AS size FROM messages WHERE conversation_id=? AND rowid >= ? AND rowid < ?${live(db)} ORDER BY rowid LIMIT ?`,
		)
		.all(
			conversationId,
			after ? after.ordinal + 1 : first.ordinal,
			before.ordinal,
			limit + 1,
		) as HistoryRow[];
	const items = rows.slice(0, limit).map((row) => ({
		id: row.id,
		role: row.role,
		at: row.created_at,
		text: historyChunk(db, conversationId, row.id, 0, 4096),
		truncated: row.size > 4096,
		...historyIdentity(db, row.id),
	}));
	return { items, next: rows.length > limit ? items.at(-1)!.id : null };
}
export function historyNeighbors(
	db: Database,
	conversationId: string,
	bound: string | null,
	id: string,
	before: number,
	after: number,
): HistoryRow[] {
	if (!bound) return [];
	const select = `SELECT id,role,created_at,length(text) AS size FROM messages WHERE conversation_id=? AND rowid <= (SELECT rowid FROM messages WHERE id=? AND conversation_id=?)${live(db)}`;
	const previous = db
		.query(
			`${select} AND rowid < (SELECT rowid FROM messages WHERE id=? AND conversation_id=?) ORDER BY rowid DESC LIMIT ?`,
		)
		.all(
			conversationId,
			bound,
			conversationId,
			id,
			conversationId,
			before,
		) as HistoryRow[];
	const next = db
		.query(
			`${select} AND rowid >= (SELECT rowid FROM messages WHERE id=? AND conversation_id=?) ORDER BY rowid LIMIT ?`,
		)
		.all(
			conversationId,
			bound,
			conversationId,
			id,
			conversationId,
			after + 1,
		) as HistoryRow[];
	return [...previous.reverse(), ...next];
}
