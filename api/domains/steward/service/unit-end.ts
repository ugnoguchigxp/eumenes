import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import {
	DECISIONS_PER_CONVERSATION,
	MAX_FAILURES,
	PREEMPTED_WAIT_MS,
	UNITS_PER_CONVERSATION,
} from "../contracts";
import {
	type UnitRow,
	bumpEventFailure,
	bumpInboxFailure,
	bumpWorldEvent,
	closeUnit,
	deleteEventFailures,
	deleteWorldEvents,
	insertDecision,
	insertDecisionRefs,
	pruneDecisions,
	pruneUnits,
	resolveInbox,
} from "../repository";
import type { Kick } from "./kick";
import { REQUEST_FAILED_NOTICE, noticeInTransaction } from "./notices";
import type { ApplyResult, StepEnv, StewardDeps } from "./types";
import { type Wake, retryDelay } from "./wake";
import {
	recordLocalTargetFailure,
	shrinkLocalBatch,
} from "../repository/local-holds";
import { localInputTooLarge } from "./local-curation";

const log = getLogger("steward");

/** How a unit ends: released requests, failure counts and the decision record. */
export function createUnitEnd(deps: StewardDeps, kick: Kick, wake: Wake) {
	const { store, inference } = deps;
	const cancelled = new Set<string>();
	store.onCommit(() => {
		if (cancelled.size === 0) return;
		const ids = [...cancelled];
		cancelled.clear();
		inference.flushCancelledRequests(ids);
	});

	/** The request goes with the job, whatever way it ended (cancelled, then flushed after the commit). */
	function release(db: Database, requestIds: readonly string[]) {
		if (requestIds.length === 0) return;
		inference.cancelRequestsInTransaction(db, [...requestIds]);
		for (const id of requestIds) cancelled.add(id);
	}

	function record(
		env: StepEnv,
		unit: UnitRow,
		fields: {
			jobId: string;
			output?: unknown;
			results?: unknown;
			errorCode?: string | null;
			durationMs?: number | null;
			outputTokens?: number | null;
			after?: number | null;
			refs?: ApplyResult["refs"];
		},
		before: number | null,
	) {
		const { db } = env;
		const id = insertDecision(db, {
			conversationId: unit.conversationId,
			jobId: fields.jobId,
			step: unit.step,
			createdAt: deps.clock(),
			output: fields.output ?? null,
			results: fields.results ?? null,
			windowVersionBefore: before,
			windowVersionAfter: fields.after ?? null,
			durationMs: fields.durationMs ?? null,
			outputTokens: fields.outputTokens ?? null,
			errorCode: fields.errorCode ?? null,
		});
		if (fields.refs) insertDecisionRefs(db, id, fields.refs);
		pruneDecisions(db, unit.conversationId, DECISIONS_PER_CONVERSATION);
		pruneUnits(db, unit.conversationId, UNITS_PER_CONVERSATION);
	}

	/** One more failed try over each target; at the limit a target is given up (section 2.3). */
	function countFailures(env: StepEnv, unit: UnitRow) {
		const { db } = env;
		const now = deps.clock();
		const { conversationId } = unit;
		// An event that failed three times is given up: it is marked handled, and later events are not held back.
		if (unit.step === "curate-memory")
			for (const seq of unit.targets.seqs ?? [])
				if (bumpEventFailure(db, conversationId, seq) >= MAX_FAILURES) {
					deps.continuity.events.markCuratedInTransaction(db, conversationId, [
						seq,
					]);
					deleteEventFailures(db, conversationId, [seq]);
				}
		const world = deps.world;
		if (unit.kind === "world_events" && world) {
			// An event that failed three times is given up (`STEWARD_GAVE_UP`); later events are not held back by it.
			const exhausted = (unit.targets.events ?? []).filter(
				(id) => bumpWorldEvent(db, id, "failures") >= MAX_FAILURES,
			);
			if (exhausted.length > 0) {
				world.curation.giveUpEventsInTransaction(db, world.scope, exhausted);
				deleteWorldEvents(db, exhausted);
			}
		}
		let given = 0;
		// A forget whose targets are excluded is never given up: its closure is tried again until it is done.
		for (const id of unit.kind === "forget"
			? []
			: (unit.targets.requests ?? []))
			if (bumpInboxFailure(db, id) >= MAX_FAILURES) {
				resolveInbox(db, id, "none", "steward_failed", now);
				given++;
			}
		// The user asked for something and is told it could not be done.
		if (given > 0)
			noticeInTransaction(
				deps,
				db,
				unit.conversationId,
				REQUEST_FAILED_NOTICE,
				`${unit.id}:failed`,
			);
	}

	/** What a World unit's prepare registered with Memory is given back, whatever way the unit ended. Idempotent. */
	function releaseWorld(db: Database, unit: UnitRow) {
		const world = deps.world;
		if (unit.kind !== "world_events" || !world) return;
		world.curation.releaseCurationInTransaction(
			db,
			world.scope,
			unit.targets.events ?? [],
		);
	}

	function failUnit(
		env: StepEnv,
		unit: UnitRow,
		jobId: string,
		code: string,
		count: boolean,
		details: { durationMs?: number; outputTokens?: number | null } = {},
		defer = false,
	) {
		const { db } = env;
		if (defer) {
			wake.pause(
				unit.conversationId,
				unit.slot,
				deps.nowMs() + PREEMPTED_WAIT_MS,
			);
			staleUnit(env, unit, jobId, code);
			return;
		}
		if (!closeUnit(db, unit.id, "failed", deps.clock())) return;
		releaseWorld(db, unit);
		const routeKey = unit.targets.localRoute;
		const tooLarge = !!routeKey && localInputTooLarge(code);
		const blocked =
			tooLarge ||
			(unit.step === "review-memory" && code === "review_insufficient");
		const splittable =
			unit.kind === "topics" ||
			unit.kind === "world_review" ||
			unit.kind === "memory_review";
		const rejected = code === "invalid_output" && splittable;
		const shrunk =
			!!routeKey &&
			splittable &&
			(tooLarge || rejected) &&
			shrinkLocalBatch(
				db,
				routeKey,
				unit.step,
				unit.conversationId,
				unit.targets.localBatchSize ?? 1,
			);
		if (routeKey && !shrunk && (blocked || (count && splittable))) {
			for (const targetKey of unit.targets.localTargets ?? [])
				recordLocalTargetFailure(db, {
					conversationId: unit.conversationId,
					step: unit.step,
					targetKey,
					routeKey,
					reason: code,
					block: blocked,
					now: deps.clock(),
				});
		}
		// The conversation took the connection or the batch shrank: wait briefly before trying again.
		// Permanently held items do not spin on a retry timer.
		if (code === "larm_preempted" || (tooLarge && shrunk))
			wake.pause(
				unit.conversationId,
				unit.slot,
				deps.nowMs() + PREEMPTED_WAIT_MS,
			);
		if (count && !tooLarge) {
			countFailures(env, unit);
			// The same targets wait before the next try (the timer kicks when it is over; nothing is enqueued for later).
			wake.pause(
				unit.conversationId,
				unit.slot,
				deps.nowMs() + retryDelay(unit.attempt + 1),
			);
		}
		record(env, unit, { jobId, errorCode: code, ...details }, null);
		log.warn("steward.unit_failed", { stepId: unit.step, reason: code, jobId });
		kick.kickOne(db, unit.conversationId);
	}

	function staleUnit(
		env: StepEnv,
		unit: UnitRow,
		jobId: string,
		reason: string,
	) {
		const { db } = env;
		if (!closeUnit(db, unit.id, "stale", deps.clock())) return;
		releaseWorld(db, unit);
		record(env, unit, { jobId, errorCode: reason }, null);
		log.info("steward.unit_stale", { stepId: unit.step, reason, jobId });
		kick.kickOne(db, unit.conversationId);
	}

	return {
		release,
		releaseWorld,
		record,
		failUnit,
		staleUnit,
	};
}
export type UnitEnd = ReturnType<typeof createUnitEnd>;
