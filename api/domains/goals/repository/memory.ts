import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";

export const goalMemoryMigration: Migration = {
	id: "goals/0005-memory-position",
	after: ["goals/0004-excluded"],
	sql: `CREATE TABLE goals_memory_positions(
 principal TEXT NOT NULL, scope TEXT NOT NULL, position INTEGER NOT NULL CHECK(position>=0), generation TEXT NOT NULL, subscriptions TEXT NOT NULL,
 next_at INTEGER, PRIMARY KEY(principal,scope)) WITHOUT ROWID;`,
};
type Scope = { principal: string; scope: string };
type Position = {
	position: number;
	generation: string;
	subscriptions: string;
	nextAt: number | null;
};
export function goalMemoryPosition(db: Database, { principal, scope }: Scope) {
	return db
		.query<Position, string[]>(
			"SELECT position,generation,subscriptions,next_at AS nextAt FROM goals_memory_positions WHERE principal=? AND scope=?",
		)
		.get(principal, scope);
}
export function commitGoalMemoryPosition(
	db: Database,
	key: Scope,
	expected: number | null,
	value: Position,
) {
	if (
		!db.inTransaction ||
		value.position < (expected ?? 0) ||
		(goalMemoryPosition(db, key)?.position ?? null) !== expected
	)
		throw Error("memory_position_conflict");
	db.query(
		`INSERT INTO goals_memory_positions VALUES(?,?,?,?,?,?)
 ON CONFLICT(principal,scope) DO UPDATE SET position=excluded.position,generation=excluded.generation,subscriptions=excluded.subscriptions,next_at=excluded.next_at`,
	).run(
		key.principal,
		key.scope,
		value.position,
		value.generation,
		value.subscriptions,
		value.nextAt,
	);
}
