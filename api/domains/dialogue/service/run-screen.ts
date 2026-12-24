import type { Database } from "bun:sqlite";
import { estimateTextTokens } from "../../../infrastructure/context-budget";
import type { Utterance, UtteranceScreenScope } from "../../conversation";
import {
	runViewingSchema,
	type Run,
	type ScreenObservation,
} from "../contracts";
import { runViewing } from "../repository";
import type { DialogueDeps, GenerateInput } from "./context";

export const CLOSED_SCREEN_RECORD = "【終了した画面の記録】";

export type CollapsedUtterance = Utterance & {
	collapsedMessageIds?: readonly string[];
};

export function sentScreen(db: Database, runId: string) {
	return runViewingSchema.safeParse(runViewing(db, runId)).data?.screen;
}

/** While the consultation owns the message, no general run exists to read its observation from. */
export function submittedScreen(deps: DialogueDeps, db: Database, id: string) {
	const opening = deps.openings?.get(id);
	return opening && !opening.admitting
		? opening.sent.viewing?.screen
		: sentScreen(db, id);
}

/** Match the explicit Web observation against the latest report for this conversation. */
export function currentRunScreen(
	deps: DialogueDeps,
	db: Database,
	run: Pick<Run, "id" | "conversationId" | "sourceKind">,
) {
	const sent = submittedScreen(deps, db, run.id);
	const live = deps.screens?.current(run.conversationId);
	if (!live || sent === null) return undefined;
	if (
		sent &&
		(sent.artifactRevisionId !== live.artifactRevisionId ||
			(run.sourceKind === "notice" && sent.sessionId !== live.sessionId))
	)
		return undefined;
	return live;
}

/** A turn prepared for one opening cannot use a later opening of the same artifact. */
export function preparedScreenIsCurrent(
	deps: Pick<DialogueDeps, "screens">,
	{
		conversationId,
		screenScope,
	}: Pick<GenerateInput, "conversationId" | "screenScope">,
) {
	if (!screenScope) return false;
	const live = deps.screens?.current(conversationId);
	return (
		live?.artifactRevisionId === screenScope.artifactRevisionId &&
		live.sessionId === screenScope.sessionId
	);
}

export function historyOnlyScreen(
	deps: DialogueDeps,
	db: Database,
	screen: ScreenObservation | null | undefined,
) {
	return (
		screen &&
		deps.toolchains?.screenInTransaction?.(db, screen.artifactRevisionId)
			?.memory === "history_only"
	);
}

export function historyOnlyScreenScope(
	deps: DialogueDeps,
	db: Database,
	screen: ScreenObservation | null | undefined,
): Omit<UtteranceScreenScope, "outcomes"> | undefined {
	if (!screen) return undefined;
	const registered = deps.toolchains?.screenInTransaction?.(
		db,
		screen.artifactRevisionId,
	);
	if (!registered?.conversationScreen || registered.memory !== "history_only")
		return undefined;
	return {
		artifactRevisionId: screen.artifactRevisionId,
		sessionId: screen.sessionId,
		title: registered.title,
	};
}

/** A closed game is a boundary, never a turn to replay. Keep only the last screen identity
 * for explicit requests, and the source ids for withdrawal. Active sessions remain intact. */
export function collapseClosedScreenUtterances(
	utterances: readonly Utterance[],
	activeScreen?: Pick<ScreenObservation, "artifactRevisionId" | "sessionId">,
): CollapsedUtterance[] {
	const result: CollapsedUtterance[] = [];
	const pendingIds = new Set<string>();
	let last: Utterance | undefined;
	const flush = () => {
		if (!last?.screenScope) return;
		const { artifactRevisionId, sessionId, title } = last.screenScope;
		const ids = [...pendingIds];
		result.push({
			conversationId: last.conversationId,
			seq: last.seq,
			speaker: "agent",
			text: CLOSED_SCREEN_RECORD,
			messageId: ids.at(-1) ?? null,
			at: last.at,
			toolCalls: [],
			estimatedTokens: {
				text: estimateTextTokens(CLOSED_SCREEN_RECORD),
				tools: 0,
			},
			notice: null,
			screenScope: { artifactRevisionId, sessionId, title },
			collapsedMessageIds: ids,
		});
		last = undefined;
		pendingIds.clear();
	};
	for (const u of utterances) {
		const scope = u.screenScope;
		if (
			!scope ||
			(activeScreen?.artifactRevisionId === scope.artifactRevisionId &&
				activeScreen.sessionId === scope.sessionId)
		) {
			flush();
			result.push(u);
			continue;
		}
		last = u;
		const ids = (u as CollapsedUtterance).collapsedMessageIds;
		if (ids) for (const id of ids) pendingIds.add(id);
		else if (u.messageId) pendingIds.add(u.messageId);
	}
	flush();
	return result;
}

/** Only notices carrying a screen observation require a still-visible screen to generate a reply. */
export function noticeScreenClosed(deps: DialogueDeps, db: Database, run: Run) {
	return (
		run.sourceKind === "notice" &&
		!!sentScreen(db, run.id) &&
		currentRunScreen(deps, db, run)?.phase !== "ready"
	);
}
