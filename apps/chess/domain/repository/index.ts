import type { Database } from "bun:sqlite";
import type { Migration } from "../../../../api/infrastructure/sqlite";
import {
	gameStateSchema,
	type GameState,
	type ChessReceipt,
} from "../contracts";

export const migrations: readonly Migration[] = [
	{
		id: "chess/0001-games",
		after: ["othello/0001-games"],
		sql: `
CREATE TABLE chess_games(id TEXT PRIMARY KEY CHECK(id='current'),state TEXT NOT NULL,revision INTEGER NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE chess_operations(id TEXT PRIMARY KEY,receipt TEXT NOT NULL);
`,
	},
];

/** The one game in progress, or null before the first game was saved. */
export function currentGame(
	db: Database,
): { state: GameState; revision: number } | null {
	const row = db
		.query("SELECT state,revision FROM chess_games WHERE id='current'")
		.get() as { state: string; revision: number } | null;
	if (!row) return null;
	return {
		state: gameStateSchema.parse(JSON.parse(row.state)),
		revision: row.revision,
	};
}

export function saveGame(
	db: Database,
	state: GameState,
	revision: number,
	at: string,
) {
	db.query(
		"INSERT INTO chess_games(id,state,revision,updated_at) VALUES('current',?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,revision=excluded.revision,updated_at=excluded.updated_at",
	).run(JSON.stringify(state), revision, at);
}

export function receiptOf(db: Database, id: string): ChessReceipt | null {
	const row = db
		.query("SELECT receipt FROM chess_operations WHERE id=?")
		.get(id) as { receipt: string } | null;
	return row ? (JSON.parse(row.receipt) as ChessReceipt) : null;
}

export function saveReceipt(db: Database, receipt: ChessReceipt) {
	db.query("INSERT INTO chess_operations(id,receipt) VALUES(?,?)").run(
		receipt.id,
		JSON.stringify(receipt),
	);
}
