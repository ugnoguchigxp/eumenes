import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import {
	EVENTS_PER_UNIT,
	FORGET_RESOURCE,
	JOB_DEADLINE_MS,
	LOCAL_CURATION_RESOURCE,
	PREEMPTED_WAIT_MS,
	REQUESTS_PER_UNIT,
	FORGET_KEY,
	STEWARD_KIND,
	STEWARD_RESOURCE,
	STEWARD_SCOPE,
	type StepId,
	type UnitKind,
	type UnitSlot,
} from "../contracts";
import {
	type UnitTargets,
	conversationsWithWork,
	eventFailures,
	insertUnit,
	openUnitOf,
	pendingInbox,
	resolveInbox,
	setUnitJob,
} from "../repository";
import { heldLocalTargets } from "../repository/local-holds";
import { kickWorld } from "./kick-world";
import { restOf } from "./rest";
import {
	localRouteFor,
	topicBatchOptions,
	MEMORY_REVIEW_SUBJECT,
	WORLD_REVIEW_SUBJECT,
	type LocalCuration,
} from "./local-curation";
import { createClosureKick } from "./closure-kick";
import { steps } from "./steps";
import { pendingEvents } from "./steps/shared";
import type { StepEnv, StewardDeps } from "./types";
import type { Wake } from "./wake";

const log = getLogger("steward");

/** The writers of the profile's long-term layers (the memory reflection, the goals) are serialized. */
const LONG_TERM_KEY = "steward:long-term";

type UnitSpec = {
	step: StepId;
	kind: UnitKind;
	conversationId: string;
	targets: UnitTargets;
	/** Failed earlier attempts over the same target. */
	attempt: number;
	local?: boolean;
};

const slotOf = (step: StepId): UnitSlot =>
	step === "forget-closure" ? "maintenance" : steps[step].slot;

/** Shares one local slot across the enabled stages. Each stage reads its own durable backlog. */
function createLocalKick(
	deps: StewardDeps,
	wake: Wake,
	local: LocalCuration,
	createUnit: (db: Database, spec: UnitSpec) => boolean,
	worldUnit: (env: StepEnv, useLocal: boolean) => boolean,
) {
	let lastLocalConversation: string | undefined;
	let nextLocalStep = 0;

	function inspectMemory(db: Database, mutate: boolean) {
		const current = deps.localMemoryReview?.();
		if (
			!current ||
			!deps.memory.readyInTransaction(db) ||
			local.busy(db) ||
			local.occupied(db)
		)
			return;
		const { review, route } = current;
		if (mutate) review.sync(db);
		if (!mutate && review.dirty(db)) return { maintenance: true };
		const boundary = review.nextBoundary(db);
		if (boundary !== null && boundary > deps.nowMs()) wake.at(boundary);
		if (!deps.localCurationConnection?.() || !deps.checkLocalCuration) return;
		if (
			wake.paused(MEMORY_REVIEW_SUBJECT, "memory-review") ||
			openUnitOf(db, MEMORY_REVIEW_SUBJECT, "memory-review")
		)
			return;
		const skip = heldLocalTargets(
			db,
			MEMORY_REVIEW_SUBJECT,
			"review-memory",
			route,
		);
		for (const { key, lhs, rhs } of review.pending(db)) {
			if (skip.has(key)) continue;
			const rest = restOf(db, deps, lhs === rhs ? [lhs] : [lhs, rhs]);
			if (rest.rested) return { key };
			if (rest.restAt !== null) wake.at(rest.restAt);
		}
	}
	function inspectLocal(
		db: Database,
		worldConversations: readonly string[],
		mutate: boolean,
		pendingReview: boolean,
	) {
		const topics = deps.localTopics?.();
		const review = deps.localReview?.();
		const memory = inspectMemory(db, mutate);
		if (!deps.localWorldRoute?.() && !topics && !review && !memory) return null;
		let topicsNeedsWrite = false;
		let pendingTopics = false;
		if (topics && !openUnitOf(db, topics.conversationId, "topics")) {
			const inspection = deps.conversation.topics.inspect(
				db,
				topics.conversationId,
				topics.backfillFrom,
				topicBatchOptions(db, topics.conversationId, topics.route, deps.clock),
				mutate,
			);
			topicsNeedsWrite = inspection.maintenance && !mutate;
			pendingTopics =
				inspection.ready && !wake.paused(topics.conversationId, "topics");
		}
		const extraction = worldConversations.filter((id) => {
			const route = deps.localWorldRoute?.(id);
			if (!route || wake.paused(id, "world")) return false;
			if (!deps.world) return false;
			let unheld = false;
			kickWorld(
				{ db, deps, conversationId: id },
				wake,
				() => {
					unheld = true;
					return false;
				},
				heldLocalTargets(db, id, "curate-world", route),
			);
			return unheld;
		});
		return {
			topics,
			topicsNeedsWrite,
			memory,
			pendingTopics,
			pendingReview,
			extraction,
		};
	}

	function reviewPending(db: Database) {
		const review = deps.localReview?.();
		if (
			!review ||
			wake.paused(WORLD_REVIEW_SUBJECT, "world-review") ||
			local.occupied(db) ||
			!deps.memory.readyInTransaction(db)
		)
			return false;
		const skipPairs = heldLocalTargets(
			db,
			WORLD_REVIEW_SUBJECT,
			"review-world",
			review.route,
		);
		return review.reviews.hasUnchecked(db, review.scope, { skipPairs });
	}

	function pendingExactReview(db: Database) {
		const review = deps.localReview?.();
		return review?.reviews.hasExact &&
			review.reviews.applyExact &&
			!local.busy(db) &&
			deps.memory.readyInTransaction(db) &&
			review.reviews.hasExact(db, review.scope)
			? review
			: null;
	}

	function needsWrite(
		db: Database,
		worldConversations: readonly string[],
		pendingReview: boolean,
	) {
		if (pendingExactReview(db)) return true;
		const state = inspectLocal(db, worldConversations, false, pendingReview);
		if (!state) return false;
		if (state.topicsNeedsWrite || state.memory?.maintenance) return true;
		if (
			!state.pendingTopics &&
			!state.memory?.key &&
			!state.pendingReview &&
			!state.extraction.length
		)
			return false;
		if (
			local.occupied(db) ||
			local.busy(db) ||
			!deps.memory.readyInTransaction(db)
		) {
			wake.at(deps.nowMs() + PREEMPTED_WAIT_MS);
			return false;
		}
		if (!local.availability.ready()) return false;
		return true;
	}

	function kickLocal(
		db: Database,
		worldConversations: readonly string[],
		pendingReview: boolean,
	) {
		const exact = pendingExactReview(db);
		if (exact) exact.reviews.applyExact?.(db, exact.scope);
		const state = inspectLocal(db, worldConversations, true, pendingReview);
		if (!state) return;
		const { topics, pendingTopics, extraction } = state;
		if (
			!pendingTopics &&
			!pendingReview &&
			!extraction.length &&
			!state.memory?.key
		)
			return;
		if (
			local.occupied(db) ||
			local.busy(db) ||
			!deps.memory.readyInTransaction(db)
		) {
			wake.at(deps.nowMs() + PREEMPTED_WAIT_MS);
			return;
		}
		if (!local.availability.ready()) return;
		const kickTopics = () => {
			if (
				!topics ||
				openUnitOf(db, topics.conversationId, "topics") ||
				!pendingTopics
			)
				return false;
			const rest = restOf(db, deps, [topics.conversationId]);
			if (!rest.rested) {
				if (rest.restAt !== null) wake.at(rest.restAt);
				return false;
			}
			return createUnit(db, {
				step: "curate-topics",
				kind: "topics",
				conversationId: topics.conversationId,
				targets: {},
				attempt: 0,
				local: true,
			});
		};
		const kickExtraction = () => {
			const conversations = extraction.sort();
			const next = conversations.findIndex(
				(id) => id > (lastLocalConversation ?? ""),
			);
			const after = next < 0 ? 0 : next;
			for (const id of [
				...conversations.slice(after),
				...conversations.slice(0, after),
			]) {
				if (!worldUnit({ db, deps, conversationId: id }, true)) continue;
				lastLocalConversation = id;
				return true;
			}
			return false;
		};
		const kickReview = () =>
			pendingReview &&
			!openUnitOf(db, WORLD_REVIEW_SUBJECT, "world-review") &&
			createUnit(db, {
				step: "review-world",
				kind: "world_review",
				conversationId: WORLD_REVIEW_SUBJECT,
				targets: {},
				attempt: 0,
				local: true,
			});
		const kickMemory = () => {
			const key = state.memory?.key,
				reviewModel = local.availability.status().model;
			return (
				!!key &&
				!!reviewModel &&
				createUnit(db, {
					step: "review-memory",
					kind: "memory_review",
					conversationId: MEMORY_REVIEW_SUBJECT,
					targets: { localTargets: [key], localBatchSize: 1, reviewModel },
					attempt: 0,
					local: true,
				})
			);
		};
		const schedule = [kickExtraction, kickTopics, kickReview, kickMemory];
		for (let i = 0; i < schedule.length; i++) {
			const index = (nextLocalStep + i) % schedule.length;
			if (schedule[index]!()) {
				nextLocalStep = (index + 1) % schedule.length;
				return;
			}
		}
	}

	return { kickLocal, needsWrite, reviewPending };
}

/**
 * Making units: the unit row and its queue job are written together, so a unit never exists without its job.
 * A job is always available at once: a wait (a failed target, a deferred step) is the wake timer's, because a
 * job enqueued for later would hold its `concurrencyKey` for every unit behind it.
 * `kickInTransaction` looks at what a conversation still needs and makes the next unit; it never throws.
 *
 * The memory reflection runs for the conversation's new events (the handled events of the continuity flow) and for
 * the user's explicit requests (an inbox row). The closure delete of a forget is the steward's own, made by
 * `createClosureKick`.
 */
export function createKick(
	deps: StewardDeps,
	wake: Wake,
	local: LocalCuration,
) {
	function createUnit(db: Database, spec: UnitSpec) {
		const slot = slotOf(spec.step);
		// A failed try of this kind waits; the timer kicks again when it is over.
		if (wake.paused(spec.conversationId, slot)) return false;
		if (spec.local && (local.occupied(db) || local.busy(db))) return false;
		const localRoute = spec.local
			? localRouteFor(deps, spec.step, spec.conversationId)
			: undefined;
		if (spec.targets.requests?.length) local.preempt(db);
		const id = deps.newId();
		const availableAtMs = deps.nowMs();
		const llmStep = spec.step === "forget-closure" ? null : steps[spec.step];
		const concurrencyKey = llmStep
			? `steward:${spec.conversationId}`
			: FORGET_KEY;
		const longTerm = llmStep?.longTerm ?? false;
		db.exec("SAVEPOINT steward_unit");
		try {
			insertUnit(db, {
				id,
				conversationId: spec.conversationId,
				kind: spec.kind,
				step: spec.step,
				slot,
				targets: { ...spec.targets, ...(localRoute ? { localRoute } : {}) },
				attempt: spec.attempt,
				createdAt: deps.clock(),
			});
			const { job } = deps.queue.enqueueInTransaction(db, {
				scope: STEWARD_SCOPE,
				kind: STEWARD_KIND,
				// A unit is one try; a new try is a new unit with a new id (the queue keeps finished jobs by this key).
				dedupeKey: id,
				payload: { unitId: id, ...(spec.local ? { localCuration: true } : {}) },
				subjectRef: spec.conversationId,
				lane: "background",
				// The closure delete asks no model: it takes no inference slot.
				resourceKey: spec.local
					? LOCAL_CURATION_RESOURCE
					: llmStep
						? STEWARD_RESOURCE
						: FORGET_RESOURCE,
				concurrencyKey: spec.local
					? LOCAL_CURATION_RESOURCE
					: longTerm
						? LONG_TERM_KEY
						: concurrencyKey,
				maxAttempts: spec.local ? 1 : 3,
				availableAtMs,
				deadlineAtMs: availableAtMs + JOB_DEADLINE_MS,
			});
			setUnitJob(db, id, job.id);
			db.exec("RELEASE steward_unit");
			return true;
		} catch (error) {
			db.exec("ROLLBACK TO steward_unit");
			db.exec("RELEASE steward_unit");
			log.warn(
				"steward.unit_not_created",
				{ stepId: spec.step, reason: "enqueue_failed" },
				error,
			);
			return false;
		}
	}

	function worldUnit(env: StepEnv, useLocal: boolean) {
		let created = false;
		const localRoute = useLocal
			? deps.localWorldRoute?.(env.conversationId)
			: null;
		kickWorld(
			env,
			wake,
			(spec) => {
				created = createUnit(env.db, {
					step: "curate-world",
					kind: "world_events",
					conversationId: env.conversationId,
					targets: { events: spec.events },
					attempt: spec.attempt,
					local: useLocal,
				});
				return created;
			},
			localRoute
				? heldLocalTargets(
						env.db,
						env.conversationId,
						"curate-world",
						localRoute,
					)
				: undefined,
		);
		return created;
	}

	const {
		kickLocal,
		needsWrite: localNeedsWrite,
		reviewPending,
	} = createLocalKick(deps, wake, local, createUnit, worldUnit);

	const closure = createClosureKick(deps, (db, spec) =>
		createUnit(db, {
			step: "forget-closure",
			kind: "forget",
			conversationId: FORGET_KEY,
			targets: spec.targets,
			attempt: spec.attempt,
		}),
	);

	/**
	 * The next unit of the memory reflection: the conversation's new handled events and the explicit requests (the
	 * steps read the request's own message). Without either, the goal requests.
	 */
	function kickReflect(env: StepEnv) {
		const { db, conversationId } = env;
		if (openUnitOf(db, conversationId, "reflect")) return;
		const requests = pendingInbox(db, conversationId, REQUESTS_PER_UNIT);
		const events = pendingEvents(env).slice(0, EVENTS_PER_UNIT);
		if (events.length > 0 || requests.length > 0) {
			const failures = eventFailures(
				db,
				conversationId,
				events.map((event) => event.seq),
			);
			return createUnit(db, {
				step: "curate-memory",
				kind: "requests",
				conversationId,
				targets: {
					seqs: events.map((event) => event.seq),
					requests: requests.map((row) => row.id),
				},
				attempt: Math.max(
					0,
					...failures.values(),
					...requests.map((row) => row.failures),
				),
			});
		}
		kickGoals(env);
	}

	/**
	 * The goal requests. Without goals a goal request can not be served: it ends at once.
	 */
	function kickGoals(env: StepEnv) {
		const { db, deps: d, conversationId } = env;
		const requests = pendingInbox(
			db,
			conversationId,
			REQUESTS_PER_UNIT,
			"goal",
		);
		if (requests.length === 0) return;
		if (!d.goals) {
			for (const row of requests)
				resolveInbox(db, row.id, "none", "goals_unavailable", d.clock());
			return;
		}
		createUnit(db, {
			step: "curate-goals",
			kind: "requests",
			conversationId,
			targets: { requests: requests.map((row) => row.id) },
			attempt: Math.max(...requests.map((row) => row.failures)),
		});
	}

	/** What one conversation needs: its new events and explicit requests, and its World events. */
	function kickConversation(
		db: Database,
		conversationId: string,
		worldPending = true,
	) {
		try {
			const env: StepEnv = { db, deps, conversationId };
			if (deps.memory.readyInTransaction(db)) {
				kickReflect(env);
				if (worldPending && !deps.localWorldRoute?.(conversationId))
					worldUnit(env, false);
			}
		} catch (error) {
			log.warn("steward.kick_failed", { reason: "kick_failed" }, error);
		}
	}

	/** A conversation's turn to be looked at, then the closure delete of the forgets waiting for it (a unit of its own). */
	function kickOne(db: Database, conversationId: string) {
		if (
			conversationId !== FORGET_KEY &&
			conversationId !== MEMORY_REVIEW_SUBJECT
		)
			kickConversation(db, conversationId);
		closure.kick(db);
		if (
			deps.localWorldRoute?.() ||
			deps.localTopics?.() ||
			deps.localReview?.() ||
			deps.localMemoryReview?.()
		)
			wake.at(deps.nowMs());
	}

	/**
	 * Makes the units the steward needs: for the conversation named, or (at startup and when the timer is due) for
	 * every conversation with work: requests waiting, a unit open, handled events not yet read, or events World
	 * received that no step has touched yet. Called inside the transaction of a settle or a run's end; whatever
	 * fails inside leaves that transaction alone.
	 */
	function kickInTransaction(db: Database, conversationId?: string) {
		if (conversationId !== undefined) return kickOne(db, conversationId);
		kickAll(db, false);
		if (deps.localReview?.() || deps.localMemoryReview?.())
			wake.at(deps.nowMs());
	}

	function kickAll(db: Database, pendingReview: boolean) {
		const world = deps.world;
		// The receipt notification is not durable. Each pending conversation remains discoverable after restart.
		const worldConversations =
			world?.curation.pendingConversationsInTransaction(db, world.scope) ?? [];
		// The pending list and the events share this transaction. A single-conversation kick has no such list.
		const pendingWorld = new Set(worldConversations);
		const ids = new Set([
			...conversationsWithWork(db),
			...deps.continuity.events.conversationsWithUncuratedInTransaction(db),
			...pendingWorld,
		]);
		for (const id of ids) kickConversation(db, id, pendingWorld.has(id));
		kickLocal(db, worldConversations, pendingReview);
		// What the library holds excluded that no request names (a restored database) is closed too.
		closure.kick(db, { orphans: true });
	}
	function checkWakeNeedsWrite(db: Database, pendingReview: boolean): boolean {
		const world = deps.world;
		const worldConversations =
			world?.curation.pendingConversationsInTransaction(db, world.scope) ?? [];
		const memoryReady = deps.memory.readyInTransaction(db);
		if (memoryReady) {
			const uncurated = new Set(
				deps.continuity.events.conversationsWithUncuratedInTransaction(db),
			);
			const ids = new Set([
				...conversationsWithWork(db),
				...uncurated,
				...worldConversations,
			]);
			for (const id of ids) {
				if (id === FORGET_KEY) continue;
				if (
					!openUnitOf(db, id, "reflect") &&
					!wake.paused(id, "reflect") &&
					(pendingInbox(db, id, 1).length > 0 ||
						uncurated.has(id) ||
						pendingInbox(db, id, 1, "goal").length > 0)
				)
					return true;
				if (
					!deps.localWorldRoute?.(id) &&
					world &&
					!openUnitOf(db, id, "world") &&
					!wake.paused(id, "world") &&
					worldConversations.includes(id)
				)
					return true;
			}
		}
		if (closure.hasWork(db, { orphans: true })) return true;
		return localNeedsWrite(db, worldConversations, pendingReview);
	}
	// World edits and history corrections can commit without a dialogue completion.
	// Idle wakes perform 0 writes so onCommit never re-triggers while idle.
	deps.store.onCommit(() => {
		if (
			deps.localReview?.() ||
			deps.localTopics?.() ||
			deps.localMemoryReview?.()
		)
			wake.at(deps.nowMs() + PREEMPTED_WAIT_MS);
	});
	wake.onWake(async () => {
		const state = deps.store.readSnapshot((db) => {
			const pendingReview = reviewPending(db);
			return { pendingReview, write: checkWakeNeedsWrite(db, pendingReview) };
		});
		if (state.write)
			await deps.store.write((db) => kickAll(db, state.pendingReview));
	});
	return { kickInTransaction, kickOne };
}
export type Kick = ReturnType<typeof createKick>;
