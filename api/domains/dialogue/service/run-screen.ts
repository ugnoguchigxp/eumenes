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

export type CollapsedUtterance = Utterance & {
	collapsedMessageIds?: readonly string[];
};

export function sentScreen(db: Database, runId: string) {
	return runViewingSchema.safeParse(runViewing(db, runId)).data?.screen;
}

/** Match the explicit Web observation against the latest report for this conversation. */
export function currentRunScreen(
	deps: DialogueDeps,
	db: Database,
	run: Pick<Run, "id" | "conversationId" | "sourceKind">,
) {
	const sent = sentScreen(db, run.id);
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

const sessionKey = (
	scope: Pick<UtteranceScreenScope, "artifactRevisionId" | "sessionId">,
) => `${scope.artifactRevisionId}\0${scope.sessionId}`;

/**
 * Collapses utterances belonging to closed history-only screen sessions into one summary line per session
 * (keeping only that a game was played and any finalized outcome). Active sessions stay completely intact.
 */
export function collapseClosedScreenUtterances(
	utterances: readonly Utterance[],
	activeScreen?: Pick<ScreenObservation, "artifactRevisionId" | "sessionId">,
): CollapsedUtterance[] {
	const groups = new Map<
		string,
		{
			lastIndex: number;
			last: Utterance;
			outcomes: string[];
			messageIds: string[];
		}
	>();
	utterances.forEach((u, index) => {
		const scope = u.screenScope;
		if (!scope) return;
		if (
			activeScreen &&
			scope.artifactRevisionId === activeScreen.artifactRevisionId &&
			scope.sessionId === activeScreen.sessionId
		)
			return;
		const key = sessionKey(scope);
		const existing = groups.get(key) ?? {
			lastIndex: index,
			last: u,
			outcomes: [],
			messageIds: [],
		};
		existing.lastIndex = index;
		existing.last = u;
		for (const outcome of scope.outcomes ?? [])
			if (!existing.outcomes.includes(outcome)) existing.outcomes.push(outcome);
		const existingCollapsed = (u as CollapsedUtterance).collapsedMessageIds;
		if (existingCollapsed) {
			for (const id of existingCollapsed)
				if (!existing.messageIds.includes(id)) existing.messageIds.push(id);
		} else if (u.messageId && !existing.messageIds.includes(u.messageId)) {
			existing.messageIds.push(u.messageId);
		}
		groups.set(key, existing);
	});
	if (!groups.size) return [...utterances];
	const result: CollapsedUtterance[] = [];
	utterances.forEach((u, index) => {
		const scope = u.screenScope;
		if (
			!scope ||
			(activeScreen &&
				scope.artifactRevisionId === activeScreen.artifactRevisionId &&
				scope.sessionId === activeScreen.sessionId)
		) {
			result.push(u);
			return;
		}
		const group = groups.get(sessionKey(scope));
		if (!group || group.lastIndex !== index) return;
		const text = group.outcomes.length
			? `（画面「${scope.title}」で対局した。${group.outcomes.join(" / ")}）`
			: `（画面「${scope.title}」で対局した）`;
		result.push({
			conversationId: group.last.conversationId,
			seq: group.last.seq,
			speaker: "agent",
			text,
			messageId: group.messageIds.at(-1) ?? null,
			at: group.last.at,
			toolCalls: [],
			estimatedTokens: { text: estimateTextTokens(text), tools: 0 },
			notice: null,
			screenScope: {
				artifactRevisionId: scope.artifactRevisionId,
				sessionId: scope.sessionId,
				title: scope.title,
				...(group.outcomes.length ? { outcomes: group.outcomes } : {}),
			},
			collapsedMessageIds: group.messageIds,
		});
	});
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
