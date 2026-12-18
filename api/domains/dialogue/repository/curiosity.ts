import type { Database } from "bun:sqlite";
import type { Graph, GraphScope } from "eumenes-curiosity/graph";
import type { Migration } from "../../../infrastructure/sqlite";
import { packVector, unpackVector } from "../../../infrastructure/vector";

// The application owns the schema even when the optional engine is absent.
// No query text, query vectors or additional copies of passages are stored.
export const curiosityMigration: Migration = {
	id: "dialogue/0062-curiosity",
	after: ["dialogue/0061-specialist-asked"],
	sql: `CREATE TABLE dialogue_curiosity_graphs (
    principal TEXT NOT NULL, scope_key TEXT NOT NULL, state_json TEXT NOT NULL,
    PRIMARY KEY(principal,scope_key)
  ) WITHOUT ROWID;
  CREATE TABLE dialogue_curiosity_vectors (
    principal TEXT NOT NULL, scope_key TEXT NOT NULL, conversation_id TEXT NOT NULL,
    snapshot TEXT NOT NULL, space TEXT NOT NULL, document_hash TEXT NOT NULL, vector BLOB NOT NULL,
    PRIMARY KEY(principal,scope_key,conversation_id,document_hash)
  ) WITHOUT ROWID;
  CREATE INDEX dialogue_curiosity_by_conversation ON dialogue_curiosity_vectors(conversation_id);`,
};

// Keep the installed 0062 schema and bytes unchanged. Historical states are
// hints to reconciliation only. Current, authorized input determines the answers.
export const curiosityRevisionMigration: Migration = {
	id: "dialogue/0066-curiosity-revisions",
	after: ["dialogue/0065-initiative-controls"],
	sql: `CREATE TABLE dialogue_curiosity_revisions (
    principal TEXT NOT NULL, scope_key TEXT NOT NULL, state_json TEXT NOT NULL,
    PRIMARY KEY(principal,scope_key)
 ) WITHOUT ROWID;`,
};
function readGraph(
	db: Database,
	{ principal, scope }: GraphScope,
	legacy: boolean,
) {
	const row = db
		.query<{ state_json: string }, string[]>(
			legacy
				? "SELECT state_json FROM dialogue_curiosity_graphs WHERE principal=? AND scope_key=?"
				: "SELECT state_json FROM dialogue_curiosity_revisions WHERE principal=? AND scope_key=?",
		)
		.get(principal, scope);
	if (!row) return;
	const graph: Graph = JSON.parse(row.state_json);
	if (graph.scope.principal !== principal || graph.scope.scope !== scope)
		throw Error("curiosity_scope_mismatch");
	return graph;
}

type Partition = GraphScope & { conversationId: string; snapshot: string };
function writer(db: Database) {
	if (!db.inTransaction) throw new Error("curiosity_transaction_required");
}
function clearScope(db: Database, { principal, scope }: GraphScope) {
	db.query(
		"DELETE FROM dialogue_curiosity_vectors WHERE principal=? AND scope_key=?",
	).run(principal, scope);
}

/** All operations borrow the caller's connection. The graph is not an authorization grant. */
export const curiosityStorage = {
	previous(db: Database, key: GraphScope): Graph | undefined {
		return readGraph(db, key, false) ?? readGraph(db, key, true);
	},
	// A rollback reader may only use a legacy copy that still represents
	// the current state. New or changed knowledge needs a down-conversion.
	legacy(db: Database, key: GraphScope) {
		const next = readGraph(db, key, false),
			old = readGraph(db, key, true);
		if (next && JSON.stringify(next) !== JSON.stringify(old))
			throw Error("curiosity_legacy_unsafe");
		return old;
	},
	save(db: Database, graph: Graph) {
		writer(db);
		const { principal, scope } = graph.scope;
		const result = db
			.query(
				`INSERT INTO dialogue_curiosity_revisions(principal,scope_key,state_json)
      VALUES (?,?,?) ON CONFLICT(principal,scope_key) DO UPDATE SET state_json=excluded.state_json
      WHERE dialogue_curiosity_revisions.state_json<>excluded.state_json`,
			)
			.run(principal, scope, JSON.stringify(graph));
		if (result.changes) clearScope(db, graph.scope);
	},
	forget(db: Database, key: GraphScope) {
		writer(db);
		clearScope(db, key);
		db.query(
			"DELETE FROM dialogue_curiosity_revisions WHERE principal=? AND scope_key=?",
		).run(key.principal, key.scope);
		db.query(
			"DELETE FROM dialogue_curiosity_graphs WHERE principal=? AND scope_key=?",
		).run(key.principal, key.scope);
	},
	vectors(db: Database, part: Partition, space: string) {
		const rows = db
			.query<{ document_hash: string; vector: Uint8Array }, string[]>(
				`SELECT document_hash,vector
      FROM dialogue_curiosity_vectors
      WHERE principal=? AND scope_key=? AND conversation_id=? AND snapshot=? AND space=?`,
			)
			.all(
				part.principal,
				part.scope,
				part.conversationId,
				part.snapshot,
				space,
			);
		return new Map(
			rows.map((row) => [
				row.document_hash,
				Array.from(unpackVector(row.vector)),
			]),
		);
	},
	invalidate(db: Database, conversationId: string, snapshot: string) {
		writer(db);
		db.query(
			"DELETE FROM dialogue_curiosity_vectors WHERE conversation_id=? AND snapshot=?",
		).run(conversationId, snapshot);
	},
	revoke(db: Database, key: GraphScope, conversationId: string) {
		writer(db);
		db.query(
			"DELETE FROM dialogue_curiosity_vectors WHERE principal=? AND scope_key=? AND conversation_id=?",
		).run(key.principal, key.scope, conversationId);
	},
	sync(
		db: Database,
		part: Partition,
		space: string | undefined,
		passages: ReadonlyMap<string, number[]>,
	) {
		writer(db);
		const { principal, scope, conversationId, snapshot } = part;
		db.query(
			`DELETE FROM dialogue_curiosity_vectors WHERE principal=? AND scope_key=? AND conversation_id=?
      AND (snapshot<>? OR (? IS NOT NULL AND space<>?))`,
		).run(
			principal,
			scope,
			conversationId,
			snapshot,
			space ?? null,
			space ?? null,
		);
		if (!space || !passages.size) return;
		const put = db.query(`INSERT INTO dialogue_curiosity_vectors
      (principal,scope_key,conversation_id,snapshot,space,document_hash,vector)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(principal,scope_key,conversation_id,document_hash)
      DO UPDATE SET snapshot=excluded.snapshot,space=excluded.space,vector=excluded.vector`);
		for (const [hash, vector] of passages)
			put.run(
				principal,
				scope,
				conversationId,
				snapshot,
				space,
				hash,
				packVector(vector),
			);
	},
};
