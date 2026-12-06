import { z } from "zod";

const count = (max: number) =>
	z
		.string()
		.regex(/^\d{1,9}$/)
		.transform(Number)
		.pipe(z.number().int().min(0).max(max));
const side = z.enum(["user", "agent"]);
const game = count(999);
const wins = { winsUser: count(9), winsAgent: count(9) };

/**
 * A moment of the real-time match the screen reports (`schema:drop-duel-phase@1`): its start, a long chain or a
 * large attack or cancel, a side in danger, its end. Screen actions carry strings; numbers are digits.
 */
export const phaseInputSchema = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("start"),
		game,
		level: z.enum(["easy", "normal", "hard"]),
		...wins,
	}),
	z.strictObject({
		kind: z.literal("chain"),
		game,
		side,
		chain: count(19),
		sent: count(999),
		cancelled: count(999),
	}),
	z.strictObject({
		kind: z.literal("pinch"),
		game,
		side,
		height: count(13),
		incoming: count(999),
	}),
	z.strictObject({
		kind: z.literal("end"),
		game,
		winner: z.enum(["user", "agent", "draw"]),
		...wins,
		matchOver: z.boolean(),
		scoreUser: count(999_999_999),
		scoreAgent: count(999_999_999),
		maxChainUser: count(19),
		maxChainAgent: count(19),
		seconds: count(99_999),
	}),
]);
export type DuelPhase = z.infer<typeof phaseInputSchema>;

/** The record of one reported phase; the same request id replays it. */
export type DropDuelReceipt = { id: string; phase: DuelPhase; at: string };

/** What the screen reads: nothing is kept between games but the phases told. */
export type DropDuelScreenData = { kind: "drop-duel"; revision: number };
