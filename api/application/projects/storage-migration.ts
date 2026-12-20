import type { Database } from "bun:sqlite";
import { lstatSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { openStore, type SqliteStore } from "../../infrastructure/sqlite";
import {
	legacyProjectLocks,
	retireLegacyProjectLocks,
} from "../../domains/kanban";
import { workspaceLocks } from "../../domains/projects";
import {
	columns,
	dedicatedMigrations,
	identifier,
	identity,
	legacyTables,
	restoreSequences,
	restoreTransaction,
	sequences,
	storeLink,
	type StoreLink,
} from "./storage-schema";

export function projectDatabasePath(mainFile: string) {
	const path = join(dirname(resolve(mainFile)), "projects.sqlite3");
	if (path === resolve(mainFile)) throw Error("project_database_path_conflict");
	return path;
}
export function checkDatabasePath(file: string, required: boolean) {
	const stat = lstatSync(file, { throwIfNoEntry: false });
	if (!stat && required) throw Error("project_database_missing");
	if (stat && (!stat.isFile() || stat.nlink !== 1))
		throw Error("project_database_invalid");
	return !!stat;
}

function stream(db: Database, table: string) {
	return db
		.query<Record<string, string | number | null>, []>(
			"SELECT rowid AS _source_row,* FROM " +
				identifier(table) +
				" ORDER BY rowid",
		)
		.iterate();
}
function transfer(source: Database, target: Database, key: string) {
	restoreTransaction(target, () => {
		for (const table of legacyTables) {
			const name = identifier(table);
			const fields = columns(source, table);
			if (!fields.length || !isDeepStrictEqual(fields, columns(target, table)))
				throw Error("project_storage_schema_mismatch");
			if (table === "project_change_control")
				target.exec("DELETE FROM project_change_control");
			if (target.query("SELECT 1 FROM " + name + " LIMIT 1").get())
				throw Error("project_target_not_empty");
			const insert = target.prepare(
				`INSERT INTO ${name}(rowid,${fields.join(",")}) VALUES(?,${fields.map(() => "?").join(",")})`,
			);
			try {
				for (const row of stream(source, table))
					insert.run(...Object.values(row));
			} finally {
				insert.finalize();
			}
		}
		restoreSequences(target, sequences(source));
		for (const lock of legacyProjectLocks(source)) {
			if (!workspaceLocks.reserve(target, lock))
				throw Error("project_lock_conflict");
		}
		target.run("INSERT INTO store_identity(singleton,identity) VALUES(1,?)", [
			key,
		]);
		verifyTransfer(source, target);
	});
}

function verifyTransfer(source: Database, target: Database) {
	const changed = () => Error("project_transfer_mismatch");
	for (const table of legacyTables) {
		const to = stream(target, table);
		for (const row of stream(source, table))
			if (!isDeepStrictEqual(row, to.next().value)) throw changed();
		if (!to.next().done) throw changed();
	}
	if (!isDeepStrictEqual(sequences(source), sequences(target))) throw changed();
	const locks = legacyProjectLocks(source);
	if (
		target
			.query<{ n: number }, []>(
				"SELECT count(*) AS n FROM project_workspace_guards",
			)
			.get()?.n !== locks.length
	)
		throw changed();
	for (const lock of locks)
		if (
			!isDeepStrictEqual(workspaceLocks.read(target, lock.workspaceRef), lock)
		)
			throw changed();
}

function cutOver(source: Database, target: Database, link: StoreLink) {
	if (identity(target)?.identity !== link.identity || identity(target)?.pending)
		throw Error("project_database_mismatch");
	// All of the old tables and the pointer change in ONE host transaction.
	// If power is lost before this commit the original remains authoritative.
	source.exec("PRAGMA foreign_keys=OFF");
	try {
		source.transaction(() => {
			verifyTransfer(source, target);
			retireLegacyProjectLocks(source);
			for (const table of [...legacyTables].reverse())
				source.exec("DROP TABLE " + identifier(table));
			if (
				source.run(
					"UPDATE eumenes_store_links SET migrated=1 WHERE name='projects' AND identity=? AND migrated=0",
					[link.identity],
				).changes !== 1
			)
				throw Error("project_cutover_conflict");
		})();
	} finally {
		source.exec("PRAGMA foreign_keys=ON");
	}
}

export async function migrateProjectStorage(
	main: SqliteStore,
	mainFile: string,
) {
	const file = projectDatabasePath(mainFile);
	let link = main.read(storeLink);
	const exists = checkDatabasePath(file, !!link?.migrated);
	if (!link) {
		if (exists) throw Error("project_database_unpaired");
		// The host migration introducing eumenes_store_links already caused
		// openStore to back up an existing database before changing its schema.
		link = await main.write((db) => {
			db.run(
				"INSERT INTO eumenes_store_links(name,identity) VALUES('projects',?)",
				[crypto.randomUUID()],
			);
			return storeLink(db)!;
		});
	}
	const key = link.identity;
	const store = openStore(file, dedicatedMigrations, {
		checkExisting(db) {
			if (!link.migrated) return;
			const paired = db
				.query(
					"SELECT 1 FROM sqlite_master WHERE type='table' AND name='store_identity'",
				)
				.get();
			if (!paired || identity(db)?.identity !== key)
				throw Error("project_database_mismatch");
		},
	});
	try {
		const target = store.read(identity);
		if (target?.identity !== key && (target || link.migrated))
			throw Error("project_database_mismatch");
		if (!link.migrated) {
			if (!target)
				await store.maintenance!((db) =>
					main.read((source) => transfer(source, db, key)),
				);
			const pending = link;
			await main.maintenance!((db) =>
				store.read((target) => cutOver(db, target, pending)),
			);
		}
		return store;
	} catch (error) {
		await store.close();
		throw error;
	}
}
