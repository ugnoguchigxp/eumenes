import type { Database } from "bun:sqlite";
import { estimateTextTokens } from "../../../infrastructure/context-budget";
import { touchesSuppressedTerm } from "../../memory";
import type { PlanItem } from "../../continuity";
import type { DialogueDeps } from "./context";
import { lineText } from "./input-text";

/** The plans may take this many tokens of `## State`. */
export const PLAN_TOKENS = 150;
/**
 * The registered goals are what the agent works toward: every slot (ten at most) is shown, each goal's words cut to
 * this many characters (the whole of it is read with `memory`, `goal.action: list`). The user's decision,
 * 2026-11-29: the goals belong in the context
 * (spec/.archived/goal-memory-tool-integration-design-2026-11-29.md, section 2.4).
 */
export const GOAL_LINE_CHARS = 100;

/**
 * The topic words the user asked not to be brought up. None without memory (nothing can have been asked); null when
 * memory cannot say: the fields are then not shown (a topic that may be one to leave out is not brought up).
 */
export function suppressedTerms(
	deps: DialogueDeps,
	tx: Database,
): string[] | null {
	if (!deps.memory) return [];
	try {
		return deps.memory.suppressionsInTransaction(tx).terms;
	} catch {
		return null;
	}
}

/** The head of a goal's words, by characters (a surrogate pair is never split). */
function headOf(text: string) {
	const chars = [...text];
	return chars.length > GOAL_LINE_CHARS
		? `${chars.slice(0, GOAL_LINE_CHARS - 1).join("")}…`
		: text;
}

function planLine(plan: PlanItem, index: number): string {
	return `- p${index + 1} ${planText(plan)}${planNotes(plan)}`;
}

/** The one-line words of a plan. */
export const planText = (plan: PlanItem) => lineText(plan.text);

/** `（2026-11-25、確認待ち）`: the plan's date and whether it waits for the user's word; empty with neither. */
export function planNotes(plan: PlanItem): string {
	const notes = [
		plan.dueAt,
		plan.state === "awaiting_confirmation" ? "確認待ち" : null,
	].filter((note): note is string => !!note);
	return notes.length ? `（${notes.join("、")}）` : "";
}

/**
 * The plans with a date (L3: open or waiting for the user's word) and the goals in the agenda's slots, as `## State`
 * shows them (the redesign, section 7.1): the soonest plans first, cut at `PLAN_TOKENS`, then every goal in slot
 * order. The continuity leaves out a plan that rests on a forgotten or excluded source, the
 * agency a goal; one that names a topic the user asked not to be brought up is left out here. `planIds` are the plans
 * the lines show.
 */
export function planGoalFields(
	deps: DialogueDeps,
	tx: Database,
): { lines: string[]; planIds: string[] } {
	const terms = suppressedTerms(deps, tx);
	if (terms === null) return { lines: [], planIds: [] };
	const allowed = (text: string) => !touchesSuppressedTerm(terms, text);
	const plans = deps.continuity.plans
		.listInTransaction(tx, { kinds: ["plan", "intent"] })
		.filter((plan) => allowed(plan.text));
	const planLines = plans.map(planLine);
	const goals = (deps.agency?.goalSlotsInTransaction?.(tx) ?? [])
		.filter((goal) => allowed(goal.text))
		.map(
			(goal) =>
				`- 枠${goal.slot} ${headOf(lineText(goal.text))}（${lineText(goal.state)}）`,
		);
	const tokens = (lines: readonly string[]) =>
		estimateTextTokens(lines.join("\n"));
	const planKept: string[] = [];
	for (const line of planLines) {
		if (tokens(["予定:", ...planKept, line]) > PLAN_TOKENS) break;
		planKept.push(line);
	}
	const planField = planKept.length ? ["予定:", ...planKept] : [];
	return {
		lines: [...planField, ...(goals.length ? ["目標:", ...goals] : [])],
		planIds: plans.slice(0, planKept.length).map((plan) => plan.id),
	};
}

/** The lines of `planGoalFields`, for `## State`. */
export const planGoalLines = (deps: DialogueDeps, tx: Database): string[] =>
	planGoalFields(deps, tx).lines;
