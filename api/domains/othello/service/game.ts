import type {
	Disc,
	GameEvent,
	GameState,
	OthelloBoardData,
	OthelloNotice,
	Side,
} from "../contracts";
import {
	cellIndex,
	cellName,
	count,
	initialBoard,
	legalMoves,
	opponent,
	play,
} from "./rules";

/** Picks the AI's cell index for a colour; null only when that colour has no legal move. */
export type MoveChooser = (
	board: GameState["board"],
	disc: Disc,
) => number | null;

/**
 * Play on until the user is to move with a legal move, or the game ends. A side with no legal
 * move passes; when neither side can move the game is over (`turn` becomes null).
 */
function advance(state: GameState, choose: MoveChooser): GameState {
	let { board, turn } = state;
	const events = [...state.events];
	while (turn) {
		if (!legalMoves(board, turn).length) {
			if (!legalMoves(board, opponent(turn)).length) {
				turn = null;
				break;
			}
			events.push({ by: turn, kind: "pass" });
			turn = opponent(turn);
			continue;
		}
		if (turn === state.userColor) break;
		const index = choose(board, turn);
		if (index === null) throw new Error("othello_ai_no_move");
		const placed = play(board, index, turn);
		events.push({
			by: turn,
			kind: "move",
			cell: cellName(index),
			flipped: placed.flipped.map(cellName),
		});
		board = placed.board;
		turn = opponent(turn);
	}
	return { ...state, board, turn, events };
}

/** A fresh game; when the user takes white, the AI (black) has already made its first move. */
export function newGame(userColor: Disc, choose: MoveChooser): GameState {
	return advance(
		{ userColor, board: initialBoard(), turn: "black", events: [] },
		choose,
	);
}

/**
 * The user places a disc at `cell`, then the AI answers (with any passes) until the user is to
 * move again or the game ends. Throws `othello_game_over`, `othello_not_user_turn` or
 * `othello_illegal_move`.
 */
export function userMove(
	state: GameState,
	cell: string,
	choose: MoveChooser,
): GameState {
	if (!state.turn) throw new Error("othello_game_over");
	if (state.turn !== state.userColor) throw new Error("othello_not_user_turn");
	const placed = play(state.board, cellIndex(cell), state.turn);
	const event: GameEvent = {
		by: state.turn,
		kind: "move",
		cell,
		flipped: placed.flipped.map(cellName),
	};
	return advance(
		{
			...state,
			board: placed.board,
			turn: opponent(state.turn),
			events: [...state.events, event],
		},
		choose,
	);
}

/** The screen's view of a game: everything from the user's side. */
export function boardData(
	state: GameState,
	revision: number,
): OthelloBoardData {
	const side = (disc: Disc): Side => (disc === state.userColor ? "user" : "ai");
	const discs = count(state.board);
	const user = state.userColor === "black" ? discs.black : discs.white;
	const ai = state.userColor === "black" ? discs.white : discs.black;
	const lastUser = state.events.findLastIndex(
		(e) => e.kind === "move" && e.by === state.userColor,
	);
	const recent: OthelloNotice[] = state.events
		.slice(Math.max(0, lastUser))
		.map((e) =>
			e.kind === "move"
				? {
						by: side(e.by),
						kind: "move",
						cell: e.cell,
						flipped: e.flipped.length,
					}
				: { by: side(e.by), kind: "pass" },
		);
	const last = state.events.findLast((e) => e.kind === "move");
	return {
		kind: "othello-board",
		revision,
		userColor: state.userColor,
		board: [...state.board],
		status: state.turn ? "playing" : "over",
		legalMoves:
			state.turn === state.userColor
				? legalMoves(state.board, state.turn).map(cellName)
				: [],
		lastMove:
			last?.kind === "move" ? { by: side(last.by), cell: last.cell } : null,
		flipped: last?.kind === "move" ? [...last.flipped] : [],
		counts: { user, ai },
		recent,
		result: state.turn
			? null
			: {
					winner: user > ai ? "user" : ai > user ? "ai" : "draw",
					user,
					ai,
				},
		moveCount: state.events.filter((e) => e.kind === "move").length,
	};
}
