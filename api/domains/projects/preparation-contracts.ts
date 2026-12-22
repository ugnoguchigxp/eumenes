import { z } from "zod";

export const projectAssignee = z.enum(["claude-code", "codex-cli"]);
export const planGoal = z.enum(["prepare", "plan", "implementation"]);
export const planningChoice = z.strictObject({
	goal: planGoal,
	assignee: projectAssignee.nullable(),
	externalResearch: z.enum(["when_needed", "local_only"]).optional(),
});
export type PlanningChoice = z.infer<typeof planningChoice>;
export const defaultPlanning: PlanningChoice = {
	goal: "implementation",
	assignee: null,
};
export const preparedReference = z.strictObject({
	id: z.uuid(),
	digest: z.string().regex(/^[a-f0-9]{64}$/),
	goal: planGoal,
	assignee: projectAssignee,
	sessionRef: z.uuid(),
	expiresAt: z.int().positive(),
	contactGeneration: z.int().nonnegative(),
});

export const preparationRole = z.enum([
	"internal",
	"evaluation",
	"external",
	"design",
	"planner",
]);
export type PreparationRole = z.infer<typeof preparationRole>;
export const projectPreparationProgress = z.strictObject({
	jobId: z.uuid(),
	status: z.enum([
		"queued",
		"running",
		"completed",
		"cancelled",
		"failed",
		"interrupted",
	]),
	goal: planGoal,
	assignee: projectAssignee.nullable(),
	reason: z.string().nullable(),
	revision: z.int().nonnegative(),
	preparationId: z.uuid().nullable(),
	versionId: z.uuid().nullable(),
	steps: z.array(
		z.strictObject({
			id: z.uuid(),
			role: preparationRole,
			status: z.enum([
				"running",
				"completed",
				"skipped",
				"reused",
				"failed",
				"interrupted",
			]),
			reason: z.string().nullable(),
		}),
	),
});
export type ProjectPreparationProgress = z.infer<
	typeof projectPreparationProgress
>;
