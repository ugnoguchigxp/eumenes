import type { GoalQuestion } from "eumenes-agency/agenda/runtime";

/**
 * One autonomous run (from registration, an update or an answer of the owner, until done, a question or this
 * bound) thinks at most this many rounds, failed ones included; its session (the `goal-pursuit` plan) allows
 * as many. Then the goal records why it is waiting.
 */
export const THOUGHT_LIMIT = 4;
export const thoughtLimitReached = "goal_thought_limit_reached";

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
