import { codingCanonicalJSON } from "../coding";
import {
	isStandardExecutionSource,
	isSupervisedExecutionSource,
	type ExecutionView,
	type OwnedExecutionView,
} from "../tool-runtime";
import type { Observation, Work } from "./contracts";

const MAX_PROGRESS_WORKS = 128;

export function view(work: Work): ExecutionView {
	const source = work.source;
	if (typeof source.conversationId !== "string")
		throw new Error("claude_owner_mismatch");
	return { ...commonView(work), conversationId: source.conversationId };
}
export function supervisedView(work: Work): OwnedExecutionView {
	return isSupervisedExecutionSource(work.source) &&
		work.source.conversationId === null
		? { ...commonView(work), conversationId: null, goal: work.source.goal }
		: view(work);
}
export function commonView(work: Work): Omit<ExecutionView, "conversationId"> {
	return {
		id: work.id,
		request: work.request,
		revision: work.revision,
		deadline: work.deadline,
		status: work.status,
		question: work.question,
		result: work.result,
		stop: work.stop,
		progress: { summary: work.summary, observedAt: work.observedAt },
		conversationSummary: work.conversationSummary,
	};
}

export const workerName = (engine?: Work["engine"]) =>
	engine === "codex" ? "Codex CLI" : "Claude Code";

export function knownEvidenceRefs(work: Work, observation: Observation) {
	const refs = new Set(work.knownEvidenceRefs ?? []);
	for (const item of observation.evidence ?? []) refs.add(item.ref);
	for (const item of observation.structuredEvidence ?? []) refs.add(item.ref);
	return refs.size ? [...refs].slice(-128) : work.knownEvidenceRefs;
}

export function describeRunningProgress(
	observation: Observation,
	engine?: Work["engine"],
): string | null {
	const name = workerName(engine);
	const tool = observation.lastTool?.trim();
	const count = observation.eventCount;
	if (tool && typeof count === "number" && count > 0)
		return `${name} が実行中です（直近操作: ${tool} / イベント ${count} 件）。`;
	if (tool) return `${name} が実行中です（直近操作: ${tool}）。`;
	if (typeof count === "number" && count > 0)
		return `${name} が実行中です（イベント ${count} 件）。`;
	return null;
}

export function supportsDisplayProgress(work: Work) {
	return (
		isStandardExecutionSource(work.source) &&
		work.source.origin === undefined &&
		!!work.source.messageId &&
		!work.supervision &&
		!work.works &&
		!work.worksChoice &&
		!work.image
	);
}

function canCacheProgress(
	work: Work,
): work is Work & { observation: Observation; executionId: string } {
	return (
		supportsDisplayProgress(work) &&
		work.status === "waiting_child" &&
		!!work.executionId &&
		work.observation?.executionId === work.executionId &&
		work.observation.state === "running" &&
		work.observation.managedExecutionStopped === false &&
		!work.forgotten &&
		!work.dependency &&
		!work.effect &&
		!work.question &&
		!work.questionFromRunner &&
		!work.pendingRunnerQuestion &&
		!work.parkedQuestionExecutionId &&
		!work.notice &&
		!work.deliveredNotice &&
		!work.decisionId
	);
}

type DisplayProgress = {
	executionId: string;
	generation: number;
	revision: number;
	seq: number;
	lastTool: Observation["lastTool"];
	summary: string;
	observedAt: number;
};

function observationState({
	seq: _seq,
	lastTool: _lastTool,
	...state
}: Observation) {
	return codingCanonicalJSON(state);
}

export function createProgressCache() {
	const entries = new Map<string, DisplayProgress>();

	function current(work: Work, at: number) {
		const entry = entries.get(work.id);
		// A transaction can see a staged revision that later rolls back.
		return entry &&
			entry.revision === work.revision &&
			entry.generation === work.generation &&
			entry.executionId === work.executionId &&
			work.status === "waiting_child" &&
			!work.forgotten &&
			work.deadline > at
			? entry
			: undefined;
	}

	return {
		current,
		effective(work: Work, at: number) {
			const entry = current(work, at);
			return entry && work.observation
				? {
						observation: {
							...work.observation,
							seq: entry.seq,
							lastTool: entry.lastTool,
						},
						summary: entry.summary,
						observedAt: entry.observedAt,
					}
				: {
						observation: work.observation,
						summary: work.summary,
						observedAt: work.observedAt,
					};
		},
		record(work: Work, observation: Observation, at: number) {
			if (!canCacheProgress(work) || work.deadline <= at) return false;
			const previous = current(work, at);
			if (
				observation.seq <= (previous?.seq ?? work.observation.seq) ||
				observation.question ||
				observation.blocked ||
				observation.supervised ||
				observation.toolRequests?.length ||
				(!entries.has(work.id) && entries.size >= MAX_PROGRESS_WORKS) ||
				observationState(observation) !== observationState(work.observation) ||
				codingCanonicalJSON(knownEvidenceRefs(work, observation)) !==
					codingCanonicalJSON(work.knownEvidenceRefs)
			)
				return false;
			const summary =
				observation.seq === work.progressSeq
					? null
					: describeRunningProgress(observation, work.engine);
			entries.set(work.id, {
				executionId: work.executionId,
				generation: work.generation,
				revision: work.revision,
				seq: observation.seq,
				lastTool: observation.lastTool,
				summary: summary ?? previous?.summary ?? work.summary,
				observedAt: at,
			});
			return true;
		},
		prune(pending: readonly Work[], at: number) {
			if (!entries.size) return;
			const live = new Set<string>();
			for (const work of pending) if (current(work, at)) live.add(work.id);
			for (const id of entries.keys()) if (!live.has(id)) entries.delete(id);
		},
		clear() {
			entries.clear();
		},
	};
}

export type ProgressCache = ReturnType<typeof createProgressCache>;
