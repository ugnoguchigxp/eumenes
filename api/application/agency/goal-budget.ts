import type { Database } from "bun:sqlite";
import { getLogger } from "../../infrastructure/logger";
import type {
	GoalAttempt,
	GoalProgress,
	GoalPermit,
	GoalObservation,
} from "eumenes-agency/agenda/runtime";
import type { LlmPort } from "eumenes-agency";
import {
	actionBasis,
	actionReservation,
	reserveActionInTransaction,
	reserveThoughtInTransaction,
	advanceActionInTransaction,
	type ActionLimits,
	type ActionRequest,
} from "../../domains/goals";
import type { Settings } from "../../domains/settings";
import { goalAccess, goalDigest } from "./goal-progress-context";
import type { GoalProgressPorts } from "./goal-progress";
import { authorizedGoalEvidence } from "./goal-memory";
import { answeredRefs } from "./goal-deliberation";

/** Older settings have no stage selection. Once selected, turning off stage
 * three cannot silently drop a goal onto the previous unmetered queue. */
export function goalProgressEnabled(agency: Settings["agency"]) {
	return (
		(agency.actions?.enabled ?? true) &&
		(agency.initiative === undefined ||
			(agency.initiative.goalInitiative && agency.initiative.memoryChanges))
	);
}

export const READ_DAILY_LIMIT = 10;
export const ACTION_MAX_DURATION_MS = 1_800_000;
export const THOUGHT_CALL_TIMEOUT_MS = 90_000;
export const THOUGHT_TURN_DURATION_MS = 270_000;

/** A missing limit never means unlimited. Local method units must be quoted by the owner. */
export function initiativeLimits(
	agency: Settings["agency"],
): ActionLimits | null {
	const stage = agency.initiative;
	if (!stage?.goalInitiative || !stage.memoryChanges) return null;
	const allowed = agency.actions?.enabled ? agency.actions : undefined;
	return {
		timeZone: stage.timeZone ?? "",
		durationMs: ACTION_MAX_DURATION_MS,
		maxDurationMs: ACTION_MAX_DURATION_MS,
		maxConcurrent: allowed?.maxConcurrent ?? 0,
		dailyLimit: allowed?.dailyLimit ?? 0,
		readDailyLimit: allowed ? READ_DAILY_LIMIT : 0,
		dailyCostLimit: stage.dailyCostLimit,
		runCostLimit: stage.runCostLimit,
	};
}

function thoughtRunKey(row: GoalProgress) {
	return goalDigest([
		"goal-turn",
		row.principal,
		row.ledgerScope,
		row.goalId,
		row.goalRevision,
		row.progressVersion,
	]);
}
function actionRunKey(row: GoalProgress, a: GoalAttempt) {
	return goalDigest([
		"goal-action",
		row.principal,
		row.ledgerScope,
		row.goalId,
		row.goalRevision,
		a.id,
	]);
}
const key = (a: GoalAttempt) => ({
	principal: a.principal,
	operationId: a.dispatchId,
});

const log = getLogger("agency");

function quote(
	db: Database,
	ports: GoalProgressPorts,
	row: GoalProgress,
	a: GoalAttempt,
	p: GoalPermit | null,
	phase: "reserve" | "dispatch",
): ActionRequest | null {
	// Keep the ledger's configuration hold, but distinguish its causes without logging any input.
	const refuse = (reason: "permit" | "stopped" | "source" | "estimate") => {
		if (phase === "reserve")
			log.warn("agency.goal_quote_refused", {
				reason,
				subjectId: row.goalId,
				workRevision: row.progressVersion,
			});
		return null;
	};
	const now = (ports.nowMs ?? Date.now)();
	if (
		!p ||
		p.revoked ||
		p.id !== a.permitId ||
		p.revision !== a.permitRevision ||
		(p.scope.expiresAtMs ?? Infinity) <= now
	)
		return refuse("permit");
	const status = ports.initiative?.(db, row);
	const control = ports.goals.goalScopeControlInTransaction(
		db,
		goalAccess(row),
		row.ledgerScope,
	);
	if (status?.all || (control?.allUntilMs ?? 0) > now) return refuse("stopped");
	const owner = ports.owners[a.owner];
	const limits = p.scope.limits;
	const estimate = owner?.quoteInTransaction
		? owner.quoteInTransaction(db, row, a, p, phase)
		: limits?.maxCost !== undefined && limits.durationMs !== undefined
			? { cost: limits.maxCost, durationMs: limits.durationMs }
			: null;
	const selected = row.state.evidence.filter(
		(e) =>
			a.step.evidenceRefs.includes(e.ref) ||
			e.dependency?.criterionIds.some((id) => a.step.criterionIds.includes(id)),
	);
	if (
		!selected.every(authorizedGoalEvidence(db, ports, row, now)) ||
		!ports.sourcesCurrent(
			db,
			row,
			selected.flatMap((e) => e.sources ?? []),
		)
	)
		return refuse("source");
	if (!estimate) return refuse("estimate");
	return {
		...key(a),
		runKey: actionRunKey(row, a),
		cost: estimate.cost,
		durationMs: estimate.durationMs,
		readOnly: estimate.readOnly ?? p.impact === "read",
		target: goalDigest([
			row.goalId,
			row.goalRevision,
			[...a.step.criterionIds].sort(),
		]),
		method: goalDigest([
			a.owner,
			a.operationRef ?? a.step.capabilityRef,
			a.bindingRevisionId,
		]),
		authority: goalDigest([
			p.id,
			p.revision,
			p.scope,
			status?.version,
			control?.generation,
		]),
		evidence: goalDigest([
			row.state.sourceRef,
			selected.map((e) => [e.ref, e.version, e.digest]).sort(),
			row.state.configuration?.ref,
			answeredRefs(row).sort(),
		]),
	};
}

export const goalBudgetHold = "goal_action_hold";
export function reserveGoalAction(
	db: Database,
	ports: GoalProgressPorts,
	row: GoalProgress,
	a: GoalAttempt,
	limits: ActionLimits,
	now: number,
) {
	const p = ports.goals.goalPermitInTransaction(
		db,
		goalAccess(row),
		row,
		a.permitId,
	);
	const r = quote(db, ports, row, a, p, "reserve");
	if (!r) return { reason: "configuration" } as const;
	const held = reserveActionInTransaction(db, r, limits, now);
	if (held.status !== "reserved")
		return {
			reason: held.status === "refused" ? held.reason : "conflict",
		} as const;
	return { basis: held.reservation.basis };
}

export function currentGoalAction(
	db: Database,
	ports: GoalProgressPorts,
	row: GoalProgress,
	a: GoalAttempt,
	p: GoalPermit,
	now: number,
) {
	if (!a.actionBasis) return true;
	const r =
		ports.actionLimits?.(db, row) && quote(db, ports, row, a, p, "dispatch");
	const record = actionReservation(db, key(a));
	return (
		!!r &&
		!!record &&
		record.expires > now &&
		record.basis === a.actionBasis &&
		actionBasis(r) === record.basis &&
		["reserved", "sent", "accepted"].includes(record.state)
	);
}

export function sendGoalAction(db: Database, a: GoalAttempt, now: number) {
	return (
		!a.actionBasis ||
		advanceActionInTransaction(db, key(a), {
			state: "sent",
			now,
			basis: a.actionBasis,
		})
	);
}
export function stopGoalAction(db: Database, a: GoalAttempt, absent: boolean) {
	if (!a.actionBasis) return;
	const old = actionReservation(db, key(a));
	if (old?.state === "reserved" && absent)
		advanceActionInTransaction(db, key(a), {
			state: "released",
			absent: true,
			senderStopped: true,
		});
	if (old?.state === "sent" || old?.state === "accepted")
		advanceActionInTransaction(db, key(a), {
			state: "cancelled",
			receipt: old.receipt ?? a.ownerWorkId ?? a.dispatchId,
		});
}
export function acceptGoalAction(
	db: Database,
	principal: string,
	observation: GoalObservation,
) {
	const attempt = observation.attempt;
	if (!attempt) return;
	const id = { principal, operationId: attempt.dispatchId };
	if (!actionReservation(db, id)) return;
	if (
		!advanceActionInTransaction(db, id, {
			state:
				attempt.outcome === "running"
					? "accepted"
					: attempt.outcome === "succeeded"
						? "done"
						: "failed",
			receipt: attempt.ownerWorkId ?? attempt.dispatchId,
		})
	)
		throw Error("action_receipt_conflict");
}

/** Charge before each actual model call. Cancellation, retries and late output never restore the allowance. */
export function limitedGoalThoughts(
	ports: GoalProgressPorts,
	row: GoalProgress,
	base: LlmPort,
	onHold?: (reason: string) => void,
): LlmPort {
	return {
		async complete(request, signal) {
			signal.throwIfAborted();
			const clock = ports.nowMs ?? Date.now;
			const slot = await ports.store.write((db) => {
				const limits = ports.actionLimits?.(db, row);
				const live = ports.goals.activeProgressInTransaction(
					db,
					goalAccess(row),
					row,
				);
				if (
					!limits ||
					!live ||
					live.progressVersion !== row.progressVersion ||
					!ports.enabled(db) ||
					ports.initiative?.(db, live).all ||
					ports.idleUntil?.() != null
				)
					return null;
				return reserveThoughtInTransaction(
					db,
					row.principal,
					thoughtRunKey(row),
					{
						...limits,
						durationMs: Math.min(limits.durationMs, THOUGHT_TURN_DURATION_MS),
						maxDurationMs: THOUGHT_TURN_DURATION_MS,
					},
					clock(),
				);
			});
			if (!slot || slot.deadline <= clock()) {
				onHold?.(goalBudgetHold);
				throw Object.assign(new Error(goalBudgetHold), {
					code: goalBudgetHold,
				});
			}
			const bound = AbortSignal.any([
				signal,
				AbortSignal.timeout(
					Math.max(
						1,
						Math.min(slot.deadline - clock(), THOUGHT_CALL_TIMEOUT_MS),
					),
				),
			]);
			const output = await base.complete(request, bound);
			bound.throwIfAborted();
			if (clock() >= slot.deadline) {
				onHold?.(goalBudgetHold);
				throw Object.assign(new Error(goalBudgetHold), {
					code: goalBudgetHold,
				});
			}
			return output;
		},
	};
}
