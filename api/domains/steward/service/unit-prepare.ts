import type { Database } from "bun:sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import {
	clearLocalFailure,
	isLocalTargetHeld,
	legacyLocalHoldReason,
	recordLocalTargetFailure,
	shrinkLocalBatch,
} from "../repository/local-holds";
import {
	CAPTURE_RETRY_MS,
	INFERENCE_MS,
	MEMORY_REVIEW_MS,
	MAX_OUTPUT_TOKENS,
	PREEMPTED_WAIT_MS,
	type StewardPayload,
} from "../contracts";
import {
	type UnitRow,
	closeUnit,
	controlAuthority,
	putRequest,
	readUnit,
	setUnitPrepared,
} from "../repository";
import type { Kick } from "./kick";
import { localRouteFor, type LocalCuration } from "./local-curation";
import { restOf } from "./rest";
import { buildMessages } from "./messages";
import { forgetClosure } from "./forget-closure";
import { steps } from "./steps";
import type { UnitEnd } from "./unit-end";
import type { PreparedUnit, StepEnv, StewardDeps, StewardInput } from "./types";
import type { Wake } from "./wake";

/** Prepare: fences the unit (memory ready, not behind a foreground run), builds the input and takes the request. */
export function createPrepare(
	deps: StewardDeps,
	kick: Kick,
	end: UnitEnd,
	wake: Wake,
	local: LocalCuration,
) {
	const { inference, memory } = deps;

	function capture(
		db: Database,
		claim: { jobId: string; generation: number; attempt: number },
		step: UnitRow["step"],
		localRoute: string | undefined,
	) {
		const worldResourceId =
			step === "curate-world" ? (deps.worldResourceId?.() ?? null) : null;
		db.exec("SAVEPOINT steward_capture");
		try {
			const deadline =
				deps.nowMs() +
				(step === "review-memory" ? MEMORY_REVIEW_MS : INFERENCE_MS);
			const requestId = inference.captureBackgroundControlInTransaction(db, {
				taskId: "steward",
				// One request per attempt of the job: a retry binds a new deadline.
				decisionId: `${claim.jobId}.${claim.attempt}`,
				authorityEpoch: 1,
				executionGeneration: claim.generation,
				deadline,
				taskDeadline: deadline,
				maxOutputTokens: MAX_OUTPUT_TOKENS,
				route: localRoute
					? "curation"
					: worldResourceId
						? { resourceId: worldResourceId }
						: "conversation",
				structuredOutput: true,
			});
			db.exec("RELEASE steward_capture");
			return requestId;
		} catch {
			db.exec("ROLLBACK TO steward_capture");
			db.exec("RELEASE steward_capture");
			return null;
		}
	}

	/**
	 * The closure delete of a forget: it asks no model and works whether or not a conversation run is going, even
	 * when memory is off, so prepare only lets the step fix its targets.
	 */
	function prepareClosure(
		db: Database,
		claim: { jobId: string },
		unit: UnitRow,
	):
		| { status: "ready"; input: StewardInput }
		| { status: "stale"; reason: string } {
		const env: StepEnv = {
			db,
			deps,
			conversationId: unit.conversationId,
		};
		const prepared = forgetClosure.prepare(env, unit);
		if (prepared.status === "stale") {
			closeUnit(db, unit.id, "stale", deps.clock());
			// What made the unit empty changed the ledger: the next unit follows from it.
			kick.kickOne(db, unit.conversationId);
			return prepared;
		}
		setUnitPrepared(db, unit.id, {
			forgetSeq: memory.forgetSeqInTransaction(db),
			targets: { ...unit.targets, ...prepared.targets },
		});
		return {
			status: "ready",
			input: {
				kind: "closure",
				unitId: unit.id,
				jobId: claim.jobId,
				conversationId: unit.conversationId,
				targets: readUnit(db, unit.id)!.targets,
				startedAt: deps.nowMs(),
			},
		};
	}

	function prepareInTransaction(
		db: Database,
		claim: {
			jobId: string;
			generation: number;
			attempt: number;
			payload: StewardPayload;
		},
	):
		| { status: "ready"; input: StewardInput }
		| { status: "stale"; reason: string } {
		const unit = readUnit(db, claim.payload.unitId);
		if (!unit || unit.state !== "open")
			return { status: "stale", reason: "unit_closed" };
		if (unit.step === "forget-closure") return prepareClosure(db, claim, unit);
		// A unit of a step that is gone (the sleep layer's, made before it was removed) ends without work.
		if (!(unit.step in steps)) {
			closeUnit(db, unit.id, "stale", deps.clock());
			return { status: "stale", reason: "step_removed" };
		}
		const env: StepEnv = {
			db,
			deps,
			conversationId: unit.conversationId,
		};
		const step = steps[unit.step as keyof typeof steps];
		const close = (reason: string) => {
			// A World unit that got as far as prepare has registered what its model would see: given back.
			end.releaseWorld(db, unit);
			closeUnit(db, unit.id, "stale", deps.clock());
			return { status: "stale" as const, reason };
		};
		if (!memory.readyInTransaction(db)) return close("memory_unavailable");
		const localRoute = localRouteFor(deps, unit.step, unit.conversationId);
		if (
			(unit.step === "review-memory" && !localRoute) ||
			!!localRoute !== !!claim.payload.localCuration ||
			(localRoute && unit.targets.localRoute !== localRoute)
		) {
			wake.at(deps.nowMs());
			return close("curation_route_changed");
		}
		if (localRoute) {
			if (local.busy(db)) {
				wake.at(deps.nowMs() + PREEMPTED_WAIT_MS);
				return close("curation_deferred");
			}
			if (unit.step !== "review-world" && unit.step !== "review-memory") {
				const rest = restOf(db, deps, [unit.conversationId]);
				if (!rest.rested) {
					wake.at(rest.restAt ?? deps.nowMs() + PREEMPTED_WAIT_MS);
					return close("curation_deferred");
				}
			}
			if (!local.availability.ready()) return close("curation_deferred");
			if (
				unit.step === "review-memory" &&
				(!unit.targets.reviewModel ||
					unit.targets.reviewModel !== local.availability.status().model)
			)
				return close("review_model_changed");
		}
		// Every step starts after the conversation's run has reported: LARM infers one call at a time and the user's call
		// comes first. The run's end kicks the steward again.
		if (deps.foregroundActive(db, unit.conversationId))
			return close("foreground_active");
		const prepared = step.prepare(env, unit);
		if (prepared.status === "stale") {
			closeUnit(db, unit.id, "stale", deps.clock());
			if (prepared.retryLater) {
				// Nothing can be done now (World can not be used, Memory refused): the timer makes the unit again.
				wake.pause(
					unit.conversationId,
					unit.slot,
					deps.nowMs() + CAPTURE_RETRY_MS,
				);
				return prepared;
			}
			// What made the unit empty changed the ledger: the next unit follows from it.
			kick.kickOne(db, unit.conversationId);
			return prepared;
		}
		const targets = { ...unit.targets, ...prepared.targets };
		const forgetSeq = memory.forgetSeqInTransaction(db);
		const preparedUnit: PreparedUnit = {
			unit: { ...unit, targets, forgetSeq },
			step: unit.step as keyof typeof steps,
			data: prepared.data,
			context: prepared.context,
			targets: prepared.targets,
		};
		const messages = buildMessages(step, preparedUnit, prepared.data);
		if (localRoute) {
			targets.localInput = sha256Hex(JSON.stringify([localRoute, messages]));
			const heldItem = targets.localTargets?.some((key) =>
				isLocalTargetHeld(db, unit.conversationId, unit.step, localRoute, key),
			);
			if (heldItem) return close("curation_input_held");
			const legacy = legacyLocalHoldReason(
				db,
				unit.conversationId,
				unit.step,
				targets.localInput,
			);
			if (legacy) {
				const shrunk =
					unit.step !== "curate-world" &&
					shrinkLocalBatch(
						db,
						localRoute,
						unit.step,
						unit.conversationId,
						targets.localBatchSize ?? 1,
					);
				if (!shrunk) {
					for (const targetKey of targets.localTargets ?? [])
						recordLocalTargetFailure(db, {
							conversationId: unit.conversationId,
							step: unit.step,
							targetKey,
							routeKey: localRoute,
							reason: legacy,
							block: true,
							now: deps.clock(),
						});
				}
				clearLocalFailure(db, unit.conversationId, unit.step);
				wake.at(deps.nowMs());
				return close("curation_input_held");
			}
		}
		const requestId = capture(db, claim, unit.step, localRoute);
		if (requestId === null) {
			// Not the targets' fault and not counted; but it is not left until the next run: the timer tries again.
			wake.captureFailed(unit.conversationId, unit.slot);
			return close("background_inference_unavailable");
		}
		wake.captureSucceeded(unit.conversationId, unit.slot);
		// Kept in the database: a job lost to a restart or an expired lease can still release its request.
		putRequest(db, claim.jobId, unit.step, requestId);
		if (inference.prepareAnswerAdoptionInTransaction)
			inference.bindAnswerAuthorityInTransaction?.(db, requestId, (tx) =>
				controlAuthority(tx, unit.id, claim.jobId, requestId),
			);
		setUnitPrepared(db, unit.id, { forgetSeq, targets });
		return {
			status: "ready",
			input: {
				kind: "llm",
				unitId: unit.id,
				jobId: claim.jobId,
				conversationId: unit.conversationId,
				step,
				requestId,
				...(localRoute ? { localRoute } : {}),
				prepared: preparedUnit,
				messages,
				startedAt: deps.nowMs(),
			},
		};
	}

	return prepareInTransaction;
}
