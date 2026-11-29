import type { Database } from "bun:sqlite";
import type { GoalProgress } from "eumenes-agency/agenda/runtime";
import { readRunInTransaction } from "eumenes-thought-plan";
import { z } from "zod";
import { cycleOf, goalSubject, goalThoughtPlan } from "./goal-deliberation";

const judgment = z.object({
	decision: z.enum(["continue", "replan", "wait", "ask"]),
	reason: z.string().optional(),
	change: z.string().optional(),
});
const recall = z.object({
	done: z.array(z.string()),
	learned: z.array(z.string()),
	failures: z.array(z.object({ cause: z.string() })),
});
const reflection = z.object({ differed: z.string(), cause: z.string() });
const procedure = z.object({
	chosen: z.number().int().nonnegative(),
	reason: z.string(),
	candidates: z.array(
		z.object({
			approach: z.string(),
			impact: z.object({
				changes: z.enum(["none", "files", "external"]),
				reversible: z.boolean(),
				minutes: z.number().nonnegative(),
				ifFails: z.string(),
			}),
		}),
	),
});

function head(text: string, limit: number) {
	const chars = Array.from(text.trim());
	return chars.length > limit
		? `${chars.slice(0, limit - 1).join("")}…`
		: chars.join("");
}

/** The adopted round is durable even when a later round in the same ledger run closes with an error. */
export function goalDecisionSummary(
	db: Database,
	row: GoalProgress,
	revision: number,
) {
	if (row.goalRevision !== revision)
		return { lastDecision: null, nextReviewAt: null };
	const due = row.dueAtMs;
	const waiting =
		row.phase === "waiting" &&
		row.jobId !== null &&
		row.currentWorkId === null &&
		(row.state.next?.kind === "wait" ||
			row.state.watch?.ref === "configuration-or-input");
	const nextReviewAt =
		waiting && due !== null ? new Date(due).toISOString() : null;
	const selected = cycleOf(row).adoptedThought;
	const saved =
		selected?.revision === revision && readRunInTransaction(db, selected.runId);
	if (
		!saved ||
		!selected ||
		saved.run.planId !== goalThoughtPlan.id ||
		saved.run.subjectRef !== goalSubject(row.goalId)
	)
		return { lastDecision: null, nextReviewAt };
	const output = (id: string) =>
		saved.stages.findLast(
			(stage) =>
				stage.round === selected.round &&
				stage.stageId === id &&
				stage.status === "ran",
		)?.output;
	const first = selected.round === 1;
	const verdict = judgment.safeParse(output(first ? "judge" : "reflect")).data;
	if (!verdict) return { lastDecision: null, nextReviewAt };
	const recalled = first ? recall.safeParse(output("recall")).data : undefined;
	const reflected = first
		? undefined
		: reflection.safeParse(output("reflect")).data;
	const review = recalled
		? [recalled.done[0], recalled.learned[0], recalled.failures[0]?.cause]
		: [reflected?.differed, reflected?.cause];
	const planned = procedure.safeParse(output("devise")).data;
	const method = planned?.candidates[planned.chosen];
	return {
		nextReviewAt,
		lastDecision: {
			decision: verdict.decision,
			reason: head(verdict.reason ?? verdict.change ?? "", 96),
			review: review
				.filter((item): item is string => !!item)
				.map((item) => head(item, 66)),
			method:
				method && planned
					? {
							approach: head(method.approach, 96),
							reason: head(planned.reason, 66),
							impact: {
								...method.impact,
								ifFails: head(method.impact.ifFails, 66),
							},
						}
					: null,
		},
	};
}
