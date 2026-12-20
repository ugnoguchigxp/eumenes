import type { Database } from "bun:sqlite";
import {
	type DropDuelReceipt,
	type DropDuelScreenData,
	phaseInputSchema,
} from "../contracts";
import {
	latestReceipts,
	lastResult,
	saveLastResult,
	receiptOf,
	saveReceipt,
} from "../repository";
import { phaseNotice, screenFacts } from "./conversation";

/** Phases older than this are not the game on screen any more. */
const CURRENT_MS = 15 * 60_000;

/** The phases of the game now on screen, newest first: those since its start, while the newest is recent. */
export function currentGame(
	newestFirst: readonly DropDuelReceipt[],
	now: string,
): DropDuelReceipt[] {
	const newest = newestFirst[0];
	if (!newest || Date.parse(now) - Date.parse(newest.at) > CURRENT_MS)
		return [];
	const start = newestFirst.findIndex((r) => r.phase.kind === "start");
	return start < 0 ? [...newestFirst] : newestFirst.slice(0, start + 1);
}

/**
 * The real-time duel's record of reported phases. The game itself runs on the screen (both sides in real time,
 * the agent's side played by the decision model); the backend keeps the phases the screen reported, replays a
 * repeated request id, and words them for the conversation.
 */
export function createDropDuel(options: { clock?: () => string } = {}) {
	const clock = options.clock ?? (() => new Date().toISOString());
	return {
		/** Record a phase the screen reported. Throws `invalid_drop_duel_input` for a malformed one. */
		recordPhaseInTransaction(
			db: Database,
			requestId: string,
			input: unknown,
		): { receipt: DropDuelReceipt; replay: boolean } {
			const earlier = receiptOf(db, requestId);
			if (earlier) return { receipt: earlier, replay: true };
			const parsed = phaseInputSchema.safeParse(input);
			if (!parsed.success) throw new Error("invalid_drop_duel_input");
			const receipt: DropDuelReceipt = {
				id: requestId,
				phase: parsed.data,
				at: clock(),
			};
			const phase = receipt.phase;
			db.transaction(() => {
				saveReceipt(db, receipt);
				if (phase.kind === "end" && phase.matchOver)
					saveLastResult(
						db,
						`ぷにぷにドロップの直近のマッチは利用者${phase.winsUser}勝、相手${phase.winsAgent}勝です。最終試合の得点は利用者${phase.scoreUser}点、相手${phase.scoreAgent}点です。`,
					);
			})();
			return { receipt, replay: false };
		},
		latestResultInTransaction: lastResult,
		readInTransaction: (db: Database, id: string) => receiptOf(db, id),
		screenInTransaction: (): DropDuelScreenData => ({
			kind: "drop-duel",
			revision: 1,
		}),
		noticeOf: (receipt: DropDuelReceipt) => phaseNotice(receipt.phase),
		screenFactsInTransaction: (db: Database, ready: boolean) =>
			screenFacts(currentGame(latestReceipts(db, 20), clock()), ready),
	};
}
