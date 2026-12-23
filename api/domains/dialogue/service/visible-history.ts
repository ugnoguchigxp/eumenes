import type { Database } from "bun:sqlite";
import type { Utterance } from "../../conversation";
import type { ScreenObservation } from "../contracts";
import type { DialogueDeps } from "./context";
import type { ConversationHarness } from "./harness";
import { inheritedHistorySources } from "./history-sources";
import { systemCopyCheck } from "./conversation-output";
import { excludedOnlyIn } from "./memory-refs";
import {
	collapseClosedScreenUtterances,
	type CollapsedUtterance,
} from "./run-screen";

/** The recent utterances in the configured window, excluding pending user input. */
export function recentUtterances(
	after: readonly CollapsedUtterance[],
	pending: ReadonlySet<string>,
	users?: number,
): CollapsedUtterance[] {
	const shown = after.filter(
		(u) => !(u.speaker === "user" && u.messageId && pending.has(u.messageId)),
	);
	// A bounded window starts after the user utterance preceding the ones it retains.
	let from = 0;
	if (users !== undefined) {
		const asked = shown.flatMap((u, i) => (u.speaker === "user" ? [i] : []));
		if (asked.length > users) from = asked[asked.length - users - 1]! + 1;
	}
	return shown.slice(from);
}

/** Apply the same forgetting, provenance and screen boundaries before intake and reply. */
export function visibleHistory(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	input: {
		harness: ConversationHarness;
		system: string;
		pending: ReadonlySet<string>;
		requireProvenance?: boolean;
		activeScreen?: Pick<
			ScreenObservation,
			"artifactRevisionId" | "sessionId"
		> | null;
	},
	utterances: readonly Utterance[],
) {
	const { history } = input.harness;
	// An utterance of the agent that copies the system part is not drawn: it was copied again turn after turn
	// (section 5.5 #1). The generation's gate keeps new ones out; this keeps out those kept before it, and the
	// agency's, which no generation gate checks.
	const copies = history.copyFilter ? systemCopyCheck(input.system) : null;
	const requireProvenance =
		input.requireProvenance ??
		deps.memory?.referenceInputs.afterForgettingInTransaction(tx) ??
		false;
	// What an immediate forget holds back from the memory leaves the recent conversation before its closure delete.
	const withheld = excludedOnlyIn(
		deps,
		tx,
		utterances.flatMap((u) => (u.messageId ? [u.messageId] : [])),
	);
	const after = utterances.flatMap((u) => {
		if (
			(u.messageId && withheld.has(u.messageId)) ||
			(copies && u.speaker === "agent" && copies(u.text))
		)
			return [];
		if (!u.messageId && u.screenScope?.outcomes?.length) return [u];
		const hasToolData =
			!!history.withCalls && u.toolCalls.length > 0 && !!deps.memory;
		const sources = inheritedHistorySources(
			deps,
			tx,
			conversationId,
			u,
			requireProvenance || hasToolData,
		);
		if (sources !== null) return [u];
		return hasToolData &&
			!requireProvenance &&
			inheritedHistorySources(deps, tx, conversationId, u, false) !== null
			? [{ ...u, toolCalls: [] }]
			: [];
	});
	const collapsed = collapseClosedScreenUtterances(
		after,
		input.activeScreen === undefined
			? deps.screens?.current(conversationId)
			: (input.activeScreen ?? undefined),
	);
	return recentUtterances(collapsed, input.pending, history.users);
}

export function lastVisibleAgent(recent: readonly CollapsedUtterance[]) {
	const latest = recent.findLast((u) => u.speaker === "agent");
	return latest?.collapsedMessageIds ? null : (latest ?? null);
}

export const WORK_HISTORY_LENGTH = 8;
export function workHistoryOf(recent: readonly CollapsedUtterance[]) {
	const rows = recent.slice(-WORK_HISTORY_LENGTH);
	const closed = rows.findLastIndex(
		(entry) => entry.collapsedMessageIds !== undefined,
	);
	return {
		// A folded row retains source IDs for forgetting, never for reloading a move.
		workHistory: rows.flatMap((entry, index) =>
			!entry.collapsedMessageIds && entry.messageId && entry.text.trim()
				? [{ id: entry.messageId, beforeClose: index < closed }]
				: [],
		),
		closedScreenTitle: rows[closed]?.screenScope?.title,
	};
}
