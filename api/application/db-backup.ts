import { Database } from "bun:sqlite";
import { realpathSync, unlinkSync } from "node:fs";
import { loadProcessConfig } from "../infrastructure/config";
import {
	openStore,
	readAppliedMigrationIds,
	type Migration,
	type SqliteStore,
} from "../infrastructure/sqlite";
import {
	backupOnRequest,
	unpackBackup,
} from "../infrastructure/sqlite/pre-migration-backup";
import { migrations } from "./migrations";
import {
	checkDatabasePath,
	projectDatabasePath,
} from "./projects/storage-migration";
import {
	dedicatedMigrations,
	identity,
	storeLink,
} from "./projects/storage-schema";

function openExisting(path: string, catalog: readonly Migration[]) {
	const reader = new Database(path, { readonly: true });
	let applied: Set<string>;
	try {
		applied = readAppliedMigrationIds(reader, catalog);
	} finally {
		reader.close();
	}
	// openStore takes the normal exclusive owner lock, so a running API refuses the backup.
	const store = openStore(
		path,
		catalog.filter((m) => applied.has(m.id)),
	);
	return { store, applied };
}

/** Acquire both owners before either snapshot. No services or pending migrations. */
export async function backupDatabaseOnRequest(filename: string) {
	const path = realpathSync(filename);
	const { store, applied } = openExisting(path, migrations);
	let projects: SqliteStore | undefined;
	try {
		const link =
			applied.has("application/0001-project-storage") && store.read(storeLink);
		const file = projectDatabasePath(path);
		if (link && link.migrated) {
			checkDatabasePath(file, true);
			projects = openExisting(file, dedicatedMigrations).store;
			const state = projects.read(identity);
			if (state?.identity !== link.identity)
				throw Error("project_database_mismatch");
			if (state.pending) throw Error("project_recovery_required");
		}
		const stamp = new Date();
		const now = () => stamp;
		const backupPath = await store.maintenance!((db) =>
			backupOnRequest(db, path, { now }),
		);
		try {
			const projectBackupPath = await projects?.maintenance!((db) =>
				backupOnRequest(db, file, { now }),
			);
			return { backupPath, projectBackupPath };
		} catch (error) {
			unlinkSync(backupPath);
			throw error;
		}
	} finally {
		try {
			await projects?.close();
		} finally {
			await store.close();
		}
	}
}

if (import.meta.main && process.argv[2] === "--unpack") {
	const [backup, target] = process.argv.slice(3);
	try {
		if (!backup || !target) throw Error("two_paths_required");
		await unpackBackup(backup, target);
		console.log(JSON.stringify({ target: realpathSync(target) }));
	} catch (error) {
		console.error(
			`db_unpack_failed: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`,
			"(usage: bun run db:unpack <backup> <path that does not exist yet>)",
		);
		process.exitCode = 1;
	}
} else if (import.meta.main) {
	try {
		console.log(
			JSON.stringify(await backupDatabaseOnRequest(loadProcessConfig().dbPath)),
		);
	} catch {
		console.error("db_backup_failed (stop the API before backing up)");
		process.exitCode = 1;
	}
}
