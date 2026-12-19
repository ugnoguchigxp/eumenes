import { z } from "zod";
import { dateTimeWithOffset } from "../../../infrastructure/iso-date-time";

/**
 * An operation on the registered goals (the agenda's ten slots), decoded from the `memory` tool
 * (spec/.archived/goal-memory-tool-integration-design-2026-11-29.md). The agent names a slot and, for a design it was
 * shown, the design note: the host resolves the goal's id, its revision and the design's digest, so none of them is
 * copied by the model. The agency's host applies it; a conversation without one refuses it.
 */
export const GOAL_ACTIONS = [
	"list",
	"register",
	"revise",
	"withdraw",
	"release",
	"authorize_mock",
	"revoke_mock",
	"authorize_work",
	"revoke_work",
	"set_condition",
	"clear_condition",
	"watch_memory",
] as const;

/** The scope of real work the user allowed in the same words (the goal host's own contract checks it again). */
const workPermission = z
	.object({
		quote: z.string().trim().min(1).max(500),
		workspaceRef: z.string().min(1),
		mode: z.enum(["read", "verify", "edit"]),
		readablePaths: z.array(z.string().min(1)).min(1).max(32),
		writablePaths: z.array(z.string().min(1)).max(32),
		checkRefs: z.array(z.string().min(1)).max(12),
	})
	.strict();

const desiredState = z.string().trim().min(1).max(500);
export const goalFields = z
	.object({
		action: z.enum(GOAL_ACTIONS),
		criterionIds: z.array(z.string().min(1).max(256)).min(1).max(32).optional(),
		memoryRef: z.string().min(1).max(256).optional(),
		/** The slot (1 to 10). A registration without one takes the first free slot. */
		slot: z.number().int().min(1).max(10).optional(),
		/** What is to be reached and how it is known to be reached (`register`, `revise`). */
		desiredState: desiredState.optional(),
		deadline: dateTimeWithOffset.optional(),
		priority: z.number().int().min(0).max(100).optional(),
		/** The design note the user was shown (`goal-design-…`), for `authorize_mock`. */
		design: z.string().trim().min(1).max(160).optional(),
		workPermission: workPermission.optional(),
		/** The permit a `revoke_work` names (from `list`). */
		permit: z
			.object({ id: z.string().min(1), revision: z.number().int().min(1) })
			.strict()
			.optional(),
	})
	.strict();

export const goalOperation = z.union([
	goalFields.extend({ action: z.literal("register"), desiredState }),
	goalFields
		.extend({
			action: z.enum(GOAL_ACTIONS.filter((action) => action !== "register")),
		})
		.superRefine((goal, ctx) => {
			if (goal.action !== "list" && !goal.slot)
				ctx.addIssue({ code: "custom", path: ["slot"], message: "required" });
		}),
]);
export type GoalOperation = z.infer<typeof goalOperation>;
