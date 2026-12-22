import type { Database } from "bun:sqlite";
import type { Migration } from "../../infrastructure/sqlite";
import {
	legacyProjectTables,
	preparationTables,
	projectStoreMigrations,
} from "../../domains/projects";
import {
	projectSupervisionTables,
	projectSupervisionMigration,
} from "../../domains/development-supervision";

export const legacyTables = [
	...legacyProjectTables,
	...projectSupervisionTables,
];
export const projectTables = [
	...legacyTables,
	"project_workspace_guards",
	...preparationTables,
];
export const dedicatedMigrations: readonly Migration[] = [
	...projectStoreMigrations,
	{ ...projectSupervisionMigration, after: [] },
	{
		id: "project-storage/0001-identity",
		after: ["projects/0017-workspace-guards", projectSupervisionMigration.id],
		sql: `CREATE TABLE store_identity(singleton INTEGER PRIMARY KEY CHECK(singleton=1),identity TEXT NOT NULL, pending TEXT, sequences TEXT);
		CREATE TABLE store_undo(target TEXT NOT NULL,source_row INTEGER NOT NULL,previous TEXT);`,
	},
];

export type StoreLink = {
	identity: string;
	migrated: number;
	decision: string | null;
};
export function storeLink(db: Database) {
	return db
		.query<StoreLink, []>(
			"SELECT identity,migrated,decision FROM eumenes_store_links WHERE name='projects'",
		)
		.get();
}
export function identity(db: Database) {
	return db
		.query<
			{ identity: string; pending: string | null; sequences: string | null },
			[]
		>("SELECT identity,pending,sequences FROM store_identity WHERE singleton=1")
		.get();
}

export function columns(db: Database, table: string) {
	return db
		.query<{ name: string }, [string]>(
			"SELECT name FROM pragma_table_info(?) ORDER BY cid",
		)
		.all(table)
		.map((c) => identifier(c.name));
}
export function identifier(name: string) {
	if (!/^[a-zA-Z0-9_]+$/.test(name)) throw Error("invalid_storage_identifier");
	return '"' + name + '"';
}

export function sequences(db: Database) {
	return db
		.query<{ name: string; seq: number }, []>(
			"SELECT name,seq FROM sqlite_sequence ORDER BY name",
		)
		.all()
		.filter((row) => projectTables.includes(row.name));
}
export function restoreSequences(
	db: Database,
	rows: ReturnType<typeof sequences>,
) {
	for (const row of sequences(db))
		db.run("DELETE FROM sqlite_sequence WHERE name=?", [row.name]);
	for (const row of rows)
		db.run("INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)", [
			row.name,
			row.seq,
		]);
}
export function validateDatabase(db: Database) {
	const integrity = db.query("PRAGMA integrity_check").all();
	if (
		integrity.length !== 1 ||
		Object.values(integrity[0] ?? {})[0] !== "ok" ||
		db.query("PRAGMA foreign_key_check").get()
	)
		throw Error("project_storage_check_failed");
}

// Restoring exact rows must not cascade, generate duplicate notices or advance
// counters. This runs on an exclusively owned writer before publishing changes.
export function restoreTransaction(db: Database, operation: () => void) {
	if (db.inTransaction) throw Error("project_recovery_in_transaction");
	db.exec("PRAGMA foreign_keys=OFF");
	try {
		db.transaction(() => {
			const triggers = db
				.query<{ name: string; sql: string; tbl_name: string }, []>(
					"SELECT name,sql,tbl_name FROM sqlite_master WHERE type='trigger'",
				)
				.all()
				.filter((t) => projectTables.includes(t.tbl_name));
			for (const t of triggers) db.exec("DROP TRIGGER " + identifier(t.name));
			operation();
			for (const t of triggers) db.exec(t.sql);
			validateDatabase(db);
		})();
	} finally {
		db.exec("PRAGMA foreign_keys=ON");
	}
}
