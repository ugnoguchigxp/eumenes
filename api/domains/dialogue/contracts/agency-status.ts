import { z } from "zod";

/** Content-free activity lease. Revisions fence delayed reports from a departed screen. */
export const agencyActivitySchema = z
	.object({
		screenId: z.uuid(),
		revision: z.number().int().min(1),
		sentAt: z.number().int().min(0),
		typing: z.boolean(),
		playing: z.boolean(),
		visible: z.boolean(),
		leaving: z.boolean().optional(),
	})
	.strict();
export type AgencyActivity = z.infer<typeof agencyActivitySchema>;

/**
 * What the agenda agent of a conversation thought lately (what it planned, dropped, checked, held back, looked up),
 * for the chat column. Display only: kept in the server's memory, never stored with the conversation, spoken, learned
 * from or handed to a model. Cleared when anything of the conversation is forgotten.
 */
export const agencyThoughtKinds = [
	"plan",
	"drop",
	"check",
	"repeat",
	"decline",
	"research",
	"researched",
	"profile",
	"quiet",
	"error",
	/** The user came back after a while (and what the welcome back gathers). */
	"return",
] as const;
export const agencyThoughtSchema = z.object({
	id: z.string(),
	at: z.number(),
	kind: z.enum(agencyThoughtKinds),
	text: z.string(),
});
export type AgencyThought = z.infer<typeof agencyThoughtSchema>;
export const agencyThoughtsSchema = z.object({
	thoughts: z.array(agencyThoughtSchema),
});

export const agencyRejectionSchema = z.object({
	at: z.number(),
	stage: z.enum(["plan", "check", "compose", "admission", "delivery"]),
	reason: z.enum([
		"same_theme",
		"rule_rejected",
		"dropped",
		"covered",
		"failed",
		"question_repeat",
		"declined",
		"retry",
		"refused",
	]),
});
export type AgencyRejection = z.infer<typeof agencyRejectionSchema>;

/** Operational metadata only: no observation, memory, prompt or connection contents. */
export const agencyStatusSchema = z.object({
	conversationId: z.string(),
	activeConversationId: z.string().nullable(),
	displayedConversationId: z.string().nullable(),
	displayExpiresAt: z.number().nullable(),
	actionsEnabled: z.boolean(),
	tracked: z.boolean(),
	busy: z.boolean(),
	idle: z
		.object({
			blockedBy: z.string().nullable(),
			unanswered: z.number(),
			level: z.number(),
			nextIntervalSec: z.number(),
		})
		.nullable(),
	agenda: z
		.object({
			waitingForAnswer: z.boolean(),
			pausedBy: z.enum(["unavailable", "collaboration", "quiet"]).nullable(),
			pausedUntil: z.number().nullable(),
			speechQuietUntil: z.number().nullable(),
			speechStopped: z.boolean().optional(),
			thinking: z.boolean().optional(),
			nextPlanAt: z.number().nullable(),
			lastPlan: z
				.object({
					at: z.number(),
					result: z.enum(["updated", "declined", "unchanged"]),
				})
				.nullable()
				.optional(),
			lastRejection: agencyRejectionSchema.nullable(),
		})
		.nullable()
		.default(null),
	counts: z.object({
		interests: z.number(),
		openIntents: z.number(),
		inFlight: z.number(),
	}),
	/**
	 * The assignments the user asked a toolchain for that started, each with the adapter whose registered screen the
	 * Web opens once when the assignment first appears. `at` is when the toolchain took the work (epoch ms): the Web
	 * opens what started after its page loaded. `targetRef` only when it is known at the start.
	 */
	assignments: z
		.array(
			z.object({
				assignment: z.string(),
				adapterRef: z.string(),
				at: z.number(),
				targetRef: z.string().optional(),
			}),
		)
		.default([]),
});
