import type { Database } from "bun:sqlite";
import type {
	GoalAttempt,
	GoalProgress,
	GoalStore,
} from "eumenes-agency/agenda/runtime";
import {
	createLedger,
	type LlmPort as ThoughtPlanLlm,
} from "eumenes-thought-plan";
import { z } from "zod";
import type { HandlerDefinition } from "../../domains/queue";
import { getLogger } from "../../infrastructure/logger";
import {
	continueAfterDesignFailure,
	invalidGoalCriterionQuote,
	type AdvanceGoalProgress,
	type Designed,
	type GoalDesignPreparation,
} from "./goal-design-documents";
import { goalTerminal, goalPollMs, goalSlotBusy } from "./goal-receipts";
import {
	goalAccess,
	goalProgressKey,
	goalEditAvailabilityWatch,
	type prepareGoalSnapshot,
} from "./goal-progress-context";
import {
	cycleOf,
	deliberateGoal,
	answeredRefs,
	budgetOf,
	stepOffered,
	withCycle,
	type Deliberation,
	type GoalCycle,
} from "./goal-deliberation";
import { thoughtCounted } from "./goal-thought-budget";
import {
	askForGoalWork,
	clearProposedWork,
	pendingWorkQuestion,
	rebindProposedWork,
	workDecision,
	workBasis,
	unchangedWork,
	workAdmission,
	repeatedWork,
	workDeclined,
} from "./goal-work-confirmation";
import {
	beginGoalAdoption,
	saveGoalProof,
	withGoalProof,
	type GoalAdoption,
	type GoalProof,
} from "./goal-adoption";
import type { GoalProgressPorts } from "./goal-progress";

const log = getLogger("agency");

export const GOAL_ADVANCE_KIND = "agency.goal.advance";
const payloadSchema = z.strictObject({
	principal: z.string().min(1),
	goalId: z.string().min(1),
	goalRevision: z.number().int().positive(),
	progressVersion: z.number().int().positive(),
});
export type Payload = z.infer<typeof payloadSchema>;
type Snapshot = ReturnType<typeof prepareGoalSnapshot>;
type VerifyInput = Parameters<GoalStore["recordGoalChecksInTransaction"]>[3];
export type CheckOutcome = VerifyInput["checks"];
type ReboundWork = Extract<
	ReturnType<typeof rebindProposedWork>,
	{ kind: "bound" }
>;
type WorkConfirmation = {
	kind: "work_confirmation";
	ref: string;
	disposition: "discard" | "needs_user" | "unavailable";
};
type Prepared = { adoption?: GoalAdoption } & (
	| {
			kind: "decide";
			snapshot: Snapshot;
			cycle: GoalCycle;
			verificationFailed: boolean;
			answered: readonly string[];
			resume?: { ref: string; step: ReboundWork["step"] };
	  }
	| WorkConfirmation
	| { kind: "deferred"; untilMs: number }
	| { kind: "design"; preparation: GoalDesignPreparation }
	| {
			kind: "verify";
			verify: NonNullable<ReturnType<NonNullable<GoalProgressPorts["verify"]>>>;
	  }
	| { kind: "receipt" | "wake" | "unavailable" | "suspended" | "recheck" }
);
type Result =
	| { kind: "decide"; deliberation: Deliberation }
	| WorkConfirmation
	| { kind: "deferred"; untilMs: number }
	| { kind: "design"; designed: Designed }
	| { kind: "verify"; checks: CheckOutcome }
	| { kind: "receipt" | "wake" | "unavailable" | "suspended" | "recheck" };

type GoalAdvanceOps = {
	advance: AdvanceGoalProgress;
	claimRow: (db: Database, key: Payload, jobId: string) => GoalProgress | null;
	finishReceipt: (db: Database, row: GoalProgress, jobId: string) => void;
	pendingParkedReceipt: (db: Database, row: GoalProgress) => GoalAttempt | null;
	now: () => number;
	problem: (
		db: Database,
		row: GoalProgress,
		note: string,
		jobId: string,
		cycle?: Partial<GoalCycle>,
		proof?: GoalProof,
	) => void;
	retryReceipt: (db: Database, row: GoalProgress, jobId: string) => void;
	scopeAllowed: (db: Database, row: GoalProgress) => boolean;
	snapshot: (db: Database, row: GoalProgress) => Snapshot | undefined;
	stopped: (db: Database, row: GoalProgress) => boolean;
	slotTurn: (db: Database, row: GoalProgress) => boolean;
	submit: (db: Database, row: GoalProgress, jobId?: string) => void;
	wake: () => void;
};

function prepareConfirmedWork(
	ports: GoalProgressPorts,
	snapshot: GoalAdvanceOps["snapshot"],
	db: Database,
	row: GoalProgress,
): Prepared | null {
	const question = pendingWorkQuestion(row);
	if (!question) return null;
	const confirmation = (
		disposition: WorkConfirmation["disposition"],
	): WorkConfirmation => ({
		kind: "work_confirmation",
		ref: question.ref,
		disposition,
	});
	const current = snapshot(db, row);
	const bound = current && rebindProposedWork(question, current);
	if (
		!current ||
		!bound ||
		bound.kind === "stale" ||
		!ports.sourcesCurrent(db, row, question.inputSources ?? []) ||
		(question.answeredBy !== undefined &&
			!ports.sourcesCurrent(db, row, [question.answeredBy]))
	)
		return confirmation("discard");
	if (!question.answeredBy && ports.workMode?.(db) === "confirm")
		return confirmation("needs_user");
	if (bound.kind === "unavailable") return confirmation("unavailable");
	if (!stepOffered(current.context, bound.step)) return confirmation("discard");
	return {
		kind: "decide",
		snapshot: current,
		cycle: cycleOf(row),
		verificationFailed: false,
		answered: answeredRefs(row),
		resume: { ref: question.ref, step: bound.step },
	};
}

function prepareGoalAdvance(
	ports: GoalProgressPorts,
	ops: Pick<
		GoalAdvanceOps,
		| "claimRow"
		| "pendingParkedReceipt"
		| "stopped"
		| "scopeAllowed"
		| "snapshot"
	>,
	db: Database,
	claim: Parameters<
		HandlerDefinition<Payload, Prepared, Result>["prepareInTransaction"]
	>[1],
): ReturnType<
	HandlerDefinition<Payload, Prepared, Result>["prepareInTransaction"]
> {
	const { claimRow, pendingParkedReceipt, stopped, scopeAllowed, snapshot } =
		ops;
	const { goals } = ports;
	const row = claimRow(db, claim.payload, claim.jobId);
	if (!row) return { status: "stale", reason: "goal_snapshot_old" };
	if (
		(row.currentWorkId &&
			(goalTerminal(row) ||
				row.phase === "dispatch" ||
				row.phase === "observing")) ||
		pendingParkedReceipt(db, row)
	)
		return { status: "ready", input: { kind: "receipt" } };
	if (stopped(db, row))
		return { status: "ready", input: { kind: "suspended" } };
	if (!scopeAllowed(db, row)) {
		goals.clearGoalJobInTransaction(db, row, claim.jobId);
		return { status: "stale", reason: "goal_scope_inactive" };
	}
	if (row.phase === "waiting")
		return { status: "ready", input: { kind: "wake" } };
	const stale = ports.staleVerificationEvidence?.(db, row);
	if (stale?.size) return { status: "ready", input: { kind: "recheck" } };
	if (row.phase === "verifying") {
		const verify = ports.verify?.(db, row);
		return {
			status: "ready",
			input: verify
				? {
						kind: "verify",
						verify,
						adoption: beginGoalAdoption(
							db,
							ports,
							row,
							claim,
							"verify",
							row.state.sourceRef ? [row.state.sourceRef] : [],
						),
					}
				: { kind: "unavailable" },
		};
	}
	if (row.phase !== "ready")
		return { status: "stale", reason: "goal_not_ready" };
	const confirmed = prepareConfirmedWork(ports, snapshot, db, row);
	if (confirmed) return { status: "ready", input: confirmed };
	// Thinking (a design or a turn) waits for the host to be idle; what was already decided is not thinking.
	const idleAt = ports.idleUntil?.() ?? null;
	if (idleAt !== null && !cycleOf(row).pending)
		return { status: "ready", input: { kind: "deferred", untilMs: idleAt } };
	if (!row.state.design) {
		const preparation = ports.prepareDesign?.(db, row);
		if (preparation)
			return {
				status: "ready",
				input: {
					kind: "design",
					preparation,
					adoption: beginGoalAdoption(
						db,
						ports,
						row,
						claim,
						"design",
						preparation.sources,
					),
				},
			};
	}
	const prepared = snapshot(db, row);
	return prepared
		? {
				status: "ready",
				input: {
					kind: "decide",
					snapshot: prepared,
					adoption: beginGoalAdoption(
						db,
						ports,
						row,
						claim,
						"decide",
						prepared.input.sources,
					),
					cycle: cycleOf(row),
					verificationFailed: row.state.problem === "verification_incomplete",
					answered: answeredRefs(row),
				},
			}
		: { status: "stale", reason: "goal_not_current" };
}

/** A turn whose run reached the model is not tried again by the queue: it counts once, and the goal waits. */
const classify = (error: unknown) =>
	error instanceof Error &&
	(error.message === invalidGoalCriterionQuote || thoughtCounted(error.message))
		? ("fail" as const)
		: ("retry" as const);

export function createGoalAdvanceHandler(
	ports: GoalProgressPorts,
	ops: GoalAdvanceOps,
): HandlerDefinition<Payload, Prepared, Result> {
	const { goals } = ports;
	const {
		advance,
		claimRow,
		finishReceipt,
		pendingParkedReceipt,
		problem,
		retryReceipt,
		scopeAllowed,
		stopped,
		submit,
		wake,
	} = ops;
	return {
		kind: GOAL_ADVANCE_KIND,
		payloadVersions: [1],
		schema: payloadSchema,
		recovery: "replay_safe",
		prepareInTransaction: (db, claim) =>
			prepareGoalAdvance(ports, ops, db, claim),
		execute: (input, { signal }) => executeGoalAdvance(ports, input, signal),
		classify,
		settleInTransaction(db, claim, input, settled) {
			input?.adoption?.end(db);
			const row = claimRow(db, claim.payload, claim.jobId);
			if (!row) return "stale";
			if (settled.type === "retry") return "applied";
			// The request authority includes the running job. Check it before detaching the job.
			const proof =
				settled.type === "success" ? input?.adoption?.prepare(db) : undefined;
			goals.clearGoalJobInTransaction(db, row, claim.jobId);
			const reschedule = (dueAtMs = row.dueAtMs) =>
				advance(
					db,
					row,
					(current) => ({
						phase: current.phase,
						state: current.state,
						dueAtMs,
					}),
					claim.jobId,
				);
			if (
				proof === null ||
				(input?.kind === "design" &&
					ports.prepareDesign?.(db, row)?.inputVersion !==
						input.preparation.inputVersion)
			) {
				reschedule();
				return "stale";
			}
			if (settled.type !== "success") {
				const reason =
					settled.type === "expired"
						? "goal_decision_expired"
						: settled.errorCode;
				if (row.currentWorkId || pendingParkedReceipt(db, row))
					retryReceipt(db, row, claim.jobId);
				else if (input?.kind === "design") {
					if (!scopeAllowed(db, row)) return "stale";
					continueAfterDesignFailure(
						advance,
						db,
						row,
						reason,
						input.preparation,
						claim.jobId,
					);
				} else problem(db, row, reason, claim.jobId);
				return "applied";
			}
			const result = settled.result;
			if (result.kind === "deferred") {
				reschedule(result.untilMs);
				return "applied";
			}
			if (result.kind === "receipt") {
				finishReceipt(db, row, claim.jobId);
				return "applied";
			}
			if (result.kind === "suspended" || stopped(db, row)) {
				reschedule();
				return "applied";
			}
			if (!scopeAllowed(db, row)) return "stale";
			const access = goalAccess(row);
			if (result.kind === "recheck") {
				const stale =
					ports.staleVerificationEvidence?.(db, row) ?? new Set<string>();
				advance(
					db,
					row,
					(current) => ({
						phase: "ready",
						state: {
							...current.state,
							next: null,
							criteria: current.state.criteria.map((criterion) =>
								criterion.evidenceRefs.some((ref) => stale.has(ref))
									? {
											...criterion,
											status: "open",
											evidenceRefs: [],
										}
									: criterion,
							),
						},
					}),
					claim.jobId,
				);
			} else if (result.kind === "wake") {
				advance(
					db,
					row,
					(current) => ({
						phase: "ready",
						state: { ...current.state, watch: null, next: null },
					}),
					claim.jobId,
				);
			} else if (result.kind === "work_confirmation") {
				const { disposition, ref } = result;
				const unavailable = disposition === "unavailable";
				advance(
					db,
					row,
					(current) => ({
						phase:
							disposition === "discard"
								? "ready"
								: unavailable
									? "waiting"
									: "needs_user",
						dueAtMs: unavailable ? ops.now() + goalPollMs : null,
						state: {
							...current.state,
							next: null,
							watch: null,
							problem: unavailable
								? "承認済みの作業先が利用可能になるまで待機"
								: null,
							...(disposition === "discard" && {
								questions: clearProposedWork(
									current,
									ref,
									"着手予定の作業範囲または根拠が変わった。",
								),
							}),
						},
					}),
					claim.jobId,
				);
			} else if (result.kind === "design") {
				const designed = result.designed;
				if ("blocked" in designed) {
					continueAfterDesignFailure(
						advance,
						db,
						row,
						designed.blocked,
						input?.kind === "design" ? input.preparation : null,
						claim.jobId,
						proof,
					);
				} else {
					const saved = goals.adoptGoalCriteriaInTransaction(db, access, row, {
						...designed,
						expectedVersion: row.progressVersion,
					});
					if (saved.status === "applied") {
						const ready = saveGoalProof(db, ports, saved.progress, proof);
						ports.saveDesign?.(db, ready, designed);
						submit(db, ready, claim.jobId);
					} else problem(db, row, "goal_design_conflict", claim.jobId);
				}
			} else if (result.kind === "verify") {
				const current = (tx: Database, progress: GoalProgress) =>
					ports.verificationCurrent?.(tx, progress, result.checks) === true;
				const checked = goals.recordGoalChecksInTransaction(db, access, row, {
					expectedVersion: row.progressVersion,
					checks: result.checks,
					current,
				});
				if (!checked) {
					problem(db, row, "goal_verification_unavailable", claim.jobId);
					return "applied";
				}
				const finished = saveGoalProof(db, ports, checked, proof);
				if (
					finished.state.criteria.every(({ status }) => status === "passed")
				) {
					const complete = goals.completeInTransaction(
						db,
						access,
						claim.payload,
						{
							expectedVersion: finished.progressVersion,
							current,
							text:
								ports.report?.(finished) ??
								finished.state.criteria.map(({ text }) => text).join("\n"),
						},
					);
					if (complete.status !== "applied")
						throw new Error("goal_completion_conflict");
				} else submit(db, finished, claim.jobId);
			} else if (result.kind === "decide" && input?.kind === "decide") {
				return settleGoalDecision(
					ports,
					ops,
					db,
					row,
					claim.jobId,
					input,
					result,
					proof,
				);
			} else problem(db, row, "goal_worker_unavailable", claim.jobId);
			return "applied";
		},
		afterCommit: wake,
		cancelInTransaction(db, job) {
			goals.clearGoalJobInTransaction(db, job.payload, job.jobId);
		},
	};
}

function settleGoalDecision(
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
	const accepted =
		step.kind === "act" && !slotTurn(db, row)
			? ({ status: "busy" } as const)
			: goals.applyDecisionInTransaction(db, access, key, step, {
					nowMs: now(),
					contextId: current.context.contextId,
					current: () => true,
					...(capability && { act: workAdmission(capability) }),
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
	} else if (accepted.status === "busy")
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
			"goal_decision_" + accepted.status,
			jobId,
			deliberation.cycle && budgetOf(deliberation.cycle),
		);
	return "applied";
}

async function executeGoalAdvance(
	ports: GoalProgressPorts,
	input: Prepared,
	signal: AbortSignal,
): Promise<Result> {
	if (input.kind === "decide") {
		const deliberation: Deliberation = input.resume
			? {
					kind: "step",
					step: input.resume.step,
					planned: null,
					cycle: input.cycle,
				}
			: await (ports.deliberate ?? deliberateGoal)({
					// The same call shape; the two packages only carry their own zod type definitions.
					llm: ports.llm(
						input.snapshot.context.progressVersion,
						input.adoption,
					) as unknown as ThoughtPlanLlm,
					ledger: ports.thoughtLedger ?? createLedger(null, "off"),
					snapshot: input.snapshot,
					cycle: input.cycle,
					signal,
					verificationFailed: input.verificationFailed,
					answered: input.answered,
				});
		// One line per turn: which goal, what it concluded, nothing of the goal's text.
		log.info("agency.goal_cycle", {
			subjectId: input.snapshot.context.goal.id,
			workRevision: input.snapshot.context.progressVersion,
			decision: deliberation.kind === "step" ? deliberation.step.kind : "pause",
			...(deliberation.kind === "pause" && { reason: deliberation.reason }),
			...(deliberation.cycle?.runId && { runId: deliberation.cycle.runId }),
			// How many rounds this autonomous run has thought so far.
			count: deliberation.cycle?.thoughts ?? input.cycle.thoughts,
		});
		// A step outside what the turn was shown is never applied; the queue tries the turn again.
		if (
			deliberation.kind === "step" &&
			!stepOffered(input.snapshot.context, deliberation.step)
		)
			throw new Error("unoffered_ref");
		return { kind: "decide", deliberation };
	}
	if (input.kind === "design")
		return {
			kind: "design",
			designed: await input.preparation.run(signal, input.adoption),
		};
	if (input.kind === "verify")
		return {
			kind: "verify",
			checks: await input.verify(signal, input.adoption),
		};
	return input;
}
