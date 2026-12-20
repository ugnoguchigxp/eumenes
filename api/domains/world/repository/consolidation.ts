import type { Database } from "bun:sqlite";
import type { ScopeRef } from "eumenes-world-model";
import type {
	ConsolidationIdentity,
	ConsolidationMode,
	ConsolidationSourceStamp,
} from "../contracts/consolidation";

export const consolidationMigration = `
CREATE TABLE world_host_consolidation_policy (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, mode TEXT NOT NULL,
 generation INTEGER NOT NULL, PRIMARY KEY(principal,scope_key)
) WITHOUT ROWID;
CREATE TABLE world_host_consolidation_identity (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, claim_id TEXT NOT NULL, revision INTEGER NOT NULL,
 identity TEXT NOT NULL, fact_key TEXT NOT NULL, anchor_key TEXT NOT NULL, anchor TEXT NOT NULL,
 PRIMARY KEY(principal,scope_key,claim_id,revision)
) WITHOUT ROWID;
CREATE INDEX world_host_consolidation_fact ON world_host_consolidation_identity(principal,scope_key,fact_key);
CREATE INDEX world_host_consolidation_anchor ON world_host_consolidation_identity(principal,scope_key,anchor_key);
CREATE TABLE world_host_consolidation_pair (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, id TEXT NOT NULL,
 left_id TEXT NOT NULL, right_id TEXT NOT NULL, prepared_key TEXT NOT NULL, payload TEXT NOT NULL,
 ordinal INTEGER NOT NULL,
 PRIMARY KEY(principal,scope_key,id)
) WITHOUT ROWID;
CREATE INDEX world_host_consolidation_left ON world_host_consolidation_pair(principal,scope_key,left_id);
CREATE INDEX world_host_consolidation_right ON world_host_consolidation_pair(principal,scope_key,right_id);
CREATE INDEX world_host_consolidation_order ON world_host_consolidation_pair(principal,scope_key,ordinal);
CREATE TABLE world_host_consolidation_input (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, source_key TEXT NOT NULL, pair_id TEXT NOT NULL,
 PRIMARY KEY(principal,scope_key,source_key,pair_id),
 FOREIGN KEY(principal,scope_key,pair_id) REFERENCES world_host_consolidation_pair(principal,scope_key,id) ON DELETE CASCADE
) WITHOUT ROWID;
CREATE INDEX world_host_consolidation_input_pair ON world_host_consolidation_input(principal,scope_key,pair_id);
CREATE TABLE world_host_consolidation_separate (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, left_id TEXT NOT NULL, right_id TEXT NOT NULL,
 PRIMARY KEY(principal,scope_key,left_id,right_id)
) WITHOUT ROWID;
CREATE TABLE world_host_consolidation_stop (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, claim_id TEXT NOT NULL, revision INTEGER NOT NULL,
 PRIMARY KEY(principal,scope_key,claim_id,revision)
) WITHOUT ROWID;
CREATE TABLE world_host_consolidation_fact_stop (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, fact_key TEXT NOT NULL,
 PRIMARY KEY(principal,scope_key,fact_key)
) WITHOUT ROWID;
CREATE TABLE world_host_consolidation_source_stop (
 principal TEXT NOT NULL, scope_key TEXT NOT NULL, source_key TEXT NOT NULL,
 PRIMARY KEY(principal,scope_key,source_key)
) WITHOUT ROWID;
`;

type ClaimVersion = { id: string; revision: number };
export type BoundIdentity = ConsolidationIdentity & {
	generation: number;
	factKey: string;
	anchorKey: string;
	anchor: ConsolidationSourceStamp;
};
export type ConsolidationPair = {
	id: string;
	left: ClaimVersion;
	right: ClaimVersion;
	representative: string;
	kind: "exact" | "semantic";
	preparedKey: string;
	restoreEpoch: string;
	modeGeneration: number;
	inputs: ConsolidationSourceStamp[];
	windows: {
		anchor: ConsolidationSourceStamp["ref"];
		stamps: ConsolidationSourceStamp[];
	}[];
	identities: [BoundIdentity | null, BoundIdentity | null];
};

const values = (s: ScopeRef) => [s.principal, s.scopeKey] as const;
const ordered = (a: string, b: string) =>
	(a < b ? [a, b] : [b, a]) as [string, string];

export function consolidationPolicy(db: Database, scope: ScopeRef) {
	return (
		(db
			.query(
				"SELECT mode,generation FROM world_host_consolidation_policy WHERE principal=? AND scope_key=?",
			)
			.get(...values(scope)) as {
			mode: ConsolidationMode;
			generation: number;
		} | null) ?? { mode: "off" as const, generation: 0 }
	);
}

export function setConsolidationMode(
	db: Database,
	scope: ScopeRef,
	mode: ConsolidationMode,
) {
	db.query(
		`INSERT INTO world_host_consolidation_policy VALUES (?,?,?,1)
		ON CONFLICT(principal,scope_key) DO UPDATE SET mode=excluded.mode,generation=generation+1
		WHERE mode<>excluded.mode`,
	).run(...values(scope), mode);
}

export function identityOf(
	db: Database,
	scope: ScopeRef,
	ref: ClaimVersion,
): BoundIdentity | null {
	const row = db
		.query(
			`SELECT identity FROM world_host_consolidation_identity
		WHERE principal=? AND scope_key=? AND claim_id=? AND revision=?`,
		)
		.get(...values(scope), ref.id, ref.revision) as { identity: string } | null;
	return row ? JSON.parse(row.identity) : null;
}

export function bindIdentity(
	db: Database,
	scope: ScopeRef,
	ref: ClaimVersion,
	identity: BoundIdentity,
) {
	db.query(
		`INSERT INTO world_host_consolidation_identity VALUES (?,?,?,?,?,?,?,?)
		ON CONFLICT(principal,scope_key,claim_id,revision) DO UPDATE SET
		identity=excluded.identity,fact_key=excluded.fact_key,anchor_key=excluded.anchor_key,anchor=excluded.anchor`,
	).run(
		...values(scope),
		ref.id,
		ref.revision,
		JSON.stringify(identity),
		identity.factKey,
		identity.anchorKey,
		JSON.stringify(identity.anchor),
	);
}

export function sameFactVersions(
	db: Database,
	scope: ScopeRef,
	factKey: string,
): ClaimVersion[] {
	return db
		.query(
			`SELECT claim_id AS id,revision FROM world_host_consolidation_identity
		WHERE principal=? AND scope_key=? AND fact_key=?`,
		)
		.all(...values(scope), factKey) as ClaimVersion[];
}

export function consolidationPairs(
	db: Database,
	scope: ScopeRef,
	leftIds?: readonly string[],
): ConsolidationPair[] {
	const rows = leftIds
		? db
				.query(
					`SELECT payload FROM world_host_consolidation_pair
			WHERE principal=? AND scope_key=? AND left_id IN (SELECT value FROM json_each(?)) ORDER BY ordinal`,
				)
				.all(...values(scope), JSON.stringify(leftIds))
		: db
				.query(
					`SELECT payload FROM world_host_consolidation_pair
			WHERE principal=? AND scope_key=? ORDER BY ordinal`,
				)
				.all(...values(scope));
	return (rows as { payload: string }[]).map((row) => JSON.parse(row.payload));
}

export function incidentConsolidationPairs(
	db: Database,
	scope: ScopeRef,
	left: string,
	right: string,
) {
	return db
		.query(
			`SELECT id,prepared_key AS preparedKey FROM world_host_consolidation_pair
		WHERE principal=? AND scope_key=? AND (left_id IN (?,?) OR right_id IN (?,?)) ORDER BY id`,
		)
		.all(...values(scope), left, right, left, right) as {
		id: string;
		preparedKey: string;
	}[];
}

export function saveConsolidationPair(
	db: Database,
	scope: ScopeRef,
	pair: ConsolidationPair,
	sourceKeys: readonly string[],
) {
	db.query(
		`INSERT INTO world_host_consolidation_pair VALUES (?,?,?,?,?,?,?,
			(SELECT COALESCE(MAX(ordinal),0)+1 FROM world_host_consolidation_pair WHERE principal=? AND scope_key=?))
		ON CONFLICT(principal,scope_key,id) DO UPDATE SET
		prepared_key=excluded.prepared_key,payload=excluded.payload,ordinal=excluded.ordinal`,
	).run(
		...values(scope),
		pair.id,
		pair.left.id,
		pair.right.id,
		pair.preparedKey,
		JSON.stringify(pair),
		...values(scope),
	);
	db.query(
		`DELETE FROM world_host_consolidation_input
		WHERE principal=? AND scope_key=? AND pair_id=?`,
	).run(...values(scope), pair.id);
	const insert = db.query(
		"INSERT INTO world_host_consolidation_input VALUES (?,?,?,?)",
	);
	for (const key of new Set(sourceKeys))
		insert.run(...values(scope), key, pair.id);
}

export function keepSeparate(
	db: Database,
	scope: ScopeRef,
	left: string,
	right: string,
) {
	db.query(
		"INSERT OR IGNORE INTO world_host_consolidation_separate VALUES (?,?,?,?)",
	).run(...values(scope), ...ordered(left, right));
}

export function separatePairs(db: Database, scope: ScopeRef): Set<string> {
	const rows = db
		.query(
			`SELECT left_id AS left,right_id AS right
		FROM world_host_consolidation_separate WHERE principal=? AND scope_key=?`,
		)
		.all(...values(scope)) as { left: string; right: string }[];
	return new Set(
		rows.map((row) => JSON.stringify(ordered(row.left, row.right))),
	);
}

export function hasSeparation(
	db: Database,
	scope: ScopeRef,
	left: string,
	right: string,
) {
	return (
		db
			.query(
				`SELECT 1 FROM world_host_consolidation_separate
		WHERE principal=? AND scope_key=? AND left_id=? AND right_id=?`,
			)
			.get(...values(scope), ...ordered(left, right)) !== null
	);
}

export const consolidationPairKey = (left: string, right: string) =>
	JSON.stringify(ordered(left, right));

export function stoppedVersions(db: Database, scope: ScopeRef): Set<string> {
	const rows = db
		.query(
			`SELECT claim_id AS id,revision FROM world_host_consolidation_stop
		WHERE principal=? AND scope_key=?`,
		)
		.all(...values(scope)) as ClaimVersion[];
	return new Set(rows.map(claimVersionKey));
}

export const claimVersionKey = (ref: ClaimVersion) =>
	JSON.stringify([ref.id, ref.revision]);

export function stopConsolidatedVersion(
	db: Database,
	scope: ScopeRef,
	ref: ClaimVersion,
) {
	db.query(
		"INSERT OR IGNORE INTO world_host_consolidation_stop VALUES (?,?,?,?)",
	).run(...values(scope), ref.id, ref.revision);
}

export function stoppedFacts(db: Database, scope: ScopeRef): Set<string> {
	return new Set(
		(
			db
				.query(
					`SELECT fact_key AS key FROM world_host_consolidation_fact_stop
		WHERE principal=? AND scope_key=?`,
				)
				.all(...values(scope)) as { key: string }[]
		).map((row) => row.key),
	);
}

export function stopConsolidatedFact(
	db: Database,
	scope: ScopeRef,
	key: string,
) {
	db.query(
		"INSERT OR IGNORE INTO world_host_consolidation_fact_stop VALUES (?,?,?)",
	).run(...values(scope), key);
}

export function purgeConsolidationSource(
	db: Database,
	scope: ScopeRef,
	source: string,
) {
	db.query(
		"INSERT OR IGNORE INTO world_host_consolidation_source_stop VALUES (?,?,?)",
	).run(...values(scope), source);
	db.query(
		`DELETE FROM world_host_consolidation_pair WHERE principal=? AND scope_key=?
		AND id IN (SELECT pair_id FROM world_host_consolidation_input
			WHERE principal=? AND scope_key=? AND source_key=?)`,
	).run(...values(scope), ...values(scope), source);
	db.query(
		"DELETE FROM world_host_consolidation_identity WHERE principal=? AND scope_key=? AND anchor_key=?",
	).run(...values(scope), source);
}

export function consolidationSourceStopped(
	db: Database,
	scope: ScopeRef,
	source: string,
) {
	return (
		db
			.query(
				`SELECT 1 FROM world_host_consolidation_source_stop
		WHERE principal=? AND scope_key=? AND source_key=?`,
			)
			.get(...values(scope), source) !== null
	);
}

export function purgeConsolidationClaim(
	db: Database,
	scope: ScopeRef,
	id: string,
) {
	db.query(
		`DELETE FROM world_host_consolidation_pair WHERE principal=? AND scope_key=?
		AND (left_id=? OR right_id=?)`,
	).run(...values(scope), id, id);
	db.query(
		"DELETE FROM world_host_consolidation_identity WHERE principal=? AND scope_key=? AND claim_id=?",
	).run(...values(scope), id);
	db.query(
		`DELETE FROM world_host_consolidation_separate WHERE principal=? AND scope_key=?
		AND (left_id=? OR right_id=?)`,
	).run(...values(scope), id, id);
	db.query(
		"DELETE FROM world_host_consolidation_stop WHERE principal=? AND scope_key=? AND claim_id=?",
	).run(...values(scope), id);
}
