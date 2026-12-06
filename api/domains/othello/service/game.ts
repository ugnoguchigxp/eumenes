import type {
	ConversationOpponent,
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
 * move passes; when neither side can move the game is over (`turn` becomes null). Against the
 * conversation the game also stops on its turn, for the move it chooses (`opponentMove`).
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
		if (turn === state.userColor || state.opponent) break;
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

/**
 * A fresh game; when the user takes white, the search AI (black) has already made its first move,
 * or the conversation (black) is to move.
 */
export function newGame(
	userColor: Disc,
	choose: MoveChooser,
	opponent?: ConversationOpponent,
): GameState {
	return advance(
		{
			userColor,
			board: initialBoard(),
			turn: "black",
			events: [],
			...(opponent ? { opponent } : {}),
		},
		choose,
	);
}

/** True while the game waits for the conversation's move. */
export const awaitsConversation = (state: GameState) =>
	!!state.opponent && !!state.turn && state.turn !== state.userColor;

/**
 * The conversation places its disc at `cell`, then the game passes on until the user is to move with a legal move,
 * the conversation is to move again (the user had to pass), or the game ends. Throws `othello_game_over`,
 * `othello_not_opponent_turn` or `othello_illegal_move`.
 */
export function opponentMove(state: GameState, cell: string): GameState {
	if (!state.turn) throw new Error("othello_game_over");
	if (!state.opponent || state.turn === state.userColor)
		throw new Error("othello_not_opponent_turn");
	const placed = play(state.board, cellIndex(cell), state.turn);
	return advance(
		{
			...state,
			opponent: { conversationId: state.opponent.conversationId },
			board: placed.board,
			turn: opponent(state.turn),
			events: [
				...state.events,
				{
					by: state.turn,
					kind: "move",
					cell,
					flipped: placed.flipped.map(cellName),
				},
			],
		},
		() => {
			throw new Error("othello_not_opponent_turn");
		},
	);
}

const CORNER_CELLS = new Set(["a1", "h1", "a8", "h8"]);
const CORNER_ADJACENT = [
	{ corner: cellIndex("a1"), cells: new Set(["b1", "a2", "b2"]) },
	{ corner: cellIndex("h1"), cells: new Set(["g1", "h2", "g2"]) },
	{ corner: cellIndex("a8"), cells: new Set(["a7", "b8", "b7"]) },
	{ corner: cellIndex("h8"), cells: new Set(["h7", "g8", "g7"]) },
] as const;

/** One legal move of the conversation, with the facts it chooses by. */
export type OpponentChoice = {
	cell: string;
	flipped: number;
	corner: boolean;
	/** Adjacent to a corner that is currently empty (X-square or C-square). */
	adjacentToEmptyCorner: boolean;
	/** How many cells the user could place on after it. */
	userMoves: number;
	/** Whether the user will have at least one corner among their legal moves after it. */
	userCanTakeCorner: boolean;
};

/** The conversation's legal moves now (empty unless it is to move), in board order. */
export function opponentChoices(state: GameState): OpponentChoice[] {
	if (!awaitsConversation(state)) return [];
	const disc = state.turn!;
	return legalMoves(state.board, disc).map((index) => {
		const placed = play(state.board, index, disc);
		const cell = cellName(index);
		const userLegal = legalMoves(placed.board, state.userColor);
		return {
			cell,
			flipped: placed.flipped.length,
			corner: CORNER_CELLS.has(cell),
			adjacentToEmptyCorner: CORNER_ADJACENT.some(
				({ corner, cells }) => state.board[corner] === null && cells.has(cell),
			),
			userMoves: userLegal.length,
			userCanTakeCorner: userLegal.some((i) => CORNER_CELLS.has(cellName(i))),
		};
	});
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
		opponent: state.opponent ? "conversation" : "search",
		opponentState: awaitsConversation(state)
			? state.opponent!.stalled
				? "stalled"
				: "thinking"
			: null,
	};
}
