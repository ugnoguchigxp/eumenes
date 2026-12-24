import type { Database } from "bun:sqlite";
import {
	CONVERSATION_SOURCE_KIND,
	CONVERSATION_SOURCE_NAMESPACE,
} from "../../conversation";
import {
	type MemoryRequestInput,
	type RequestKind,
	type RunEnd,
	type TargetRequest,
	memoryRequestInput,
} from "../contracts";
import type { ForgetPurge } from "../../memory";
import {
	type ForgetExclusion,
	countOpenInbox,
	deleteDecisionsByRefs,
	endInboxOfMessages,
	goalRequestsOfSource,
	hasPendingForget,
	insertInbox,
	markExcluded,
	pendingTargets,
	putTargetRequest,
	readInbox,
	reclassifyGoalRequest,
	settleTarget,
	takeUnresolved,
} from "../repository";
import type { Kick } from "./kick";
import type { LocalCuration } from "./local-curation";
import type { StewardDeps } from "./types";

/** Open requests a conversation may hold. */
const OPEN_REQUESTS = 50;

export type RequestInput = {
	conversationId: string;
	kind: RequestKind;
	what: string;
	detail?: string | undefined;
	/** The user's message the request was made in (a conversation message of this conversation). */
	sourceRef: string;
	/** The id of the tool call: asking again with the same id is a replay and queues nothing. */
	requestId?: string | undefined;
};

/**
 * The request queue (section 13): a request waits as `pending` from the moment the conversation agent's action is
 * committed, and is resolved by the curate step (or, once its targets are excluded, by the closure delete). Cancelling the generation that made it never discards it; the
 * user takes one back with a `withdraw` request. `what` and `detail` are cleared as soon as a request ends.
 */
export function createInbox(
	deps: StewardDeps,
	kick: Kick,
	local: LocalCuration,
) {
	function requestInTransaction(
		db: Database,
		input: RequestInput,
	): { id: string; replay: boolean } {
		const parsed: MemoryRequestInput = memoryRequestInput.parse({
			kind: input.kind,
			what: input.what,
			...(input.detail ? { detail: input.detail } : {}),
		});
		const id = input.requestId ?? deps.newId();
		const existing = readInbox(db, id);
		if (existing) {
			if (existing.conversationId !== input.conversationId)
				throw new Error("request_conflict");
			return { id: existing.id, replay: true };
		}
		const message = deps.conversation.messageInTransaction(db, input.sourceRef);
		if (
			!message ||
			message.message.role !== "user" ||
			message.message.conversationId !== input.conversationId
		)
			throw new Error("invalid_request_source");
		if (countOpenInbox(db, input.conversationId) >= OPEN_REQUESTS)
			throw new Error("request_queue_full");
		insertInbox(db, {
			id,
			conversationId: input.conversationId,
			sourceRef: input.sourceRef,
			kind: parsed.kind,
			what: parsed.what,
			detail: parsed.detail ?? null,
			createdAt: deps.clock(),
		});
		local.preempt(db);
		return { id, replay: false };
	}

	/** Retire a goal receipt inside the caller's memory-save transaction. */
	function reclassifyGoalInTransaction(
		db: Database,
		input: { conversationId: string; sourceRef: string; correctionRef: string },
	): boolean {
		const { conversationId, sourceRef, correctionRef } = input;
		const requests = goalRequestsOfSource(db, conversationId, sourceRef);
		const request = requests[0];
		if (
			requests.length !== 1 ||
			!request ||
			request.state === "excluded" ||
			request.resultCode === "forgotten" ||
			request.resultCode === "reclassified_as_memory"
		)
			return false;
		const goals = deps.goals;
		if (goals) {
			const namespace = CONVERSATION_SOURCE_NAMESPACE;
			const kind = CONVERSATION_SOURCE_KIND;
			const active = goals.ops
				.goalsOfMessageInTransaction(db, goals.access, sourceRef)
				.filter((goal) => goal.status !== "withdrawn");
			// Changes to existing goals and later revisions require their own explicit goal operation.
			if (
				active.some(
					(goal) =>
						goal.revision !== 1 ||
						(goal.status !== "adopted" && goal.status !== "proposed") ||
						goal.source.namespace !== namespace ||
						goal.source.kind !== kind ||
						goal.source.id !== sourceRef,
				)
			)
				return false;
			const results = goals.ops.applyInTransaction(
				db,
				goals.access,
				active.map((goal) => ({
					op: "withdraw",
					goalId: goal.id,
					expectedRevision: goal.revision,
					source: { namespace, kind, id: correctionRef },
					sourceMessageIds: [correctionRef],
					entityIds: [],
				})),
			);
			if (results.some((result) => result.status !== "applied"))
				throw new Error("goal_request_changed");
		} else if (request.state === "done") return false;
		return reclassifyGoalRequest(db, request, deps.clock());
	}

	/**
	 * A conversation run ended (inside the transaction that ends it): the steward looks again. The requests the run
	 * made were queued when they were committed, whatever way the run ended; the steward does not act on them before
	 * the run is over, so a forget never expires the answer that announced it.
	 */
	function runEndedInTransaction(
		db: Database,
		input: { runId: string; conversationId: string; state: RunEnd },
	) {
		kick.kickInTransaction(db, input.conversationId);
	}

	/**
	 * A forget (section 6.2): decisions that touched the forgotten items or messages go, and open requests that stand on
	 * the forgotten messages end with their words cleared. The goals a forget names in `derived.goalIds` are deleted
	 * here too (F11): the memory hands the same ids again for every block journal line at startup, so a database
	 * restored from before the forget loses them again before the first answer. Idempotent.
	 */
	function purge(
		db: Database,
		purged: Pick<ForgetPurge, "itemIds" | "messageIds" | "derived">,
	) {
		const goalIds = purged.derived.goalIds ?? [];
		if (goalIds.length > 0 && deps.goals)
			deps.goals.ops.forgetGoalsInTransaction(db, {
				goalIds: [...goalIds],
				entityIds: [],
			});
		deleteDecisionsByRefs(db, {
			itemIds: purged.itemIds,
			messageIds: purged.messageIds,
			goalIds,
		});
		endInboxOfMessages(db, purged.messageIds, "forgotten", deps.clock());
	}

	/**
	 * A forget request whose targets were excluded at once (the immediate stage, section 9.2) waits for the closure
	 * delete: the steward removes every version and what was derived from them, at once and whether or not a run is
	 * going. The request stays in the inbox, across a restart, until then. False when it is not a pending forget.
	 */
	function excludedInTransaction(
		db: Database,
		input: { id: string; conversationId: string; exclusion: ForgetExclusion },
	): boolean {
		const marked = markExcluded(db, input.id, input.exclusion);
		if (marked) {
			local.preempt(db);
			kick.kickInTransaction(db, input.conversationId);
		}
		return marked;
	}
	/**
	 * A request that names its target in words (a correction, a forget, a suppression): the agency alone resolves the
	 * target, so it waits in the inbox, with what the agency needs, across a restart. A forget the conversation agent
	 * already queued with `requestInTransaction` (the same id) keeps its row and gets the details.
	 */
	function targetRequestInTransaction(
		db: Database,
		input: { id: string; request: TargetRequest },
	) {
		const { request } = input;
		const sourceRef = request.messageIds.at(-1);
		const message = sourceRef
			? deps.conversation.messageInTransaction(db, sourceRef)
			: undefined;
		if (
			!message ||
			message.message.role !== "user" ||
			message.message.conversationId !== request.conversationId
		)
			throw new Error("invalid_request_source");
		if (
			!readInbox(db, input.id) &&
			countOpenInbox(db, request.conversationId) >= OPEN_REQUESTS
		)
			throw new Error("request_queue_full");
		putTargetRequest(db, {
			id: input.id,
			request,
			sourceRef: sourceRef!,
			createdAt: deps.clock(),
		});
		local.preempt(db);
	}

	return {
		requestInTransaction,
		reclassifyGoalInTransaction,
		targetRequestInTransaction,
		/** The requests the agency has yet to resolve (of one conversation, or of all), oldest first. */
		pendingTargetsInTransaction: (
			db: Database,
			input: { conversationId?: string } = {},
		) => pendingTargets(db, input.conversationId),
		/** A forget of the conversation is not settled yet: its target is not decided, or not excluded yet. */
		hasPendingForgetInTransaction: hasPendingForget,
		/** The agency settled a request. A forget that was excluded is settled by `excludedInTransaction`. */
		settleTargetInTransaction: (
			db: Database,
			input: { id: string; outcome: "applied" | "unresolved" },
		) => settleTarget(db, { ...input, now: deps.clock() }),
		/** The requests the agency could not settle, each once: the next answer tells the user nothing was changed. */
		takeUnresolvedTargetsInTransaction: (
			db: Database,
			conversationId: string,
			selection?: "preview" | ReadonlySet<string>,
		) => takeUnresolved(db, conversationId, deps.clock(), selection),
		excludedInTransaction,
		runEndedInTransaction,
		purge,
	};
}
