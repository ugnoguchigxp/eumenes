import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { TopicReference } from "../contracts/topics";
import type { topicKinds } from "../contracts/topics";
import type { OutboxEvent } from "../contracts";

export const topicMigration: Migration = {
	id: "conversation/0025-topic-index",
	after: ["conversation/0024-utterance-screen-scope"],
	sql: `
CREATE INDEX conversation_outbox_topic_order ON conversation_outbox(conversation_id,seq);
CREATE TABLE conversation_topic_progress (
 conversation_id TEXT PRIMARY KEY, after_seq INTEGER NOT NULL, backfill_end INTEGER
);
CREATE TABLE conversation_topic_entry (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, topic_id TEXT NOT NULL,
 title TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
 through_seq INTEGER NOT NULL
);
CREATE INDEX conversation_topic_order ON conversation_topic_entry(conversation_id, through_seq DESC);
CREATE TABLE conversation_topic_reference (
 entry_id TEXT NOT NULL REFERENCES conversation_topic_entry(id) ON DELETE CASCADE,
 message_id TEXT NOT NULL, revision TEXT NOT NULL, digest TEXT NOT NULL,
 start_at INTEGER NOT NULL, end_at INTEGER NOT NULL,
 PRIMARY KEY (entry_id,message_id)
);
CREATE INDEX conversation_topic_message ON conversation_topic_reference(message_id);
CREATE TABLE conversation_topic_revisit (
 conversation_id TEXT NOT NULL, message_id TEXT NOT NULL,
 PRIMARY KEY (conversation_id,message_id)
) WITHOUT ROWID;
`,
};

export function topicPosition(db: Database, id: string) {
	return db
		.query(
			"SELECT after_seq AS seq, backfill_end AS backfillEnd FROM conversation_topic_progress WHERE conversation_id=?",
		)
		.get(id) as { seq: number; backfillEnd: number | null } | null;
}
export function topicChanges(
	db: Database,
	id: string,
	after: number,
	head: number,
) {
	return db
		.query(
			`SELECT seq,source_id AS sourceId,revision,digest,
	 speaker,occurred_at AS occurredAt FROM conversation_outbox
	 WHERE conversation_id=? AND seq>? AND seq<=? ORDER BY seq LIMIT 32`,
		)
		.all(id, after, head) as Array<
		Pick<
			OutboxEvent,
			"seq" | "sourceId" | "revision" | "digest" | "speaker" | "occurredAt"
		>
	>;
}

export function topicBacklog(
	db: Database,
	id: string,
	after: number,
	backfillEnd: number,
	from?: string,
) {
	const start = from ?? null;
	return db
		.query(
			`SELECT count(*) AS count, min(occurred_at) AS oldestAt
		FROM conversation_outbox WHERE conversation_id=? AND seq>?
		AND (? IS NULL OR seq>? OR julianday(occurred_at)>=julianday(?))`,
		)
		.get(id, after, start, backfillEnd, start) as {
		count: number;
		oldestAt: string | null;
	};
}

export function hasTopicChanges(
	db: Database,
	id: string,
	after: number,
): boolean {
	return (
		db
			.query(
				"SELECT 1 FROM conversation_outbox WHERE conversation_id=? AND seq>? LIMIT 1",
			)
			.get(id, after) !== null
	);
}

export function advanceTopics(
	db: Database,
	id: string,
	through: number,
	backfillEnd: number | null = null,
) {
	db.query(
		`INSERT INTO conversation_topic_progress VALUES (?,?,?)
	ON CONFLICT(conversation_id) DO UPDATE SET after_seq=excluded.after_seq`,
	).run(id, through, backfillEnd);
}

export type Entry = {
	id: string;
	topicId: string;
	title: string;
	kind: (typeof topicKinds)[number];
	text: string;
	refs: TopicReference[];
};

export function topicEntries(db: Database, id: string, limit: number): Entry[] {
	const entries = db
		.query(
			`SELECT id,topic_id AS topicId,title,kind,text
	FROM conversation_topic_entry WHERE conversation_id=? ORDER BY through_seq DESC,id LIMIT ?`,
		)
		.all(id, limit) as Omit<Entry, "refs">[];
	const refs =
		db.query(`SELECT message_id AS id,revision,digest,start_at AS start,end_at AS end
	FROM conversation_topic_reference WHERE entry_id=? ORDER BY message_id`);
	return entries.map((entry) => ({
		...entry,
		refs: refs.all(entry.id) as TopicReference[],
	}));
}

export function insertTopicEntry(
	db: Database,
	conversationId: string,
	seq: number,
	entry: Entry,
) {
	db.query("INSERT INTO conversation_topic_entry VALUES (?,?,?,?,?,?,?)").run(
		entry.id,
		conversationId,
		entry.topicId,
		entry.title,
		entry.kind,
		entry.text,
		seq,
	);
	const insert = db.query(
		"INSERT INTO conversation_topic_reference VALUES (?,?,?,?,?,?)",
	);
	for (const ref of entry.refs)
		insert.run(entry.id, ref.id, ref.revision, ref.digest, ref.start, ref.end);
}

export function purgeTopics(db: Database, ids: readonly string[]) {
	const revisit = db.query(`INSERT OR IGNORE INTO conversation_topic_revisit
	SELECT e.conversation_id, r.message_id FROM conversation_topic_entry e
	JOIN conversation_topic_reference r ON r.entry_id=e.id
	WHERE r.message_id<>? AND EXISTS
	(SELECT 1 FROM conversation_topic_reference s WHERE s.entry_id=e.id AND s.message_id=?)`);
	const remove = db.query(`DELETE FROM conversation_topic_entry WHERE id IN
	(SELECT entry_id FROM conversation_topic_reference WHERE message_id=?)`);
	const removeFromPending = db.query(
		"DELETE FROM conversation_topic_revisit WHERE message_id=?",
	);
	for (const id of new Set(ids)) {
		revisit.run(id, id);
		remove.run(id);
		removeFromPending.run(id);
	}
}

export function revisitTopics(db: Database, conversationId: string) {
	return (
		db
			.query(
				"SELECT message_id AS id FROM conversation_topic_revisit WHERE conversation_id=? ORDER BY message_id",
			)
			.all(conversationId) as Array<{ id: string }>
	).map((row) => row.id);
}

export function deferTopicSource(
	db: Database,
	conversationId: string,
	id: string,
) {
	db.query(
		"INSERT OR IGNORE INTO conversation_topic_revisit (conversation_id,message_id) VALUES (?,?)",
	).run(conversationId, id);
}

export function settledRevisits(
	db: Database,
	conversationId: string,
	ids: readonly string[],
) {
	const remove = db.query(
		"DELETE FROM conversation_topic_revisit WHERE conversation_id=? AND message_id=?",
	);
	for (const id of ids) remove.run(conversationId, id);
}
