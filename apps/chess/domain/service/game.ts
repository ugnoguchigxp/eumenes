import type {
	ChessBoardData,
	ChessNotice,
	Color,
	ConversationOpponent,
	GameState,
	Outcome,
	Piece,
	Side,
} from "../contracts";
import {
	attacked,
	colorOf,
	fenOf,
	findMove,
	inCheck,
	initialPosition,
	insufficientMaterial,
	legalMoves,
	makeMove,
	other,
	positionKey,
	sanOf,
	uciOf,
	type Move,
	type Position,
} from "./rules";

/** Picks the AI's move in a position (given the repetition keys reached so far); null only when it has none. */
export type MoveChooser = (
	position: Position,
	history: readonly string[],
) => Move | null;

const positionOf = (state: GameState): Position => ({
	board: state.board,
	turn: state.turn,
	castling: state.castling,
	enPassant: state.enPassant,
	halfmove: state.halfmove,
});

/** How the game stands after a move: mate or stalemate, the fifty-move rule, threefold repetition, too little left. */
function outcomeOf(position: Position, positions: readonly string[]) {
	if (!legalMoves(position).length)
		return inCheck(position)
			? ({ kind: "checkmate", winner: other(position.turn) } as const)
			: ({ kind: "stalemate" } as const);
	if (insufficientMaterial(position.board))
		return { kind: "insufficient" } as const;
	if (position.halfmove >= 100) return { kind: "fifty" } as const;
	const key = positions.at(-1);
	if (positions.filter((k) => k === key).length >= 3)
		return { kind: "repetition" } as const;
	return null;
}

/** Make the legal `move` on the saved game, recording it and how the game stands after it. */
function apply(state: GameState, move: Move): GameState {
	const position = positionOf(state);
	const san = sanOf(position, move);
	const next = makeMove(position, move).position;
	const positions = [...state.positions, positionKey(next)];
	return {
		...state,
		...next,
		events: [...state.events, { by: state.turn, uci: uciOf(move), san }],
		positions,
		outcome: outcomeOf(next, positions),
	};
}

/**
 * Play on until the user is to move or the game ends. Against the conversation the game also stops on its turn, for
 * the move it chooses (`opponentMove`).
 */
function advance(state: GameState, choose: MoveChooser): GameState {
	let current = state;
	while (
		!current.outcome &&
		current.turn !== current.userColor &&
		!current.opponent
	) {
		const move = choose(positionOf(current), current.positions);
		if (!move) throw new Error("chess_ai_no_move");
		current = apply(current, move);
	}
	return current;
}

/**
 * A fresh game; when the user takes black, the search AI (white) has already made its first move, or the
 * conversation (white) is to move.
 */
export function newGame(
	userColor: Color,
	choose: MoveChooser,
	opponent?: ConversationOpponent,
): GameState {
	const position = initialPosition();
	return advance(
		{
			userColor,
			...position,
			events: [],
			positions: [positionKey(position)],
			outcome: null,
			...(opponent ? { opponent } : {}),
		},
		choose,
	);
}

/** True while the game waits for the conversation's move. */
export const awaitsConversation = (state: GameState) =>
	!!state.opponent && !state.outcome && state.turn !== state.userColor;

/** The legal move written `uci` for the side to move. Throws `chess_illegal_move`. */
function legal(state: GameState, uci: string): Move {
	const move = findMove(positionOf(state), uci);
	if (!move) throw new Error("chess_illegal_move");
	return move;
}

/**
 * The user's move `uci`, then the AI answers until the user is to move again or the game ends. Throws
 * `chess_game_over`, `chess_not_user_turn` or `chess_illegal_move`.
 */
export function userMove(
	state: GameState,
	uci: string,
	choose: MoveChooser,
): GameState {
	if (state.outcome) throw new Error("chess_game_over");
	if (state.turn !== state.userColor) throw new Error("chess_not_user_turn");
	return advance(apply(state, legal(state, uci)), choose);
}

/**
 * The conversation's move `uci`. Throws `chess_game_over`, `chess_not_opponent_turn` or `chess_illegal_move`.
 */
export function opponentMove(state: GameState, uci: string): GameState {
	if (state.outcome) throw new Error("chess_game_over");
	if (!state.opponent || state.turn === state.userColor)
		throw new Error("chess_not_opponent_turn");
	return apply(
		{ ...state, opponent: { conversationId: state.opponent.conversationId } },
		legal(state, uci),
	);
}

/**
 * The move a text names for the side to move: UCI (`e2e4`, also with the piece letter, `Ng1f3`) or standard
 * algebraic notation (`e4`, `Nf3`, `O-O`, `exd8=Q`). Check marks, annotations, the capture mark and `=` are ignored,
 * and a lower-case piece or promotion letter is read as upper case (`nf3`, `e8q`); a lower-case `b` stays a pawn's
 * file. Null when it names no legal move.
 */
export function resolveMove(state: GameState, text: string): string | null {
	const written = text
		.trim()
		.replace(/[+#!?=x]/g, "")
		.replace(/0/g, "O");
	const position = positionOf(state);
	const moves = legalMoves(position);
	const qualified = /^([KQRBN])?([a-h][1-8][a-h][1-8])([qrbnQRBN])?$/u.exec(
		written,
	);
	if (qualified) {
		const uci = `${qualified[2]}${qualified[3]?.toLowerCase() ?? ""}`;
		const move = moves.find((m) => uciOf(m) === uci);
		const kind = position.board[move?.from ?? -1]?.toUpperCase();
		if (move && (!qualified[1] || qualified[1] === kind)) return uci;
	}
	const wanted = written
		.replace(/^[kqrn]/u, (piece) => piece.toUpperCase())
		.replace(
			/([1-8])([qrbn])$/u,
			(_all, rank: string, piece: string) => rank + piece.toUpperCase(),
		);
	const plain = (san: string) => san.replace(/[+#=x]/g, "");
	const found = moves.find((m) => plain(sanOf(position, m, moves)) === wanted);
	return found ? uciOf(found) : null;
}

/** One legal move of the conversation, with the facts it chooses by. */
export type OpponentChoice = {
	uci: string;
	san: string;
	/** The piece it takes. */
	takes: Piece | null;
	check: boolean;
	mate: boolean;
	/** The moved piece stands where the user attacks it after the move, and whether the conversation defends it. */
	attacked: boolean;
	defended: boolean;
};

/** The conversation's legal moves now (empty unless it is to move), in board order. */
export function opponentChoices(state: GameState): OpponentChoice[] {
	if (!awaitsConversation(state)) return [];
	const position = positionOf(state);
	const moves = legalMoves(position);
	return moves.map((move) => {
		const made = makeMove(position, move);
		const next = made.position;
		const mover = position.turn;
		const check = inCheck(next);
		// Defended: another piece of the mover would recapture there, seen with the moved piece taken off.
		const without = [...next.board];
		without[move.to] = null;
		return {
			uci: uciOf(move),
			san: sanOf(position, move, moves),
			takes: made.captured,
			check,
			mate: check && !legalMoves(next).length,
			attacked: attacked(next.board, move.to, other(mover)),
			defended: attacked(without, move.to, mover),
		};
	});
}

/** The user's legal moves now (empty unless it is the user's turn). */
function userMoves(state: GameState) {
	if (state.outcome || state.turn !== state.userColor) return [];
	const position = positionOf(state);
	const moves = legalMoves(position);
	return moves.map((m) => ({ uci: uciOf(m), san: sanOf(position, m, moves) }));
}

/**
 * The pieces taken so far, by the colour that lost them, replayed from the game's moves: a promoted piece taken
 * counts as the piece it had become, and a promotion hides no earlier capture.
 */
function capturedPieces(state: GameState) {
	const taken: Record<Color, Piece[]> = { white: [], black: [] };
	let position = initialPosition();
	for (const event of state.events) {
		const move = findMove(position, event.uci);
		if (!move) break;
		const made = makeMove(position, move);
		if (made.captured) taken[colorOf(made.captured)].push(made.captured);
		position = made.position;
	}
	return taken;
}

const winnerOf = (outcome: Outcome, userColor: Color): Side | "draw" =>
	outcome.kind === "checkmate"
		? outcome.winner === userColor
			? "user"
			: "ai"
		: "draw";

/** The screen's view of a game: everything from the user's side. */
export function boardData(state: GameState, revision: number): ChessBoardData {
	const side = (color: Color): Side =>
		color === state.userColor ? "user" : "ai";
	const lastUser = state.events.findLastIndex((e) => e.by === state.userColor);
	const recent: ChessNotice[] = state.events
		.slice(Math.max(0, lastUser))
		.map((e) => ({ by: side(e.by), san: e.san }));
	const last = state.events.at(-1);
	const taken = capturedPieces(state);
	const aiColor = other(state.userColor);
	return {
		kind: "chess-board",
		revision,
		userColor: state.userColor,
		board: [...state.board],
		status: state.outcome ? "over" : "playing",
		turn: state.outcome ? null : side(state.turn),
		check: inCheck(positionOf(state)),
		legalMoves: userMoves(state),
		lastMove: last
			? {
					by: side(last.by),
					from: last.uci.slice(0, 2),
					to: last.uci.slice(2, 4),
					san: last.san,
				}
			: null,
		recent,
		moves: state.events.map((e) => e.san),
		fen: fenOf(positionOf(state), Math.floor(state.events.length / 2) + 1),
		// The user has taken what the AI's colour is missing, and the other way round.
		captured: { user: taken[aiColor], ai: taken[state.userColor] },
		result: state.outcome
			? {
					winner: winnerOf(state.outcome, state.userColor),
					reason: state.outcome.kind,
				}
			: null,
		moveCount: state.events.length,
		opponent: state.opponent ? "conversation" : "search",
		opponentState: awaitsConversation(state)
			? state.opponent!.stalled
				? "stalled"
				: "thinking"
			: null,
	};
}
