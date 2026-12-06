import type { Database } from "bun:sqlite";
import type { Migration } from "../../../../api/infrastructure/sqlite";
import type { DropDuelReceipt } from "../contracts";

export const migrations: readonly Migration[] = [
	{
		id: "drop-duel/0001-phases",
		after: ["chess/0001-games"],
		sql: `
CREATE TABLE drop_duel_phases(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,receipt TEXT NOT NULL);
`,
	},
];

/** Phases older than the newest this many are dropped when a phase is saved. */
const KEEP = 200;

export function receiptOf(db: Database, id: string): DropDuelReceipt | null {
	const row = db
		.query("SELECT receipt FROM drop_duel_phases WHERE id=?")
		.get(id) as { receipt: string } | null;
	return row ? (JSON.parse(row.receipt) as DropDuelReceipt) : null;
}

export function saveReceipt(db: Database, receipt: DropDuelReceipt) {
	db.query("INSERT INTO drop_duel_phases(id,receipt) VALUES(?,?)").run(
		receipt.id,
		JSON.stringify(receipt),
	);
	db.query(
		"DELETE FROM drop_duel_phases WHERE seq <= (SELECT MAX(seq) FROM drop_duel_phases) - ?",
	).run(KEEP);
}

/** The newest phases, newest first. */
export function latestReceipts(db: Database, limit: number): DropDuelReceipt[] {
	const rows = db
		.query("SELECT receipt FROM drop_duel_phases ORDER BY seq DESC LIMIT ?")
		.all(limit) as { receipt: string }[];
	return rows.map((r) => JSON.parse(r.receipt) as DropDuelReceipt);
}
