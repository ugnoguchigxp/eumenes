import { createActivity } from "./activity";
import { createInbox } from "./inbox";
import { createKick } from "./kick";
import { createLocalCuration } from "./local-curation";
import { listDecisions } from "../repository";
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
				const extraction =
					world && deps.localWorldRoute?.()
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
				const status = local.availability.status();
				const active = local.open(db) !== null;
				const reason =
					!extraction && !history && !review
						? "disabled"
						: status.reason === "ready" && !active && local.busy(db)
							? "foreground_busy"
							: status.reason;
				return {
					...status,
					reason,
					active,
					extraction,
					history,
					uncheckedReview:
						!!review && review.reviews.hasUnchecked(db, review.scope),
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
