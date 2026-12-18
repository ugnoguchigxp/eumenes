import { z } from "zod";

export const initiativeTargetSchema = z.discriminatedUnion("scope", [
	z.strictObject({ scope: z.literal("profile") }),
	z.strictObject({
		scope: z.literal("conversation"),
		id: z.string().trim().min(1).max(512),
	}),
	z.strictObject({
		scope: z.literal("interest"),
		id: z.string().trim().min(1).max(160),
	}),
]);
const kind = z.enum(["all", "speech", "experience"]);
const ms = z.number().int().min(0).max(8640000000000000);
export const initiativeControlSchema = z
	.strictObject({
		target: initiativeTargetSchema,
		kind,
		expectedRevision: z.number().int().nonnegative(),
		operationId: z.string().uuid(),
		action: z.discriminatedUnion("type", [
			z.strictObject({ type: z.literal("stop"), untilMs: ms.nullable() }),
			z.strictObject({ type: z.literal("release") }),
		]),
	})
	.refine((v) => v.target.scope !== "interest" || v.kind === "experience");
export type InitiativeOperation = z.infer<typeof initiativeControlSchema>;
export type InitiativeTarget = z.infer<typeof initiativeTargetSchema>;

export const initiativeRuleSchema = z.strictObject({
	target: initiativeTargetSchema,
	kind,
	revision: z.number().int().positive(),
	sinceMs: ms,
	untilMs: ms.nullable(),
	stopped: z.boolean(),
});
export type InitiativeRule = z.infer<typeof initiativeRuleSchema>;
export const initiativeStateSchema = z.strictObject({
	version: z.string(),
	rules: z.array(initiativeRuleSchema),
	all: z.boolean(),
	speech: z.boolean(),
	experience: z.boolean(),
	available: z.boolean(),
	nextAt: ms.nullable(),
});
export type InitiativeState = z.infer<typeof initiativeStateSchema>;
export const initiativeOutcomeSchema = z.discriminatedUnion("status", [
	z.strictObject({ status: z.literal("saved"), rule: initiativeRuleSchema }),
	z.strictObject({ status: z.enum(["conflict", "invalid", "unavailable"]) }),
]);
export type InitiativeOutcome = z.infer<typeof initiativeOutcomeSchema>;
