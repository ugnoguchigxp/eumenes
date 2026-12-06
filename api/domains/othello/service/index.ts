import type { Database } from "bun:sqlite";
import {
	moveInputSchema,
	startInputSchema,
	type GameState,
	type OthelloReceipt,
} from "../contracts";
import { currentGame, receiptOf, saveGame, saveReceipt } from "../repository";
import { chooseMove } from "./ai";
import { conversationFacts, type OthelloScreenReport } from "./conversation";
import { boardData, newGame, userMove, type MoveChooser } from "./game";

/**
 * One saved game played against the AI. Before the first game is saved the screen shows a new
 * game with the user on black (revision 0). Every write checks the revision the screen saw and
 * replays a repeated request id with its first receipt.
 */
export function createOthello(
	options: { clock?: () => string; choose?: MoveChooser } = {},
) {
	const clock = options.clock ?? (() => new Date().toISOString());
	const choose = options.choose ?? chooseMove;
	const current = (db: Database) =>
		currentGame(db) ?? { state: newGame("black", choose), revision: 0 };
	function write(
		db: Database,
		requestId: string,
		expectedRevision: string,
		action: OthelloReceipt["action"],
		next: (state: GameState) => GameState,
	) {
		const game = current(db);
		if (Number(expectedRevision) !== game.revision)
			throw new Error("revision_conflict");
		const revision = game.revision + 1;
		saveGame(db, next(game.state), revision, clock());
		const receipt: OthelloReceipt = { id: requestId, action, revision };
		saveReceipt(db, receipt);
		return { receipt, replay: false };
	}
	return {
		gameInTransaction(db: Database) {
			const game = current(db);
			return boardData(game.state, game.revision);
		},
		/** What the conversation may know of the game the screen reported drawing (see `conversationFacts`). */
		conversationFactsInTransaction(db: Database, screen: OthelloScreenReport) {
			const game = current(db);
			return conversationFacts(boardData(game.state, game.revision), screen);
		},
		startInTransaction(db: Database, requestId: string, raw: unknown) {
			const replay = receiptOf(db, requestId);
			if (replay) return { receipt: replay, replay: true };
			const input = startInputSchema.safeParse(raw);
			if (!input.success) throw new Error("invalid_othello_input");
			return write(db, requestId, input.data.expectedRevision, "started", () =>
				newGame(input.data.userColor, choose),
			);
		},
		moveInTransaction(db: Database, requestId: string, raw: unknown) {
			const replay = receiptOf(db, requestId);
			if (replay) return { receipt: replay, replay: true };
			const input = moveInputSchema.safeParse(raw);
			if (!input.success) throw new Error("invalid_othello_input");
			return write(db, requestId, input.data.expectedRevision, "moved", (s) =>
				userMove(s, input.data.cell, choose),
			);
		},
		readInTransaction: receiptOf,
	};
}
