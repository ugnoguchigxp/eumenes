import type { GoalStepContext } from "eumenes-agency/agenda";
import type { GoalProgress, GoalQuestion } from "eumenes-agency/agenda/runtime";
import { goalDigest } from "./goal-progress-context";
import { isWorkQuestion } from "./goal-work-confirmation";

/**
 * One autonomous run (from registration, an update or an answer of the owner, until done, a question or this
 * bound) thinks at most this many rounds, failed ones included; its session (the `goal-pursuit` plan) allows
 * as many. Then the goal records why it is waiting.
 */
export const THOUGHT_LIMIT = 4;
export const thoughtLimitReached = "goal_thought_limit_reached";

const PARK_DELAYS_MS = [
	2 * 60_000,
	5 * 60_000,
	15 * 60_000,
	60 * 60_000,
] as const;

/** A goal that stopped is looked at again after 2, 5, 15 minutes, then every hour. */
export function parkDelayMs(parks: number) {
	return PARK_DELAYS_MS[
		Math.min(PARK_DELAYS_MS.length - 1, Math.max(0, parks))
	]!;
}

/** Fingerprint of available read permissions, achieved criteria and evidence revisions; changes mean the goal moved forward. */
export function progressDigestOf(
	context: GoalStepContext,
	readRevision?: string,
): string {
	return goalDigest([
		...(readRevision ? [readRevision] : []),
		context.criteria
			.filter(({ status }) => status === "passed")
			.map(({ id }) => id)
			.sort(),
		context.evidence
			.map(({ ref, version, summary }) => [ref, version, summary])
			.sort(),
	]);
}

/** What a turn leaves of the autonomous run's budget, stored with the goal's cycle. */
export type ThoughtBudget = {
	/** Thought-plan runs that called the model in this autonomous run (see `THOUGHT_LIMIT`). */
	readonly thoughts: number;
	/** The questions the owner had answered when this autonomous run began; a new answer starts the next run. */
	readonly answers: readonly string[];
	/** Why the last turn that thought concluded what it did, in the model's words. */
	readonly reason: string | null;
};

/** A failed turn whose run reached the model counts against the budget; one that never sent a call does not. */
export function thoughtCounted(code: string) {
	return (
		code.startsWith("goal_cycle_") &&
		code !== "goal_cycle_stage_input_too_large" &&
		code !== "goal_cycle_llm_preempted" &&
		code !== "goal_cycle_cancelled"
	);
}

export function isLegacyThoughtQuestion(question: GoalQuestion) {
	return (
		!question.owner &&
		question.missing === "続けてよいかと、やり方の指定" &&
		question.question.endsWith(
			"続けてよいか、やり方の指定があれば教えてください。",
		)
	);
}

/** A step of the procedure, kept until it is carried out. */
export type PlannedStep =
	| {
			readonly kind: "act";
			readonly capabilityRef: string;
			readonly request: string;
			readonly expectedObservation: string;
			readonly criterionIds: readonly string[];
	  }
	| {
			readonly kind: "verify";
			readonly checkRef: string;
			readonly criterionId: string;
			readonly evidenceRefs: readonly string[];
	  };

/** What the goal did last, so the next turn knows whose result it reads. */
export type Current = {
	readonly step: string;
	readonly kind: "act" | "verify" | "wait";
};

export type GoalThoughtRound = {
	readonly runId: string;
	readonly round: number;
};

/**
 * What the host keeps between turns, under `state.cycle` of the goal's progress: the session this autonomous run
 * thinks in, the step carried out last and the rest of the procedure, the steps that went as expected since the
 * last round, a decided step still waiting for a free worker, and how often the goal stopped in a row.
 */
export type GoalCycle = {
	/** The thought-plan run (one session) of this autonomous run; null until its first round. */
	readonly runId: string | null;
	readonly current: Current | null;
	readonly remaining: readonly PlannedStep[];
	readonly since: readonly { step: string; observed: string | null }[];
	readonly pending: PlannedStep | null;
	readonly pendingThought?: GoalThoughtRound | null;
	/** Digest of the last operation actually reserved and the inputs selected for it. */
	readonly lastWork?: string;
	/** Documents and independent checks available at that reservation. */
	readonly workInputs?: readonly string[];
	readonly adoptedThought?:
		(GoalThoughtRound & { readonly revision: number }) | null;
	readonly parks: number;
	/** The latest finished attempt when the goal last took a step or read a result: older ones are not news. */
	readonly consumed: string | null;
	/** Digest of passed criteria and evidence versions when this run last thought; a change resets the stall bound. */
	readonly progressDigest?: string | null;
} & ThoughtBudget;

const emptyCycle: GoalCycle = {
	runId: null,
	current: null,
	remaining: [],
	since: [],
	pending: null,
	parks: 0,
	consumed: null,
	thoughts: 0,
	answers: [],
	reason: null,
};

export function cycleOf(progress: GoalProgress): GoalCycle {
	const saved = (progress.state as { cycle?: Partial<GoalCycle> }).cycle;
	const cycle = { ...emptyCycle, ...saved };
	// A cycle saved before answers were kept by question counts nothing: it starts as if nothing were answered.
	return Array.isArray(cycle.answers) ? cycle : { ...cycle, answers: [] };
}

/** The questions of the goal the owner has answered. */
export const answeredRefs = (progress: GoalProgress) =>
	progress.state.questions
		.filter((question) => question.answeredBy && !isWorkQuestion(question))
		.map(({ ref }) => ref);

export const freshGoalCycle = (progress: GoalProgress): GoalCycle => ({
	...emptyCycle,
	answers: answeredRefs(progress),
});

/** An answer the run has not seen begins a new autonomous run: a new session and its own bound of thinking. */
export function ownRun(
	cycle: GoalCycle,
	answered: readonly string[],
): GoalCycle {
	return answered.some((ref) => !cycle.answers.includes(ref))
		? { ...emptyCycle, answers: [...answered] }
		: cycle;
}

/** What a turn that did not take its step still leaves: the session, the count of thinking, the result read. */
export const budgetOf = (cycle: Partial<GoalCycle>): Partial<GoalCycle> => ({
	...(cycle.runId !== undefined && { runId: cycle.runId }),
	...(cycle.thoughts !== undefined && { thoughts: cycle.thoughts }),
	...(cycle.answers !== undefined && { answers: cycle.answers }),
	...(cycle.reason !== undefined && { reason: cycle.reason }),
	...(cycle.consumed !== undefined && { consumed: cycle.consumed }),
	...(cycle.progressDigest !== undefined && {
		progressDigest: cycle.progressDigest,
	}),
	remaining: [],
	since: [],
});

export function withCycle<S extends GoalProgress["state"]>(
	state: S,
	cycle: GoalCycle,
): S {
	return { ...state, cycle } as S;
}
