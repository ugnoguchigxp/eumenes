import { z } from "zod";
import { planningChoice } from "./preparation-contracts";
const ref = z.string().min(1).max(180);
const refs = z.array(ref).max(32);
const text = z.string().trim().min(1).max(4000);
export const projectGoalSelection = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("register"), evidence: text, goal: text }),
	z.strictObject({ kind: z.literal("link"), evidence: text, ref }),
]);
export type ProjectGoalSelection = z.infer<typeof projectGoalSelection>;
export type ProjectGoalCandidate = {
	ref: string;
	text: string;
	slot: number;
	busy?: true;
};
export const consultationRoute = z.strictObject({
	route: z.enum(["ordinary", "project", "clarify"]),
	consultation: z.enum(["new", "continue", "clarify"]),
	targetRefs: refs,
});
// Internal representation after resolving the model's single destination.
export type ConsultationRoute = z.infer<typeof consultationRoute> & {
	selectionOnly?: true;
	targetEvidence?: string;
	progressOnly?: true;
};
export const consultationReply = z.strictObject({
	kind: z.enum(["explain", "propose", "ask", "wait", "finish"]),
	text,
	basis: refs,
	goalRef: ref.nullable(),
	options: z.array(z.strictObject({ text, conditions: refs })).max(8),
	recommended: z.int().min(1).max(8).nullable(),
	question: text.nullable(),
	reconsiderWhen: text.nullable(),
	show: ref.nullable(),
	updates: z
		.array(
			z.strictObject({
				kind: z.enum([
					"goal",
					"observation",
					"decision",
					"defer",
					"constraint",
					"assumption",
				]),
				excerpt: text,
				replaces: refs,
				conditions: refs,
			}),
		)
		.max(12),
});
export const consultationChange = z.strictObject({
	actionRef: ref,
	planning: planningChoice
		.extend({
			evidence: z
				.strictObject({
					goal: text.nullable(),
					assignee: text.nullable(),
					externalResearch: text.nullable(),
				})
				.optional(),
		})
		.optional(),
	registeredGoal: projectGoalSelection.optional(),
	instruction: z
		.string()
		.min(1)
		.max(4000)
		.refine((t) => !!t.trim())
		.describe(
			"今回、本人がこの操作を求めた箇所の原文。候補への評価や好みは根拠にできません。",
		),
	inputRef: ref,
	targetRef: ref,
	optionRefs: refs,
	excerpts: z.array(text).max(16),
	replace: refs,
	folderRef: ref.nullable(),
	delegations: refs,
	delegationRanges: z
		.array(
			z.strictObject({
				id: ref,
				start: z.int().nonnegative(),
				length: z.int().positive(),
			}),
		)
		.max(20)
		.optional(),
	question: text.nullable(),
});
export const consultationDecision = z.union([
	consultationReply,
	consultationChange,
]);
export type ConsultationDecision = z.infer<typeof consultationDecision>;
export const consultationOperations = {
	save: "projects.save",
	plan: "projects.compose",
	revise: "projects.revise",
	link: "projects.link",
	present: "projects.present",
	move: "projects.contact",
	approve: "projects.decide",
	hold: "projects.decide",
	decline: "projects.decide",
	answer: "projects.answer",
	cancel: "projects.cancel",
} as const;
export type ConsultationAction = keyof typeof consultationOperations;
export type ConsultationScreen = {
	sessionId: string;
	sequence: number;
	phase: string;
	selection?: string;
	focus?: string;
	contentRevision?: number;
};
export type ConsultationOrigin = {
	owner: string;
	conversationId: string;
	intakeId: string;
	generation?: number;
	publication: string;
	screen?: ConsultationScreen;
	conversationEntry?: true;
	voice?: string;
};
export type ConsultationGate = {
	goals?(origin: ConsultationOrigin): ProjectGoalCandidate[] | undefined;
	bindGoal?(
		db: import("bun:sqlite").Database,
		origin: ConsultationOrigin,
	): import("./consultations").BindConsultationGoal | undefined;
	artifact(db: import("bun:sqlite").Database): string | undefined;
	publication(db: import("bun:sqlite").Database): string | null;
	screen(
		conversationId: string,
		sessionId: string,
	): ConsultationScreen | undefined;
	invoke<T>(
		db: import("bun:sqlite").Database,
		origin: ConsultationOrigin,
		operation: string,
		perform: () => T,
	): T;
};
