import type { Database } from "bun:sqlite";
import type { ParticipantJournal } from "../../infrastructure/sqlite";
import {
	columns,
	identifier,
	identity,
	projectTables,
	restoreSequences,
	restoreTransaction,
	sequences,
} from "./storage-schema";

// Persistent undo rows exist only between the two commits. The host only
// sees a random decision ID, never SQL, document contents or dialogue text.
export function installUndoTriggers(db: Database) {
	for (const table of projectTables) {
		const name = identifier(table);
		const before =
			"json_array(" +
			columns(db, table)
				.map((field) => "OLD." + field)
				.join(",") +
			")";
		for (const change of ["INSERT", "UPDATE", "DELETE"]) {
			const add = change === "INSERT";
			db.exec(`CREATE TEMP TRIGGER ${identifier("undo_" + table + "_" + change)}
				${add ? "AFTER" : "BEFORE"} ${change} ON main.${name}
				WHEN (SELECT pending FROM store_identity WHERE singleton=1) IS NOT NULL BEGIN
					INSERT INTO store_undo(target,source_row,previous)
					VALUES('${table}',${add ? "NEW" : "OLD"}.rowid,${add ? "NULL" : before});
				END;`);
		}
	}
}

function finish(db: Database, committed: boolean) {
	const pending = identity(db);
	if (!pending?.pending || !pending.sequences)
		throw Error("project_journal_missing");
	const clear = () => {
		db.exec(
			"DELETE FROM store_undo; UPDATE store_identity SET pending=NULL,sequences=NULL WHERE singleton=1",
		);
	};
	if (committed) {
		db.transaction(clear)();
		return;
	}
	restoreTransaction(db, () => {
		// Keep only the first image of each row. Delete all touched keys before
		// restoring any, even if a unique value moved between two records.
		db.exec("UPDATE store_identity SET pending=NULL WHERE singleton=1");
		const changes = db
			.query<
				{ target: string; source_row: number; previous: string | null },
				[]
			>(
				`SELECT target,source_row,previous FROM store_undo WHERE rowid IN
			(SELECT min(rowid) FROM store_undo GROUP BY target,source_row)`,
			)
			.all();
		for (const { target, source_row } of changes) {
			if (!projectTables.includes(target))
				throw Error("invalid_project_journal");
			db.run("DELETE FROM " + identifier(target) + " WHERE rowid=?", [
				source_row,
			]);
		}
		for (const { target, source_row, previous } of changes) {
			if (!previous) continue;
			const values = JSON.parse(previous) as (string | number | null)[];
			const fields = columns(db, target);
			if (fields.length !== values.length)
				throw Error("invalid_project_journal");
			db.run(
				`INSERT INTO ${identifier(target)}(rowid,${fields.join(",")}) VALUES(?,${fields.map(() => "?").join(",")})`,
				[source_row, ...values],
			);
		}
		restoreSequences(db, JSON.parse(pending.sequences!));
		clear();
	});
}

export function recoverProjectJournal(db: Database, decision: string | null) {
	const state = identity(db);
	if (!state) throw Error("project_database_unpaired");
	if (state.pending) finish(db, state.pending === decision);
	if (db.query("SELECT 1 FROM store_undo LIMIT 1").get())
		throw Error("invalid_project_journal");
}

export const projectJournal: ParticipantJournal = {
	start(db) {
		const changed = db.run(
			"UPDATE store_identity SET pending=?,sequences=? WHERE singleton=1 AND pending IS NULL",
			[crypto.randomUUID(), JSON.stringify(sequences(db))],
		).changes;
		if (!changed) throw Error("project_recovery_required");
	},
	prepare(main, db) {
		if (!db.query("SELECT 1 FROM store_undo LIMIT 1").get()) return false;
		const state = identity(db);
		if (
			!state?.pending ||
			main.run(
				"UPDATE eumenes_store_links SET decision=? WHERE name='projects' AND identity=? AND migrated=1",
				[state.pending, state.identity],
			).changes !== 1
		)
			throw Error("project_database_mismatch");
		return true;
	},
	finish,
};
