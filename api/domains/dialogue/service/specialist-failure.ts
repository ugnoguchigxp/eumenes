import type { Receipt } from "../../inference";
import { getLogger } from "../../../infrastructure/logger";
import { callFailed } from "./call-failures";
import { StaleTurn } from "./specialist-invoke";
import type { TurnInput, TurnOutput } from "./specialist-turn";

const log = getLogger("dialogue");

/** What a turn has done so far, readable when it throws. */
export type TurnProgress = { applied: boolean; receipts: Receipt[] };

/**
 * The host's words when a turn ends without a reply and changed nothing (spec specialist-silent-failure-notice
 * 2026-12-10 §4.3): a time-out is told the same way, as a failure.
 */
export const FAILED_REPLY =
	"うまく進められませんでした。作業は変えていません。もう一度言ってもらえますか。";

/** The turn's own failures that become the host's notice; the provider's and the connection's are `callFailed`. */
const TURN_FAILURES = new Set([
	"specialist_invalid_contract",
	"specialist_turn_limit",
	"specialist_turn_timeout",
]);

/**
 * A failed turn as the host's reply, or null when it stays a failure: a stale turn (its result is not adopted after
 * a cancel), a turn that answers the host's observation rather than the user, or a failure outside §4.2's codes. An
 * operation that already succeeded makes the reply "{work} updated" instead; the code stays on the run either way.
 */
export function failureNotice(
	error: unknown,
	input: Pick<TurnInput, "runId" | "observation" | "observedExcerpt" | "set">,
	progress: TurnProgress,
	updated: () => TurnOutput,
): TurnOutput | null {
	if (
		!(error instanceof Error) ||
		error instanceof StaleTurn ||
		input.observation ||
		input.observedExcerpt !== undefined
	)
		return null;
	const code = error.message;
	if (!TURN_FAILURES.has(code) && !callFailed(code)) return null;
	// A control the host no longer honours (revoked, its session ended) is a cancel, not a failure to tell.
	if (/^larm_control_4\d\d$/.test(code)) return null;
	log.warn("dialogue.specialist_turn_failed", {
		runId: input.runId,
		reason: code,
		toolchainId: input.set.toolchainId,
		status: progress.applied ? "updated" : "notice",
	});
	const output: TurnOutput = progress.applied
		? updated()
		: {
				receipts: progress.receipts,
				action: { kind: "reply", text: FAILED_REPLY },
			};
	return { ...output, failure: code };
}
