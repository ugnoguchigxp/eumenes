import type { Database } from "bun:sqlite";
import type { Migration } from "../../../../api/infrastructure/sqlite";
import {
	gameStateSchema,
	type GameState,
	type OthelloFinishedGame,
	type OthelloReceipt,
} from "../contracts";

export const migrations: readonly Migration[] = [
	{
		id: "othello/0001-games",
		after: ["usage/0001-rates"],
		sql: `
CREATE TABLE othello_games(id TEXT PRIMARY KEY CHECK(id='current'),state TEXT NOT NULL,revision INTEGER NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE othello_operations(id TEXT PRIMARY KEY,receipt TEXT NOT NULL);
`,
	},
	{
		id: "othello/0002-last-result",
		after: ["othello/0001-games"],
		sql: `CREATE TABLE othello_last_result(id INTEGER PRIMARY KEY CHECK(id=1), result TEXT NOT NULL);`,
	},
];

/** The one game in progress, or null before the first game was saved. */
export function currentGame(
	db: Database,
): { state: GameState; revision: number } | null {
	const row = db
		.query("SELECT state,revision FROM othello_games WHERE id='current'")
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
		"INSERT INTO othello_games(id,state,revision,updated_at) VALUES('current',?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,revision=excluded.revision,updated_at=excluded.updated_at",
	).run(JSON.stringify(state), revision, at);
}

export function receiptOf(db: Database, id: string): OthelloReceipt | null {
	const row = db
		.query("SELECT receipt FROM othello_operations WHERE id=?")
		.get(id) as { receipt: string } | null;
	return row ? (JSON.parse(row.receipt) as OthelloReceipt) : null;
}

export function saveReceipt(db: Database, receipt: OthelloReceipt) {
	db.query("INSERT INTO othello_operations(id,receipt) VALUES(?,?)").run(
		receipt.id,
		JSON.stringify(receipt),
	);
}

/** A single finished result survives the next start. Receipts and the board remain separate. */
export function saveLastResult(db: Database, result: OthelloFinishedGame) {
	db.query(
		"INSERT INTO othello_last_result(id,result) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET result=excluded.result",
	).run(JSON.stringify(result));
}

export function lastResult(db: Database): OthelloFinishedGame | null {
	const row = db
		.query("SELECT result FROM othello_last_result WHERE id=1")
		.get() as { result: string } | null;
	return row ? JSON.parse(row.result) : null;
}
