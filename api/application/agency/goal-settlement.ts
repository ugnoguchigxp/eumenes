import { goalBudgetHold, reserveGoalAction } from "./goal-budget";
import type { Database } from "bun:sqlite";
import type { GoalAttempt, GoalProgress } from "eumenes-agency/agenda/runtime";

import { goalPollMs, goalSlotBusy } from "./goal-receipts";
import {
	goalAccess,
	goalProgressKey,
	goalEditAvailabilityWatch,
} from "./goal-progress-context";
import {
	cycleOf,
	budgetOf,
	withCycle,
	type GoalCycle,
} from "./goal-deliberation";

import {
	askForGoalWork,
	clearProposedWork,
	workDecision,
	workBasis,
	unchangedWork,
	workAdmission,
	repeatedWork,
	workDeclined,
} from "./goal-work-confirmation";
import { withGoalProof, type GoalProof } from "./goal-adoption";
import type { GoalProgressPorts } from "./goal-progress";
import type { Prepared, Result, GoalAdvanceOps } from "./goal-advance-handler";
export function settleGoalDecision(
	ports: GoalProgressPorts,
	ops: Pick<
		GoalAdvanceOps,
		"snapshot" | "advance" | "problem" | "now" | "slotTurn" | "submit"
	>,
	db: Database,
	row: GoalProgress,
	jobId: string,
	input: Extract<Prepared, { kind: "decide" }>,
	result: Extract<Result, { kind: "decide" }>,
	proof?: GoalProof,
) {
	const { goals } = ports;
	const { snapshot, advance, problem, now, slotTurn, submit } = ops;
	const access = goalAccess(row);
	const current = snapshot(db, row);
	if (
		!current ||
		current.context.contextId !== input.snapshot.context.contextId
	) {
		// The step and its unadopted session are both stale.
		advance(
			db,
			row,
			(latest) => ({
				phase: "ready",
				state: latest.state,
			}),
			jobId,
		);
		return "stale";
	}
	const deliberation = result.deliberation;
	const adoptedThought = deliberation.thought && {
		...deliberation.thought,
		revision: row.goalRevision,
	};
	if (deliberation.kind === "pause") {
		problem(
			db,
			row,
			deliberation.reason,
			jobId,
			adoptedThought && deliberation.reason === "goal_wait_recheck"
				? { ...deliberation.cycle, adoptedThought }
				: deliberation.cycle,
			adoptedThought && deliberation.reason === "goal_wait_recheck"
				? proof
				: undefined,
		);
		return "applied";
	}
	const step = deliberation.step;
	const capability =
		step.kind === "act" &&
		current.capabilities.find(({ ref }) => ref === step.capabilityRef);
	const basis =
		step.kind === "act" &&
		capability &&
		workBasis(row, current, step, capability);
	if (basis && unchangedWork(cycleOf(row), basis)) {
		problem(db, row, repeatedWork, jobId, budgetOf(deliberation.cycle ?? {}));
		return "applied";
	}
	if (step.kind === "act" && capability) {
		const decisionFor = (item: typeof capability) =>
			workDecision(row, item, (ref) => ports.sourcesCurrent(db, row, [ref]));
		const decision = decisionFor(capability);
		if (decision === "decline") {
			problem(db, row, workDeclined, jobId, deliberation.cycle);
			return "applied";
		}
		if (ports.workMode?.(db) === "confirm") {
			const needsConfirmation = (item: typeof capability) =>
				goals.goalPermitInTransaction(db, access, row, item.permitId)?.scope
					.basis.kind === "policy" && !decisionFor(item);
			if (needsConfirmation(capability)) {
				const question = input.resume
					? null
					: askForGoalWork(
							current,
							step,
							capability,
							current.capabilities.filter(needsConfirmation),
						);
				advance(
					db,
					row,
					(latest) => ({
						phase: "needs_user",
						dueAtMs: null,
						state: {
							...withCycle(withGoalProof(latest.state, proof), {
								...cycleOf(latest),
								...deliberation.cycle,
								...(adoptedThought && { adoptedThought }),
								pending: null,
								pendingThought: null,
							}),
							next: null,
							problem: null,
							watch: null,
							questions: question
								? [...latest.state.questions, question]
								: latest.state.questions,
						},
					}),
					jobId,
				);
				return "applied";
			}
		}
	}
	const watch =
		step.kind === "wait" &&
		current.watches.find(({ ref }) => ref === step.watchRef);
	const retryWhileAsking =
		step.kind === "ask"
			? current.watches.find(({ ref }) => ref === goalEditAvailabilityWatch)
			: undefined;
	const independent =
		step.kind === "ask"
			? current.context.criteria.filter(
					({ id, status }) =>
						status === "open" && !step.criterionIds.includes(id),
				)
			: [];
	const key = goalProgressKey(row);
	const limits = ports.actionLimits?.(db, row);
	let denied: string | undefined;
	const accepted =
		step.kind === "act" && !slotTurn(db, row)
			? ({ status: "busy" } as const)
			: goals.applyDecisionInTransaction(db, access, key, step, {
					nowMs: now(),
					contextId: current.context.contextId,
					current: () => true,
					...(capability && { act: workAdmission(capability) }),
					...(limits
						? {
								reserve: (tx: Database, attempt: GoalAttempt) => {
									const claim = reserveGoalAction(
										tx,
										ports,
										row,
										attempt,
										limits,
										now(),
									);
									if (!claim.basis) {
										denied = claim.reason;
										return false;
									}
									return claim.basis;
								},
							}
						: {}),
					...(watch ? { watch } : {}),
					...(retryWhileAsking ? { retryWhileAsking } : {}),
					...(step.kind === "ask" && {
						questionSources: current.input.sources,
					}),
					...(current.context.configuration && {
						configurationRef: current.context.configuration.ref,
					}),
					canProceedWhileAsking: independent.some(
						({ id }) =>
							current.capabilities.length > 0 ||
							current.context.checks.some(({ criterionIds }) =>
								criterionIds.includes(id),
							),
					),
				});
	if (accepted.status === "applied") {
		// The rest of the chosen method waits for this step's result; a stop count starts again.
		const cycle: GoalCycle = {
			...cycleOf(row),
			...deliberation.cycle,
			...(adoptedThought && { adoptedThought }),
			pending: null,
			pendingThought: null,
			...basis,
			parks: 0,
		};
		const kept = goals.transitionProgressInTransaction(
			db,
			access,
			accepted.progress,
			accepted.progress.progressVersion,
			(latest) => ({
				phase: latest.phase,
				dueAtMs: latest.dueAtMs,
				state: withCycle(
					{
						...withGoalProof(latest.state, proof),
						...(input.resume && {
							questions: clearProposedWork(
								latest,
								input.resume.ref,
								"保存済みの作業を受け付けた。",
							),
						}),
					},
					cycle,
				),
			}),
		);
		if (!kept) throw new Error("goal_adoption_conflict");
		submit(db, kept, jobId);
	} else if (accepted.status === "busy" || denied === "busy")
		advance(
			db,
			row,
			(latest) => ({
				phase: "waiting",
				dueAtMs: now() + goalPollMs,
				state: {
					...withCycle(withGoalProof(latest.state, proof), {
						...cycleOf(latest),
						...deliberation.cycle,
						...(adoptedThought && { adoptedThought }),
						pending: deliberation.planned,
						pendingThought: deliberation.thought ?? null,
					}),
					next: step,
					problem: goalSlotBusy,
				},
			}),
			jobId,
		);
	else if (accepted.status !== "replayed")
		problem(
			db,
			row,
			denied
				? goalBudgetHold + "_" + denied
				: "goal_decision_" + accepted.status,
			jobId,
			deliberation.cycle && budgetOf(deliberation.cycle),
		);
	return "applied";
}
