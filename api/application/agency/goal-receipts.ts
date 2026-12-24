import { goalTerminal } from "./goal-phase";
import {
	currentGoalAction,
	sendGoalAction,
	stopGoalAction,
	acceptGoalAction,
	goalBudgetHold,
} from "./goal-budget";
import type { Database } from "bun:sqlite";
import type {
	GoalAttempt,
	GoalObservation,
	GoalProgress,
	GoalStore,
} from "eumenes-agency/agenda/runtime";
import { repeatedWork } from "./goal-work-confirmation";
import { goalAccess, initiativeRead } from "./goal-progress-context";
import type {
	GoalOwnerPort,
	GoalProgressPorts,
	OwnerResult,
} from "./goal-progress";

export const goalPollMs = 5_000;
export const goalSlotBusy = "goal_work_slot_busy";
export const receiptUnknown = "goal_receipt_unknown";
const stopping = "goal_release_pending";
const answerBusy = "goal_answer_slot_busy";

export function goalWaitReason(row: GoalProgress) {
	if (row.state.problem?.startsWith(goalBudgetHold))
		return "実行を保留しました。費用・時間・回数と必要な資料を確認し、別の手段を検討します。";
	switch (row.state.problem) {
		case repeatedWork:
			return "同じ手と根拠では進めないため再送を止めました。新しい資料か別の手段が必要です";
		case receiptUnknown:
			return "担当の受付状況を照合中。重複を避けるため確認するまで再送しません";
		case stopping:
			return "担当の停止確認待ち。確認するまで実行枠を保持します";
		case goalSlotBusy:
		case answerBusy:
			return "実行枠の空き待ち。空き次第、保存した手から再開します。再指示は不要です";
		default:
			return null;
	}
}

function checkedReceipt(
	result: OwnerResult,
	attempt: GoalAttempt,
): OwnerResult {
	if (result.status !== "known") return result;
	const { observation } = result;
	const receipt = observation.attempt;
	return receipt &&
		observation.producer === attempt.owner &&
		observation.ref === attempt.dispatchId &&
		observation.version === String(receipt.ownerRevision) &&
		receipt.id === attempt.id &&
		receipt.dispatchId === attempt.dispatchId &&
		(attempt.ownerRevision === null ||
			receipt.ownerRevision >= attempt.ownerRevision) &&
		(attempt.ownerWorkId === null ||
			receipt.ownerWorkId === attempt.ownerWorkId)
		? result
		: { status: "unknown" };
}

// Lookup is read-only. A missing response cannot establish that the dispatch was absent.
function lookup(
	owner: GoalOwnerPort,
	db: Database,
	row: GoalProgress,
	attempt: GoalAttempt,
): OwnerResult {
	try {
		return checkedReceipt(owner.lookupInTransaction(db, row, attempt), attempt);
	} catch {
		// Keep the same reservation and check its owner on the next poll.
	}
	return { status: "unknown" };
}

// GoalStore keeps answered questions for history and appends a new owner question.
// Select the current question before testing whether it still needs delivery.
function pendingQuestion(row: GoalProgress, attemptId: string) {
	const question = row.state.questions.findLast(
		(item) => item.owner?.attemptId === attemptId,
	);
	return question?.delivered ? undefined : question;
}

function waitingToAnswer(db: Database, goals: GoalStore, row: GoalProgress) {
	// Only a parked owner has released its slot. While its receipt is unknown it
	// cannot accept an answer, so it cannot compete for a free slot yet.
	if (
		row.currentWorkId ||
		row.phase === "verifying" ||
		row.state.problem === receiptUnknown ||
		!row.state.questions.some((q) => q.owner && q.answeredBy && !q.delivered)
	)
		return false;
	return goals
		.parkedGoalAttemptsInTransaction(db, goalAccess(row), row)
		.some((attempt) => !!pendingQuestion(row, attempt.id)?.answeredBy);
}

export const goalHasParkedWork = (
	db: Database,
	goals: GoalStore,
	row: GoalProgress,
) => goals.parkedGoalAttemptsInTransaction(db, goalAccess(row), row).length > 0;

export function slotTurnByPriority(
	db: Database,
	ports: GoalProgressPorts,
	row: GoalProgress,
	stopped: (db: Database, row: GoalProgress) => boolean,
) {
	const { goals } = ports;
	const candidates = goals
		.progressRowsInTransaction(db)
		.filter(
			(other) =>
				other.principal === row.principal &&
				(other.goalId === row.goalId ||
					other.state.problem === goalSlotBusy ||
					waitingToAnswer(db, goals, other)) &&
				!stopped(db, other) &&
				!!goals.activeProgressInTransaction(db, goalAccess(other), other),
		);
	const priority = (item: GoalProgress) =>
		goals.currentGoalInTransaction(db, goalAccess(item), item.goalId)
			?.priority ?? 0;
	const first = candidates
		.sort(
			(a, b) =>
				priority(b) - priority(a) ||
				(a.state.deadlineMs ?? Infinity) - (b.state.deadlineMs ?? Infinity) ||
				a.state.startedAt - b.state.startedAt ||
				a.goalId.localeCompare(b.goalId),
		)
		.at(0);
	return !first || first.goalId === row.goalId;
}

function currentPermit(
	ports: GoalProgressPorts,
	{ scopeAllowed, stopped, now }: Parameters<typeof createGoalReceipts>[1],
) {
	const { goals } = ports;
	return function permitFor(
		db: Database,
		row: GoalProgress,
		attempt: GoalAttempt,
	) {
		const permit = goals.goalPermitInTransaction(
			db,
			goalAccess(row),
			row,
			attempt.permitId,
		);
		if (
			!permit ||
			!attempt.step.request ||
			permit.revoked ||
			permit.revision !== attempt.permitRevision ||
			(permit.scope.expiresAtMs !== null && permit.scope.expiresAtMs <= now())
		)
			return null;
		if (
			permit.scope.basis.kind === "message" &&
			!ports.sourcesCurrent(db, row, permit.scope.basis.sourceRefs)
		)
			return null;
		const dependencies = row.state.evidence.filter((item) =>
			attempt.step.evidenceRefs.includes(item.ref),
		);
		if (
			dependencies.length !==
				new Set(
					attempt.step.evidenceRefs.filter(
						(ref) => ref !== row.state.sourceRef,
					),
				).size ||
			!ports.sourcesCurrent(
				db,
				row,
				dependencies.flatMap(({ sources }) => sources ?? []),
			)
		)
			return null;
		return scopeAllowed(db, row) &&
			!stopped(db, row) &&
			currentGoalAction(db, ports, row, attempt, permit, now())
			? permit
			: null;
	};
}

export function createGoalReceipts(
	ports: GoalProgressPorts,
	ops: {
		advance(
			db: Database,
			row: GoalProgress,
			next: Parameters<GoalStore["transitionProgressInTransaction"]>[4],
			claimId?: string,
		): GoalProgress | null;
		submit(db: Database, row: GoalProgress, claimId?: string): void;
		problem(
			db: Database,
			row: GoalProgress,
			note: string,
			claimId: string,
		): void;
		now(): number;
		stopped(db: Database, row: GoalProgress): boolean;
		scopeAllowed(db: Database, row: GoalProgress): boolean;
		slotTurn(db: Database, row: GoalProgress): boolean;
	},
) {
	const { goals } = ports;
	const { advance, submit, problem, now, slotTurn } = ops;
	const permitFor = currentPermit(ports, ops);
	function resumeReceipt(db: Database, row: GoalProgress, claimId?: string) {
		if (!goalWaitReason(row)) return submit(db, row, claimId);
		advance(
			db,
			row,
			(current) => ({
				phase: current.phase,
				dueAtMs: current.dueAtMs,
				state: { ...current.state, problem: null },
			}),
			claimId,
		);
	}
	function acceptObservation(
		db: Database,
		row: GoalProgress,
		evidence: GoalObservation,
		claimId?: string,
	) {
		const result = goals.observeInTransaction(
			db,
			goalAccess(row),
			row,
			evidence,
			{
				current: (tx, live, attempt) =>
					!!attempt && permitFor(tx, live, attempt) !== null,
				dueAtMs:
					evidence.attempt?.outcome === "running" ? now() + goalPollMs : null,
			},
		);
		if (result.status === "applied") {
			acceptGoalAction(db, row.principal, evidence);
			resumeReceipt(db, result.progress, claimId);
		}
		return result.status;
	}
	function pendingParkedReceipt(db: Database, row: GoalProgress) {
		if (row.currentWorkId) return null;
		return (
			goals
				.parkedGoalAttemptsInTransaction(db, goalAccess(row), row)
				.find((attempt) => {
					const question = pendingQuestion(row, attempt.id);
					return (
						!permitFor(db, row, attempt) ||
						!question?.owner ||
						question.owner.expiresAtMs <= now() ||
						(row.phase !== "verifying" && !!question.answeredBy)
					);
				}) ?? null
		);
	}
	function recoverParked(db: Database, row: GoalProgress) {
		const access = goalAccess(row);
		const normalized = goals.parkReleasedGoalAttemptInTransaction(
			db,
			access,
			row,
		);
		if (normalized) submit(db, normalized);
		for (const attempt of goals.parkedGoalAttemptsInTransaction(
			db,
			access,
			row,
		)) {
			const live = goals.activeProgressInTransaction(db, access, row);
			if (!live || !permitFor(db, live, attempt)) continue;
			const owner = ports.owners[attempt.owner];
			const result = owner && lookup(owner, db, live, attempt);
			if (result?.status === "known")
				acceptObservation(db, live, result.observation);
		}
	}
	function retryReceipt(
		db: Database,
		row: GoalProgress,
		claimId: string,
		reason: string | null = receiptUnknown,
	) {
		if (goalTerminal(row)) {
			const next = goals.deferGoalCleanupInTransaction(
				db,
				goalAccess(row),
				row,
				row.progressVersion,
				now() + goalPollMs,
			);
			if (next) submit(db, next, claimId);
			return;
		}
		advance(
			db,
			row,
			(current) => ({
				phase: current.currentWorkId ? "observing" : current.phase,
				dueAtMs: now() + goalPollMs,
				state: {
					...current.state,
					problem:
						reason ?? (goalWaitReason(current) ? null : current.state.problem),
				},
			}),
			claimId,
		);
	}
	function finishReceipt(db: Database, row: GoalProgress, claimId: string) {
		const access = goalAccess(row);
		const attempt = row.currentWorkId
			? goals.goalAttemptInTransaction(db, access, row, row.currentWorkId)
			: pendingParkedReceipt(db, row);
		if (!attempt) {
			problem(db, row, "goal_attempt_missing", claimId);
			return;
		}
		const owner = ports.owners[attempt.owner];
		// A rollback closes new starts, not the lookup of a sent operation.
		// Only account for the receipt. A response to a retired request must
		// never be evidence for completion or a reason to launch again.
		if (owner && attempt.actionBasis && !ports.actionLimits?.(db, row)) {
			const found = lookup(owner, db, row, attempt);
			if (found.status === "unknown")
				return retryReceipt(db, row, claimId, receiptUnknown);
			if (found.status === "known") {
				acceptGoalAction(db, row.principal, found.observation);
				if (found.observation.attempt?.outcome === "running")
					return retryReceipt(db, row, claimId, receiptUnknown);
				const released = goals.releaseGoalAttemptInTransaction(
					db,
					access,
					row,
					attempt.id,
					"goal_action_retired",
				);
				if (released) submit(db, released, claimId);
				return;
			}
		}
		const permit = permitFor(db, row, attempt);
		const answer = pendingQuestion(row, attempt.id);
		const answerText =
			answer?.answeredBy && ports.sourceText?.(db, answer.answeredBy);
		const canAnswer =
			answer?.owner &&
			answer.owner.expiresAtMs > now() &&
			answerText &&
			(answer.owner.released ||
				(owner?.answerWhileRunning &&
					row.currentWorkId === answer.owner.attemptId));
		if (!permit || !owner || (!row.currentWorkId && !canAnswer)) {
			const absent =
				!!attempt.actionBasis &&
				!!owner &&
				!attempt.ownerWorkId &&
				lookup(owner, db, row, attempt).status === "absent";
			if (!owner || !owner.cancelInTransaction(db, row, attempt)) {
				retryReceipt(db, row, claimId, stopping);
				return;
			}
			stopGoalAction(db, attempt, absent);
			const next = goals.releaseGoalAttemptInTransaction(
				db,
				access,
				row,
				attempt.id,
				owner ? "goal_authority_inactive" : "goal_worker_unavailable",
			);
			if (next) submit(db, next, claimId);
			return;
		}
		if (answer?.answeredBy) {
			if (canAnswer && owner.answerInTransaction) {
				const receipt = lookup(owner, db, row, attempt);
				if (receipt.status !== "known") return retryReceipt(db, row, claimId);
				// A new observation supersedes this turn. Only a replay of the same
				// owner receipt can authorize delivery of the saved answer.
				const status = acceptObservation(db, row, receipt.observation, claimId);
				if (status === "applied") return;
				const current = receipt.observation.attempt;
				if (
					status !== "replayed" ||
					current?.ownerRevision !== attempt.ownerRevision ||
					current.outcome !== "running" ||
					current.question?.ref !== answer.ref ||
					current.question.expiresAtMs <= now()
				)
					return retryReceipt(db, row, claimId);
				const alreadyHolding =
					answer.owner?.released === false && row.currentWorkId === attempt.id;
				const admission =
					alreadyHolding || slotTurn(db, row)
						? goals.admitGoalAnswerInTransaction(
								db,
								access,
								row,
								attempt.id,
								answer.ref,
							)
						: "busy";
				if (admission === "ready") {
					owner.answerInTransaction(db, row, attempt, permit, {
						ref: answer.ref,
						messageId: answer.answeredBy,
						answer: answerText,
					});
					const delivered = goals.recordGoalAnswerInTransaction(
						db,
						access,
						row,
						answer.ref,
					);
					if (delivered) resumeReceipt(db, delivered, claimId);
					return;
				}
				if (admission === "busy") {
					retryReceipt(db, row, claimId, answerBusy);
					return;
				}
			}
		}
		let receipt = lookup(owner, db, row, attempt);
		if (receipt.status === "absent" && attempt.ownerWorkId === null) {
			// A foreground turn blocks new autonomous research even for legacy
			// settings without a budget ledger. Receipt reconciliation stays live.
			const research = initiativeRead(
				attempt.operationRef ?? attempt.step.capabilityRef,
			);
			if (
				((attempt.actionBasis || research) && ports.idleUntil?.() != null) ||
				!sendGoalAction(db, attempt, now())
			)
				return retryReceipt(db, row, claimId, receiptUnknown);
			receipt = checkedReceipt(
				owner.startInTransaction(db, row, attempt, permit),
				attempt,
			);
		}
		if (receipt.status === "refused") {
			stopGoalAction(db, attempt, false);
			const next = goals.releaseGoalAttemptInTransaction(
				db,
				access,
				row,
				attempt.id,
				receipt.reason,
			);
			if (next) submit(db, next, claimId);
			return;
		}
		if (receipt.status === "known") {
			const status = acceptObservation(db, row, receipt.observation, claimId);
			if (status === "applied") return;
			if (status === "forbidden" || status === "conflict")
				throw new Error("goal_receipt_conflict");
		}
		// No new receipt version means no additional observation. The next poll still gets its own job.
		retryReceipt(
			db,
			row,
			claimId,
			receipt.status === "known" ? null : receiptUnknown,
		);
	}

	return {
		acceptObservation,
		finishReceipt,
		pendingParkedReceipt,
		recoverParked,
		retryReceipt,
	};
}
