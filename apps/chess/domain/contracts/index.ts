import { z } from "zod";

/** A side of the board. White always moves first. */
export type Color = "white" | "black";
/** A piece in FEN letters: upper case white, lower case black (K king, Q queen, R rook, B bishop, N knight, P pawn). */
export type Piece =
	"K" | "Q" | "R" | "B" | "N" | "P" | "k" | "q" | "r" | "b" | "n" | "p";
export type Square = Piece | null;
/** Who acted, from the user's side of the board. */
export type Side = "user" | "ai";
/** Who plays the other side: the search AI (`search`) or the conversation (`conversation`). */
export type Opponent = "search" | "conversation";

/** How a game ended. `checkmate` names the winner; every other end is a draw. */
export type Outcome =
	| { kind: "checkmate"; winner: Color }
	| { kind: "stalemate" | "insufficient" | "fifty" | "repetition" };

/** One move of the game, in UCI (`e2e4`, `e7e8q`) and in standard algebraic notation (`e4`, `exd8=Q+`). */
export type GameEvent = { by: Color; uci: string; san: string };

/**
 * The conversation playing the other side: the game stops on its turn until it chose a move. `stalled` names why its
 * last attempt chose none (the screen offers to ask again).
 */
export type ConversationOpponent = { conversationId: string; stalled?: string };

/**
 * The saved game. The board is 64 squares, index 0 = a8 (top left from white's side) to 63 = h1. `castling` holds the
 * castling rights still kept (`KQkq` subset), `enPassant` the square a pawn just skipped, `halfmove` the moves since
 * the last capture or pawn move, `positions` the repetition key of every position reached. `outcome` is set once the
 * game is over. Without `opponent` the search AI plays the other side.
 */
export type GameState = {
	userColor: Color;
	board: Square[];
	turn: Color;
	castling: string;
	enPassant: string | null;
	halfmove: number;
	events: GameEvent[];
	positions: string[];
	outcome: Outcome | null;
	opponent?: ConversationOpponent;
};

export type ChessNotice = { by: Side; san: string };

/** What the screen reads: the board with the user's legal moves, everything named from the user's side. */
export type ChessBoardData = {
	kind: "chess-board";
	revision: number;
	userColor: Color;
	board: Square[];
	status: "playing" | "over";
	/** The side to move (null once the game is over). */
	turn: Side | null;
	/** The side to move is in check. */
	check: boolean;
	/** The user's legal moves in UCI and in standard algebraic notation (empty unless it is the user's turn). */
	legalMoves: Array<{ uci: string; san: string }>;
	lastMove: { by: Side; from: string; to: string; san: string } | null;
	/** What happened since the user's last move, oldest first. */
	recent: ChessNotice[];
	/** Every move of the game in standard algebraic notation, white's first. */
	moves: string[];
	/** The position in Forsyth–Edwards Notation. */
	fen: string;
	/** The pieces each side has taken. */
	captured: { user: Piece[]; ai: Piece[] };
	result: {
		winner: Side | "draw";
		reason: Outcome["kind"];
	} | null;
	/** Moves made by both sides (plies). */
	moveCount: number;
	opponent: Opponent;
	/** The conversation's turn: it is choosing (`thinking`), or its last attempt chose no move (`stalled`). */
	opponentState: "thinking" | "stalled" | null;
};

export type ChessReceipt = {
	id: string;
	action: "started" | "moved" | "retried";
	revision: number;
};

export type ChessFinishedGame = {
	revision: number;
	winner: Side | "draw";
	reason: Outcome["kind"];
};

const revision = z.string().regex(/^\d{1,9}$/);
/** Squares are named by file a–h and rank 1–8, as in standard chess notation. */
export const squareSchema = z.string().regex(/^[a-h][1-8]$/);
/** A move in UCI: from square, to square, and the promotion piece when a pawn reaches the last rank. */
export const uciSchema = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
export const moveInputSchema = z.strictObject({
	expectedRevision: revision,
	move: uciSchema,
});
export const startInputSchema = z.strictObject({
	expectedRevision: revision,
	userColor: z.enum(["white", "black"]),
	opponent: z.enum(["search", "conversation"]).optional(),
});
/** Ask the conversation again for the move it could not choose. */
export const retryInputSchema = z.strictObject({ expectedRevision: revision });

const color = z.enum(["white", "black"]);
const piece = z.enum([
	"K",
	"Q",
	"R",
	"B",
	"N",
	"P",
	"k",
	"q",
	"r",
	"b",
	"n",
	"p",
]);
export const gameStateSchema: z.ZodType<GameState> = z.strictObject({
	userColor: color,
	board: z.array(piece.nullable()).length(64),
	turn: color,
	castling: z.string().regex(/^K?Q?k?q?$/),
	enPassant: squareSchema.nullable(),
	halfmove: z.number().int().nonnegative(),
	events: z.array(
		z.strictObject({
			by: color,
			uci: uciSchema,
			san: z.string().min(2).max(10),
		}),
	),
	positions: z.array(z.string().min(1).max(100)),
	outcome: z
		.discriminatedUnion("kind", [
			z.strictObject({ kind: z.literal("checkmate"), winner: color }),
			z.strictObject({
				kind: z.enum(["stalemate", "insufficient", "fifty", "repetition"]),
			}),
		])
		.nullable(),
	opponent: z
		.strictObject({
			conversationId: z.string().min(1).max(120),
			stalled: z
				.string()
				.regex(/^[a-z_]{1,80}$/)
				.optional(),
		})
		.optional(),
});
