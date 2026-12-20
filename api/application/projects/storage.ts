import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../infrastructure/sqlite";
import {
	localWorkspaceGuards,
	observeWorkspaceOwner,
	type WorkspaceGuard,
} from "../../domains/kanban";
import { workspaceLocks } from "../../domains/projects";
import { migrateProjectStorage } from "./storage-migration";
import {
	installUndoTriggers,
	projectJournal,
	recoverProjectJournal,
} from "./storage-journal";
import { storeLink } from "./storage-schema";

/** One shared project database for the lifetime of this Eumenes installation.
 * Folder paths and project IDs never participate in selecting the database. */
export async function openProjectStorage(main: SqliteStore, filename: string) {
	const store = await migrateProjectStorage(main, filename);
	const stops: (() => void)[] = [];
	try {
		const link = main.read(storeLink)!;
		await store.maintenance!((db) => {
			recoverProjectJournal(db, link.decision);
			installUndoTriggers(db);
		});
		if (!store.participate) throw Error("transaction_owner_required");
		const participant = store.participate(main, projectJournal);
		const transactions = {
			writer(db: Database) {
				return store.isWriter?.(db) ? db : participant.writer(db);
			},
			read<T>(db: Database, read: (db: Database) => T) {
				if (store.isWriter?.(db)) return read(db);
				const current = participant.current(db);
				return current ? read(current) : store.read(read);
			},
		};
		// No shared folder lock table. Main's terminal and ordinary coding
		// tools see a veto only on a common workspace, not a second lease.
		const other = (workspace: string): WorkspaceGuard | null =>
			store.read((db) => {
				const held = workspaceLocks.read(db, workspace);
				return held
					? { ...held, executorId: "project-supervision", mode: "exclusive" }
					: null;
			});
		stops.push(main.read((db) => observeWorkspaceOwner(db, other)));
		stops.push(await main.write((db) => observeWorkspaceOwner(db, other)));
		return {
			main,
			store,
			transactions,
			workspaceOccupied: (workspace: string) =>
				main.read((db) => localWorkspaceGuards(db, workspace).length > 0),
			async close() {
				for (const stop of stops) stop();
				await store.close();
			},
		};
	} catch (error) {
		for (const stop of stops) stop();
		await store.close();
		throw error;
	}
}
export type ProjectStorage = Awaited<ReturnType<typeof openProjectStorage>>;
