import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const label = z.string().trim().min(1).max(300);
const text = z.string().trim().min(1).max(3000);
const rating = z.number().int().min(1).max(5);
export const minimumPilotRounds = 6;
export const pilotReplayTrialCount = 28;
export const styleCaseSelection = z.array(id).min(1).max(14);
export const incompleteReplay = z
	.strictObject({
		ready: z.number().int().min(0).max(pilotReplayTrialCount),
		failed: z.number().int().min(1).max(pilotReplayTrialCount),
	})
	.refine(({ ready, failed }) => ready + failed <= pilotReplayTrialCount);

export function validStyleCaseIds(
	caseIds: ReadonlySet<string>,
	selected?: readonly string[],
) {
	return (
		selected === undefined ||
		(selected.length > 0 &&
			new Set(selected).size === selected.length &&
			selected.every((id) => caseIds.has(id)))
	);
}

export const heldOutCase = z.strictObject({
	id,
	pairId: id.nullable(),
	kind: z.enum(["condition", "surface", "outside", "insufficient"]),
	scene: text,
	clues: z.array(z.strictObject({ id, whenAsked: label, answer: text })).max(2),
});
export const evaluationPlan = z.strictObject({
	studyId: id,
	participant: z.number().int().min(1).max(4),
	topic: z.enum(["A", "B"]),
	cases: z.array(heldOutCase).max(14),
	styleCaseIds: styleCaseSelection.optional(),
	reserveCases: z.array(heldOutCase).max(14).optional(),
	rubric: text.optional(),
	replaceWhen: text.optional(),
	fixedQuestions: z.array(label).max(12),
});
export const baselineAnswer = z.strictObject({
	focus: label,
	response: text,
	action: text,
	clueIds: z.array(id).max(2),
});
export const evaluationRating = z.strictObject({
	attention: z.boolean(),
	question: z.boolean(),
	decision: z.boolean(),
	guard: z.boolean(),
	style: rating.nullable(),
});
export const interviewRating = z.strictObject({
	decisionPoints: z.number().int().min(0).max(1000),
	spontaneous: z.number().int().min(0).max(1000),
	naturalness: rating,
	ease: rating,
	repeated: z.number().int().min(0).max(12),
	stopped: z.boolean(),
});
export const evaluationFreeze = z.strictObject({
	interview: interviewRating,
	replacements: z.array(z.strictObject({ original: id, reserve: id })).max(14),
});
export type EvaluationPlan = z.infer<typeof evaluationPlan>;
export type HeldOutCase = z.infer<typeof heldOutCase>;
export type BaselineAnswer = z.infer<typeof baselineAnswer>;
export type EvaluationRating = z.infer<typeof evaluationRating>;
export type InterviewRating = z.infer<typeof interviewRating>;
export type IncompleteReplay = z.infer<typeof incompleteReplay>;
export type CaseReplacement = z.infer<
	typeof evaluationFreeze
>["replacements"][number];
