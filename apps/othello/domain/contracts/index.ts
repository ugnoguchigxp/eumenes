import { z } from "zod";

/** A disc colour. Black always moves first. */
export type Disc = "black" | "white";
export type Cell = Disc | null;
/** Who acted, from the user's side of the board. */
export type Side = "user" | "ai";

/** One turn of the game: a placed disc with the discs it turned, or a forced pass. */
export type GameEvent =
	| { by: Disc; kind: "move"; cell: string; flipped: string[] }
	| { by: Disc; kind: "pass" };

/**
 * The conversation playing the other side: the game stops on its turn until it chose a move. `stalled` names why its
 * last attempt chose none (the screen offers to ask again).
 */
export type ConversationOpponent = { conversationId: string; stalled?: string };

/** The saved game. `turn` is null once neither side can move. Without `opponent` the search AI plays the other side. */
export type GameState = {
	userColor: Disc;
	board: Cell[];
	turn: Disc | null;
	events: GameEvent[];
	opponent?: ConversationOpponent;
};

/** Who plays the other side: the search AI (`search`) or the conversation (`conversation`). */
export type Opponent = "search" | "conversation";

export type OthelloNotice =
	| { by: Side; kind: "move"; cell: string; flipped: number }
	| { by: Side; kind: "pass" };

/** What the screen reads: the board from the user's side, with the user's legal cells. */
export type OthelloBoardData = {
	kind: "othello-board";
	revision: number;
	userColor: Disc;
	board: Cell[];
	status: "playing" | "over";
	legalMoves: string[];
	lastMove: { by: Side; cell: string } | null;
	flipped: string[];
	counts: { user: number; ai: number };
	/** What happened since the user's last action, oldest first. */
	recent: OthelloNotice[];
	result: { winner: Side | "draw"; user: number; ai: number } | null;
	moveCount: number;
	opponent: Opponent;
	/** The conversation's turn: it is choosing (`thinking`), or its last attempt chose no move (`stalled`). */
	opponentState: "thinking" | "stalled" | null;
};

export type OthelloReceipt = {
	id: string;
	action: "started" | "moved" | "retried";
	revision: number;
};

export type OthelloFinishedGame = NonNullable<OthelloBoardData["result"]> & {
	revision: number;
};

const revision = z.string().regex(/^\d{1,9}$/);
/** Cells are named by column a–h (left to right) and row 1–8 (top to bottom). */
export const cellSchema = z.string().regex(/^[a-h][1-8]$/);
export const moveInputSchema = z.strictObject({
	expectedRevision: revision,
	cell: cellSchema,
});
export const startInputSchema = z.strictObject({
	expectedRevision: revision,
	userColor: z.enum(["black", "white"]),
	opponent: z.enum(["search", "conversation"]).optional(),
});
/** Ask the conversation again for the move it could not choose. */
export const retryInputSchema = z.strictObject({ expectedRevision: revision });

const disc = z.enum(["black", "white"]);
export const gameStateSchema: z.ZodType<GameState> = z.strictObject({
	userColor: disc,
	board: z.array(disc.nullable()).length(64),
	turn: disc.nullable(),
	events: z.array(
		z.discriminatedUnion("kind", [
			z.strictObject({
				by: disc,
				kind: z.literal("move"),
				cell: cellSchema,
				flipped: z.array(cellSchema),
			}),
			z.strictObject({ by: disc, kind: z.literal("pass") }),
		]),
	),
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
