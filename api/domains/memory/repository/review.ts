import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";

/** Decisions and display dependencies contain identifiers and versions. */
export const memoryReviewMigration: Migration = {
	id: "memory/0020-review",
	after: ["memory/0019-restored-input-budget"],
	sql: `
 CREATE TABLE memory_review_cursor (
 scope TEXT PRIMARY KEY, position INTEGER NOT NULL, generation TEXT NOT NULL, boundary INTEGER,
 prefer_new INTEGER NOT NULL DEFAULT 0, turn INTEGER NOT NULL DEFAULT 0
 );
 CREATE TABLE memory_review_source (
 scope TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, stamp TEXT NOT NULL,
 message_id TEXT NOT NULL, conversation_id TEXT NOT NULL, scan INTEGER NOT NULL,
 fresh INTEGER NOT NULL, extra INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(scope,id)
 );
 CREATE INDEX memory_review_message ON memory_review_source(message_id);
 CREATE TABLE memory_review_pair (
 scope TEXT NOT NULL, key TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL,
 fresh INTEGER NOT NULL, extra INTEGER NOT NULL, turn INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL,
 relation TEXT, route TEXT, model TEXT, UNIQUE(scope,a,b)
 );
 CREATE INDEX memory_review_reverse ON memory_review_pair(scope,b);
 CREATE INDEX memory_review_work ON memory_review_pair(scope,relation,fresh,turn);
 CREATE TABLE memory_review_display (
 representative TEXT NOT NULL, revision INTEGER NOT NULL, peer TEXT NOT NULL, version INTEGER NOT NULL,
 pair_key TEXT NOT NULL, held INTEGER NOT NULL DEFAULT 0, denied INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(representative,revision,peer,version)
 );
 `,
};
// The previous output contract did not require comparing applicability. Reuse the
// same pair keys so that existing display holds and explicit denials still apply.
export const reviewApplicabilityMigration: Migration = {
	id: "memory/0021-review-applicability",
	after: ["memory/0020-review"],
	sql: `UPDATE memory_review_pair SET relation=NULL, route=NULL, model=NULL
 WHERE relation='equivalent';`,
};

export const reviewProtectionMigration: Migration = {
	id: "memory/0022-review-protection",
	after: ["memory/0021-review-applicability"],
	sql: `
 CREATE TABLE memory_review_checkpoint (id INTEGER PRIMARY KEY CHECK(id=1), seq INTEGER NOT NULL, head TEXT NOT NULL);
 CREATE TABLE memory_review_revoked (id TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(id,revision));
 CREATE TABLE memory_review_revoked_source (stamp TEXT PRIMARY KEY);
 CREATE INDEX memory_review_display_peer ON memory_review_display(peer,version);
 `,
};

export type ReviewVersion = { id: string; revision: number };
export type ReviewDisplay = {
	representative: string;
	revision: number;
	peer: string;
	version: number;
	pair_key: string;
};
export const versionKey = ({ id, revision }: ReviewVersion) =>
	`${id}:${revision}`;

export function reviewHeldVersions(db: Database): ReviewVersion[] {
	return db
		.query(
			`SELECT DISTINCT peer AS id,version AS revision FROM memory_review_display d
 WHERE denied=0 AND (held=1 OR NOT EXISTS (SELECT 1 FROM memory_state_item s WHERE s.item_id=d.representative
 AND s.revision=d.revision AND s.status='active'))`,
		)
		.all() as ReviewVersion[];
}

export function reviewCheckpoint(db: Database) {
	return db
		.query("SELECT seq,head FROM memory_review_checkpoint WHERE id=1")
		.get() as { seq: number; head: string } | null;
}

export function writeReviewCheckpoint(db: Database, seq: number, head: string) {
	db.query(
		`INSERT INTO memory_review_checkpoint VALUES (1,?,?)
 ON CONFLICT(id) DO UPDATE SET seq=excluded.seq,head=excluded.head`,
	).run(seq, head);
}

export function displayedReviews(db: Database, ids: readonly string[]) {
	if (!ids.length) return [];
	return db
		.query(
			`SELECT representative,revision,peer,version,pair_key FROM memory_review_display
 WHERE held=0 AND denied=0 AND representative IN (SELECT value FROM json_each(?))`,
		)
		.all(JSON.stringify(ids)) as ReviewDisplay[];
}

export function changedDisplayedVersions(db: Database) {
	return db
		.query(
			`SELECT DISTINCT representative AS id,revision FROM memory_review_display d
 WHERE held=0 AND denied=0 AND NOT EXISTS (SELECT 1 FROM memory_state_item s WHERE s.item_id=d.representative
 AND s.revision=d.revision AND s.status='active')`,
		)
		.all() as ReviewVersion[];
}

export function holdReviewDisplays(
	db: Database,
	displays: readonly ReviewDisplay[],
) {
	const insert =
		db.query(`INSERT INTO memory_review_display(representative,revision,peer,version,pair_key,held)
 VALUES (?,?,?,?,?,1) ON CONFLICT(representative,revision,peer,version) DO UPDATE SET held=1`);
	for (const d of displays)
		insert.run(d.representative, d.revision, d.peer, d.version, d.pair_key);
}

export function revokeReviewVersions(
	db: Database,
	versions: readonly ReviewVersion[],
) {
	const insert = db.query(
		"INSERT OR IGNORE INTO memory_review_revoked VALUES (?,?)",
	);
	for (const { id, revision } of versions) insert.run(id, revision);
}

export function revokedReviewVersions(db: Database) {
	return db
		.query("SELECT id,revision FROM memory_review_revoked")
		.all() as ReviewVersion[];
}

export function reviewSourcesOfMessage(db: Database, messageId: string) {
	return (
		db
			.query(
				"SELECT DISTINCT stamp FROM memory_review_source WHERE message_id=?",
			)
			.all(messageId) as { stamp: string }[]
	).map(({ stamp }) => stamp);
}

export function revokeReviewStamps(db: Database, stamps: readonly string[]) {
	const insert = db.query(
		"INSERT OR IGNORE INTO memory_review_revoked_source VALUES (?)",
	);
	for (const stamp of stamps) insert.run(stamp);
}

export function revokedReviewStamps(db: Database) {
	return new Set(
		(
			db.query("SELECT stamp FROM memory_review_revoked_source").all() as {
				stamp: string;
			}[]
		).map(({ stamp }) => stamp),
	);
}

export function releaseReviewVersion(
	db: Database,
	id: string,
	revision: number,
) {
	db.query(
		"UPDATE memory_review_display SET held=0,denied=1 WHERE peer=? AND version=?",
	).run(id, revision);
	db.query("UPDATE memory_review_cursor SET generation=''").run();
}

type Cursor = {
	position: number;
	generation: string;
	boundary: number | null;
	prefer_new: number;
};
export type Source = {
	id: string;
	revision: number;
	stamp: string;
	message_id: string;
	conversation_id: string;
	fresh: number;
	scan: number;
	extra: number;
};
export type Pair = {
	key: string;
	a: string;
	b: string;
	fresh: number;
	extra: number;
	relation: string | null;
	route: string | null;
	model: string | null;
	created: number;
};
export function reviewRecords(db: Database, scope: string) {
	const cursor = () =>
		db
			.query("SELECT * FROM memory_review_cursor WHERE scope=?")
			.get(scope) as Cursor | null;
	const sources = () =>
		db
			.query("SELECT * FROM memory_review_source WHERE scope=?")
			.all(scope) as Source[];
	function remove(id: string) {
		db.query(
			`UPDATE memory_review_source SET scan=1 WHERE scope=? AND id IN (
 SELECT a FROM memory_review_pair WHERE scope=? AND b=? UNION SELECT b FROM memory_review_pair WHERE scope=? AND a=?)`,
		).run(scope, scope, id, scope, id);
		db.query(
			"DELETE FROM memory_review_pair WHERE scope=? AND (a=? OR b=?)",
		).run(scope, id, id);
		db.query("DELETE FROM memory_review_source WHERE scope=? AND id=?").run(
			scope,
			id,
		);
	}
	return {
		cursor,
		sources,
		remove,
		advance(position: number, generation: string, boundary: number | null) {
			db.query(
				`INSERT INTO memory_review_cursor(scope,position,generation,boundary) VALUES(?,?,?,?)
 ON CONFLICT(scope) DO UPDATE SET position=excluded.position,generation=excluded.generation,boundary=excluded.boundary`,
			).run(scope, position, generation, boundary);
		},
		pendingScan: () =>
			!!db
				.query(
					"SELECT 1 FROM memory_review_source WHERE scope=? AND scan=1 LIMIT 1",
				)
				.get(scope),
		insert(
			row: Pick<
				Source,
				"id" | "revision" | "stamp" | "message_id" | "conversation_id" | "fresh"
			>,
		) {
			db.query(
				`INSERT INTO memory_review_source(scope,id,revision,stamp,message_id,conversation_id,fresh,scan) VALUES(?,?,?,?,?,?,?,1)`,
			).run(
				scope,
				row.id,
				row.revision,
				row.stamp,
				row.message_id,
				row.conversation_id,
				row.fresh,
			);
		},
		scanned(id: string) {
			db.query(
				"UPDATE memory_review_source SET scan=0 WHERE scope=? AND id=?",
			).run(scope, id);
		},
		enqueue(
			key: string,
			a: string,
			b: string,
			fresh: number,
			extra: boolean,
			now: number,
		) {
			return (
				db
					.query(
						`INSERT INTO memory_review_pair(scope,key,a,b,fresh,extra,created,turn)
 SELECT scope,?,?,?,?,?,?,turn FROM memory_review_cursor WHERE scope=? ON CONFLICT DO NOTHING`,
					)
					.run(key, a, b, fresh, Number(extra), now, scope).changes === 1
			);
		},
		usedExtra(id: string) {
			db.query(
				"UPDATE memory_review_source SET extra=1 WHERE scope=? AND id=?",
			).run(scope, id);
		},
		pairs: () =>
			db
				.query("SELECT * FROM memory_review_pair WHERE scope=? ORDER BY key")
				.all(scope) as Pair[],
		equivalents(ids: readonly string[]) {
			if (ids.length < 2) return [];
			return db
				.query(
					`WITH selected(id) AS (SELECT value FROM json_each(?))
 SELECT * FROM memory_review_pair WHERE scope=? AND relation='equivalent'
 AND a IN selected AND b IN selected`,
				)
				.all(JSON.stringify(ids), scope) as Pair[];
		},
		pair: (key: string) =>
			db
				.query("SELECT * FROM memory_review_pair WHERE scope=? AND key=?")
				.get(scope, key) as Pair | null,
		pending: () =>
			db
				.query(
					`SELECT p.key,p.created,a.conversation_id AS lhs,b.conversation_id AS rhs
 FROM memory_review_pair p JOIN memory_review_cursor c USING(scope)
 JOIN memory_review_source a ON a.scope=p.scope AND a.id=p.a
 JOIN memory_review_source b ON b.scope=p.scope AND b.id=p.b
 WHERE p.scope=? AND p.relation IS NULL ORDER BY (p.fresh=c.prefer_new) DESC,p.turn,p.created,p.rowid`,
				)
				.all(scope) as {
				key: string;
				lhs: string;
				rhs: string;
				created: number;
			}[],
		rotate(pair: Pair) {
			db.query(
				"UPDATE memory_review_cursor SET turn=turn+1,prefer_new=? WHERE scope=?",
			).run(1 - pair.fresh, scope);
			db.query(
				"UPDATE memory_review_pair SET turn=(SELECT turn FROM memory_review_cursor WHERE scope=?) WHERE key=?",
			).run(scope, pair.key);
		},
		decide(key: string, relation: string, route: string, model: string) {
			return (
				db
					.query(
						"UPDATE memory_review_pair SET relation=?, route=?, model=? WHERE scope=? AND key=? AND relation IS NULL",
					)
					.run(relation, route, model, scope, key).changes === 1
			);
		},
		denied: () =>
			new Set(
				(
					db
						.query("SELECT pair_key FROM memory_review_display WHERE denied=1")
						.all() as { pair_key: string }[]
				).map((r) => r.pair_key),
			),
		display(
			id: string,
			revision: number,
			peer: string,
			version: number,
			key: string,
		) {
			db.query(
				"INSERT OR IGNORE INTO memory_review_display(representative,revision,peer,version,pair_key) VALUES(?,?,?,?,?)",
			).run(id, revision, peer, version, key);
		},
		hold(id: string, revision: number) {
			db.query(
				"UPDATE memory_review_display SET held=1 WHERE representative=? AND revision=?",
			).run(id, revision);
			db.query("UPDATE memory_review_cursor SET generation=''").run();
		},
	};
}
/** A journal ahead of the restored database invalidates the entire feed cursor.
 * Keeps holds so an independently stored peer remains withheld. */
export function resetMemoryReview(db: Database) {
	db.exec(
		"DELETE FROM memory_review_pair; DELETE FROM memory_review_source; DELETE FROM memory_review_cursor;",
	);
}
export function revokeReviewSources(
	db: Database,
	items: readonly string[],
	messages: readonly string[],
) {
	for (const id of items) {
		db.query(
			"UPDATE memory_review_display SET held=1 WHERE representative=?",
		).run(id);
		db.query("DELETE FROM memory_review_display WHERE peer=?").run(id);
	}
	const affected = db
		.query(
			`SELECT scope,id FROM memory_review_source WHERE id IN (SELECT value FROM json_each(?)) OR message_id IN (SELECT value FROM json_each(?))`,
		)
		.all(JSON.stringify(items), JSON.stringify(messages)) as {
		scope: string;
		id: string;
	}[];
	for (const { scope, id } of affected) reviewRecords(db, scope).remove(id);
	if (affected.length || items.length)
		db.query("UPDATE memory_review_cursor SET generation=''").run();
}
