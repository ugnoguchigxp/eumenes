import type { Database } from "bun:sqlite";
import {
	moveInputSchema,
	retryInputSchema,
	startInputSchema,
	type ChessFinishedGame,
	type ChessReceipt,
	type GameState,
} from "../contracts";
import {
	currentGame,
	lastResult,
	saveLastResult,
	receiptOf,
	saveGame,
	saveReceipt,
} from "../repository";
import { chooseMove } from "./ai";
import {
	boardAnswer,
	conversationFacts,
	opponentNotice,
	opponentTask,
	playAnswer,
	playRefusals,
	screenNotice,
	type ChessScreenReport,
	type ScreenAction,
} from "./conversation";
import {
	awaitsConversation,
	boardData,
	newGame,
	opponentChoices,
	opponentMove,
	resolveMove,
	userMove,
	type MoveChooser,
} from "./game";

/**
 * One saved game played against the search AI or the conversation. Before the first game is saved the screen shows
 * a new game with the user on white against the search AI (revision 0). Every write checks the revision the screen
 * saw and replays a repeated request id with its first receipt.
 */
export function createChess(
	options: {
		clock?: () => string;
		choose?: MoveChooser;
		recordResultInTransaction?: (
			db: Database,
			result: ChessFinishedGame,
		) => void;
	} = {},
) {
	const clock = options.clock ?? (() => new Date().toISOString());
	const choose = options.choose ?? chooseMove;
	const current = (db: Database) =>
		currentGame(db) ?? { state: newGame("white", choose), revision: 0 };
	function write(
		db: Database,
		requestId: string,
		expectedRevision: string,
		action: ChessReceipt["action"],
		next: (state: GameState) => GameState,
	) {
		const game = current(db);
		if (Number(expectedRevision) !== game.revision)
			throw new Error("revision_conflict");
		const revision = game.revision + 1;
		const state = next(game.state);
		const receipt: ChessReceipt = { id: requestId, action, revision };
		// Roll back the board, receipt and last result together before an opponent job retries or stalls.
		db.transaction(() => {
			saveGame(db, state, revision, clock());
			saveReceipt(db, receipt);
			if (!game.state.outcome && state.outcome) {
				const result = boardData(state, revision).result;
				if (result) {
					const finished = { revision, ...result };
					saveLastResult(db, finished);
					options.recordResultInTransaction?.(db, finished);
				}
			}
		})();
		return { receipt, replay: false };
	}
	const data = (db: Database) => {
		const game = current(db);
		return boardData(game.state, game.revision);
	};
	function move(db: Database, requestId: string, raw: unknown) {
		const replay = receiptOf(db, requestId);
		if (replay) return { receipt: replay, replay: true };
		const input = moveInputSchema.safeParse(raw);
		if (!input.success) throw new Error("invalid_chess_input");
		return write(db, requestId, input.data.expectedRevision, "moved", (s) =>
			userMove(s, input.data.move, choose),
		);
	}
	return {
		gameInTransaction: data,
		latestResultInTransaction: lastResult,
		/** What the conversation may know of the game the screen reported drawing (see `conversationFacts`). */
		conversationFactsInTransaction: (db: Database, screen: ChessScreenReport) =>
			conversationFacts(data(db), screen),
		/** The notice for the conversation whose screen moved or started a game (see `screenNotice`). */
		screenNoticeInTransaction(
			db: Database,
			action:
				| { kind: "moved"; move: string }
				| Exclude<ScreenAction, { kind: "moved" }>,
		) {
			const board = data(db);
			if (action.kind !== "moved") return screenNotice(board, action);
			// The user's move is the last one of the user's side in the saved record.
			const san = board.recent.find((n) => n.by === "user")?.san ?? action.move;
			return screenNotice(board, { kind: "moved", san });
		},
		/**
		 * A move the conversation makes for the user (UCI or standard algebraic notation), on the board revision it
		 * saw. A refused move saves nothing and answers why with the board as it is; any other failure throws. In a game
		 * the conversation plays against the user it moves no piece for the user.
		 */
		playInTransaction(
			db: Database,
			requestId: string,
			input: { move: string; revision: number },
		): string {
			let refused: string | undefined;
			try {
				const game = current(db);
				if (game.state.opponent)
					throw new Error("chess_not_available_against_you");
				if (game.revision !== input.revision)
					throw new Error("revision_conflict");
				if (game.state.outcome) throw new Error("chess_game_over");
				if (game.state.turn !== game.state.userColor)
					throw new Error("chess_not_user_turn");
				const uci = resolveMove(game.state, input.move);
				if (!uci) throw new Error("chess_illegal_move");
				move(db, requestId, {
					expectedRevision: String(input.revision),
					move: uci,
				});
			} catch (error) {
				const code = error instanceof Error ? error.message : "";
				if (!playRefusals.has(code)) throw error;
				refused = code;
			}
			return playAnswer(input, data(db), refused);
		},
		/** The saved board, as the conversation reads it on request (`boardAnswer`). */
		boardAnswerInTransaction: (db: Database) => boardAnswer(data(db)),
		/**
		 * A new game. Against the conversation (`opponent: "conversation"`) it needs the conversation the screen is open
		 * in, which plays the other side for the whole game.
		 */
		startInTransaction(
			db: Database,
			requestId: string,
			raw: unknown,
			conversationId?: string,
		) {
			const replay = receiptOf(db, requestId);
			if (replay) return { receipt: replay, replay: true };
			const input = startInputSchema.safeParse(raw);
			if (!input.success) throw new Error("invalid_chess_input");
			const against = input.data.opponent === "conversation";
			if (against && !conversationId)
				throw new Error("chess_opponent_unavailable");
			return write(db, requestId, input.data.expectedRevision, "started", () =>
				newGame(
					input.data.userColor,
					choose,
					against ? { conversationId: conversationId! } : undefined,
				),
			);
		},
		/** The game waits for the conversation's move: its revision and the conversation; null otherwise (or stalled). */
		awaitingOpponentInTransaction(db: Database) {
			const game = current(db);
			const opponent = game.state.opponent;
			if (!awaitsConversation(game.state) || !opponent || opponent.stalled)
				return null;
			return {
				revision: game.revision,
				conversationId: opponent.conversationId,
			};
		},
		/**
		 * What the conversation chooses its move from at `revision` (`opponentTask`) and its legal moves in UCI; null
		 * when the game moved on or no longer waits for it.
		 */
		opponentTurnInTransaction(db: Database, revision: number) {
			const game = current(db);
			if (game.revision !== revision || !awaitsConversation(game.state))
				return null;
			const choices = opponentChoices(game.state);
			return {
				task: opponentTask(boardData(game.state, game.revision), choices),
				moves: choices.map((c) => c.uci),
			};
		},
		/**
		 * The conversation's chosen move, on the revision it chose at. Throws `revision_conflict` when the game moved on
		 * meanwhile (the choice is dropped), `chess_not_opponent_turn`, `chess_illegal_move` or `chess_game_over`.
		 * Returns the notice that tells the conversation the move it made.
		 */
		opponentMoveInTransaction(
			db: Database,
			input: { revision: number; move: string; remark: string },
		) {
			const requestId = `opponent:${input.revision}`;
			const replay = receiptOf(db, requestId);
			if (replay) return { receipt: replay, replay: true, notice: null };
			const saved = write(db, requestId, String(input.revision), "moved", (s) =>
				opponentMove(s, input.move),
			);
			return { ...saved, notice: opponentNotice(data(db), input.remark) };
		},
		/**
		 * The conversation's attempt at `revision` chose no move (`code` says why): the game stays on its turn and the
		 * screen offers to ask again. Nothing changes when the game moved on.
		 */
		opponentStalledInTransaction(db: Database, revision: number, code: string) {
			const game = current(db);
			const opponent = game.state.opponent;
			if (
				game.revision !== revision ||
				!opponent ||
				!awaitsConversation(game.state)
			)
				return false;
			// Any failure code is kept in the form the saved game accepts.
			const stalled = /^[a-z_]{1,80}$/.test(code)
				? code
				: "chess_opponent_failed";
			saveGame(
				db,
				{ ...game.state, opponent: { ...opponent, stalled } },
				game.revision,
				clock(),
			);
			return true;
		},
		/** The screen asks the conversation again for the move it could not choose. */
		retryOpponentInTransaction(db: Database, requestId: string, raw: unknown) {
			const replay = receiptOf(db, requestId);
			if (replay) return { receipt: replay, replay: true };
			const input = retryInputSchema.safeParse(raw);
			if (!input.success) throw new Error("invalid_chess_input");
			return write(
				db,
				requestId,
				input.data.expectedRevision,
				"retried",
				(s) => {
					if (!s.opponent?.stalled || !awaitsConversation(s))
						throw new Error("chess_not_opponent_turn");
					return {
						...s,
						opponent: { conversationId: s.opponent.conversationId },
					};
				},
			);
		},
		moveInTransaction: move,
		readInTransaction: receiptOf,
	};
}
