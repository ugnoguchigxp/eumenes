import type { Database } from "bun:sqlite";
import {
	isLocalTargetHeld,
	localBatchLimit,
	recordLocalTargetFailure,
} from "../repository/local-holds";
import {
	LOCAL_CURATION_RESOURCE,
	PREEMPTED_WAIT_MS,
	type StepId,
} from "../contracts";
import { hasPriorityRequest, openUnitForJob } from "../repository";
import { createCurationAvailability } from "./curation-availability";
import type { StewardDeps } from "./types";
import type { Wake } from "./wake";

export const localInputTooLarge = (code: string) =>
	[
		"context_budget_exceeded",
		"context_window_exceeded",
		"body_too_large",
	].includes(code);
export const MEMORY_REVIEW_SUBJECT = "steward:memory-review";
export const WORLD_REVIEW_SUBJECT = "steward:world-review";

export function localRouteFor(deps: StewardDeps, step: StepId, id: string) {
	if (step === "curate-world") return deps.localWorldRoute?.(id) ?? undefined;
	if (step === "curate-topics") {
		const topics = deps.localTopics?.();
		if (topics?.conversationId === id) return topics.route;
	}
	if (step === "review-memory") return deps.localMemoryReview?.()?.route;
	if (step === "review-world") return deps.localReview?.()?.route;
}

export function topicBatchOptions(
	db: Database,
	conversationId: string,
	routeKey: string,
	clock: () => string,
) {
	const step = "curate-topics";
	return {
		maxUtterances: localBatchLimit(db, routeKey, step, conversationId),
		isHeld: (key: string) =>
			isLocalTargetHeld(db, conversationId, step, routeKey, key),
		holdOversize: (targetKey: string) =>
			recordLocalTargetFailure(db, {
				conversationId,
				step,
				routeKey,
				targetKey,
				reason: "body_too_large",
				block: true,
				now: clock(),
			}),
	};
}

export function createLocalCuration(deps: StewardDeps, wake: Wake) {
	const { store, queue } = deps;
	const availability = createCurationAvailability(deps, wake);
	const flush = new Set<string>();
	let voiceUntil = 0;
	const open = (db: Database) =>
		queue.openJobForResourceInTransaction(db, LOCAL_CURATION_RESOURCE);
	store.onCommit(() => {
		if (!flush.size) return;
		const ids = [...flush];
		flush.clear();
		queue.flushCancellations(ids);
	});

	function preempt(db: Database) {
		const id = open(db);
		if (!id || queue.getInTransaction(db, id)?.state === "cancel_requested")
			return;
		queue.cancelInTransaction(db, id, "larm_preempted");
		flush.add(id);
		wake.at(deps.nowMs() + PREEMPTED_WAIT_MS);
	}

	return {
		availability,
		open,
		occupied: (db: Database) =>
			open(db) !== null || queue.resourceInUse(LOCAL_CURATION_RESOURCE),
		busy: (db: Database) =>
			deps.nowMs() < voiceUntil ||
			deps.inference.foregroundBusy() ||
			(deps.localCurationForeground?.(db) ?? false) ||
			hasPriorityRequest(db),
		preempt,
		routeChanged(db: Database) {
			const id = open(db);
			if (!id) return;
			const unit = openUnitForJob(db, id);
			if (
				!unit?.targets.localRoute ||
				unit.targets.localRoute !==
					localRouteFor(deps, unit.step, unit.conversationId)
			)
				preempt(db);
		},
		speechStarted() {
			if (
				!deps.localWorldRoute?.() &&
				!deps.localTopics?.() &&
				!deps.localReview?.() &&
				!deps.localMemoryReview?.()
			)
				return;
			voiceUntil = deps.nowMs() + PREEMPTED_WAIT_MS;
			return store.write(preempt);
		},
	};
}

export type LocalCuration = ReturnType<typeof createLocalCuration>;
