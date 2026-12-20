import { createActivity } from "./activity";
import { createInbox } from "./inbox";
import { createKick } from "./kick";
import {
	createLocalCuration,
	WORLD_REVIEW_SUBJECT,
	MEMORY_REVIEW_SUBJECT,
} from "./local-curation";
import { listDecisions } from "../repository";
import {
	heldLocalTargets,
	summarizeLocalHolds,
} from "../repository/local-holds";
import { createUnitHandler } from "./units";
import { createWake } from "./wake";
import type { StewardDeps } from "./types";

export type { StewardDeps } from "./types";
export { createWorldView } from "./world-view";

/**
 * The steward: a background agent that keeps the conversation agent's ContextWindow as memory. Its steps run as
 * queue jobs; this object is what the application wires (the handler, the run-end and startup operations).
 */
export function createStewardService(deps: StewardDeps) {
	const wake = createWake(deps);
	const local = createLocalCuration(deps, wake);
	const kick = createKick(deps, wake, local);
	const inbox = createInbox(deps, kick, local);
	const { handler } = createUnitHandler(deps, kick, wake, local);
	const { activity, errorReport } = createActivity(deps);
	deps.memory.registerForgetPurge((db, purged) => inbox.purge(db, purged));
	return {
		/** The queue handler of `steward.step.v1`. */
		handler,
		/**
		 * Makes the units a conversation needs; without an id, for every conversation with work
		 * (startup).
		 */
		kickInTransaction: kick.kickInTransaction,
		preemptLocalCurationInTransaction: local.preempt,
		localCurationRouteChangedInTransaction: local.routeChanged,
		localCurationStatus() {
			return deps.store.readSnapshot((db) => {
				const { world } = deps;
				const topics = deps.localTopics?.();
				const review = deps.localReview?.();
				const memory = deps.localMemoryReview?.();
				const pending = memory?.review.pending(db);
				const oldest = pending?.reduce(
					(min, p) => Math.min(min, p.created),
					Infinity,
				);
				const worldRoute = deps.localWorldRoute?.();
				const extraction =
					world && worldRoute
						? world.curation.backlogInTransaction(
								db,
								world.scope,
								deps.localWorldConversation?.(),
							)
						: null;
				const history = topics
					? deps.conversation.topics.backlog(
							db,
							topics.conversationId,
							topics.backfillFrom,
						)
					: null;
				const skipPairs = review
					? heldLocalTargets(
							db,
							WORLD_REVIEW_SUBJECT,
							"review-world",
							review.route,
						)
					: undefined;
				const uncheckedReview =
					!!review &&
					review.reviews.hasUnchecked(
						db,
						review.scope,
						skipPairs?.size ? { skipPairs } : undefined,
					);
				const activeRoutes: Array<{
					step:
						"curate-world" | "review-world" | "curate-topics" | "review-memory";
					routeKey: string;
					conversationId?: string;
				}> = [];
				if (world && worldRoute)
					activeRoutes.push({
						step: "curate-world",
						routeKey: worldRoute,
						conversationId: deps.localWorldConversation?.(),
					});
				if (topics)
					activeRoutes.push({
						step: "curate-topics",
						routeKey: topics.route,
						conversationId: topics.conversationId,
					});
				if (review)
					activeRoutes.push({
						step: "review-world",
						routeKey: review.route,
						conversationId: WORLD_REVIEW_SUBJECT,
					});
				if (memory)
					activeRoutes.push({
						step: "review-memory",
						routeKey: memory.route,
						conversationId: MEMORY_REVIEW_SUBJECT,
					});
				const holds = summarizeLocalHolds(db, activeRoutes);
				const status = local.availability.status();
				const active = local.open(db) !== null;
				const hasPending =
					(extraction?.count ?? 0) > 0 ||
					(history?.count ?? 0) > 0 ||
					(history?.hasRevisits ?? false) ||
					uncheckedReview ||
					!!pending?.length;
				const reason =
					!extraction && !history && !review && !memory
						? "disabled"
						: status.reason === "ready" && !active && local.busy(db)
							? "foreground_busy"
							: status.reason === "checking" && !active && !hasPending
								? "idle"
								: status.reason;
				return {
					...status,
					reason,
					active,
					extraction,
					history,
					uncheckedReview,
					...(pending
						? {
								memoryReview: {
									count: pending.length,
									oldestAt:
										oldest !== undefined && Number.isFinite(oldest)
											? new Date(oldest).toISOString()
											: null,
								},
							}
						: {}),
					holds,
				};
			});
		},
		speechStarted: local.speechStarted,
		/** The conversation agent's memory tool (dialogue calls it directly): the request waits as `pending` from the moment the action is committed. */
		requestInTransaction: inbox.requestInTransaction,
		reclassifyGoalInTransaction: inbox.reclassifyGoalInTransaction,
		/**
		 * A forget request whose targets were excluded at once waits for the closure delete (the redesign, section 9.2):
		 * the steward removes it whether or not a conversation run is going.
		 */
		excludedInTransaction: inbox.excludedInTransaction,
		targetRequestInTransaction: inbox.targetRequestInTransaction,
		pendingTargetsInTransaction: inbox.pendingTargetsInTransaction,
		hasPendingForgetInTransaction: inbox.hasPendingForgetInTransaction,
		settleTargetInTransaction: inbox.settleTargetInTransaction,
		takeUnresolvedTargetsInTransaction:
			inbox.takeUnresolvedTargetsInTransaction,
		/** A run ended: the steward looks again (its requests were queued when they were committed). */
		runEndedInTransaction: inbox.runEndedInTransaction,
		/** Newest first. */
		decisions(conversationId: string, limit = 50) {
			return deps.store.read((db) => listDecisions(db, conversationId, limit));
		},
		/** What runs now and what failed last in a conversation (the conversation screen's indicator). */
		activity,
		/** The diagnostic text of the conversation's steward failures; null when none is failing. */
		errorReport,
		/** The conversation's event log (the flow the steward reads from), in log order. */
		events(conversationId: string) {
			return deps.store.read((db) =>
				deps.continuity.events.logInTransaction(db, conversationId),
			);
		},
	};
}
export type StewardService = ReturnType<typeof createStewardService>;
