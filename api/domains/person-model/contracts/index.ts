import { z } from "zod";

export const modelRef = z.uuid();
export const revision = z.number().int().nonnegative();
const entryId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const brief = z.string().trim().min(1).max(300);
const explanation = z.string().trim().min(1).max(1200);
const evidenceIds = z.array(entryId).min(1).max(24);
export const evidenceKind = z.enum([
	"experience",
	"attention",
	"conditional",
	"expression",
	"correction",
]);

export const messageRef = z.strictObject({
	id: z.string(),
	revision: z.string(),
	conversationId: z.string(),
	role: z.enum(["user", "assistant"]),
});
export const passage = messageRef.extend({
	start: z.number().int().nonnegative(),
	end: z.number().int().positive(),
});
export const evidenceSchema = z.discriminatedUnion("origin", [
	z.strictObject({
		id: entryId,
		origin: z.literal("interview"),
		kind: evidenceKind.exclude(["correction"]),
		passage,
		context: z.array(messageRef).max(8),
		generation: revision,
	}),
	z.strictObject({
		id: entryId,
		origin: z.literal("correction"),
		kind: z.literal("correction"),
		correctionId: modelRef,
		generation: revision,
	}),
]);
export const decisionNode = z.discriminatedUnion("kind", [
	z.strictObject({
		id: entryId,
		kind: z.literal("condition"),
		focus: brief,
		condition: brief,
		yes: entryId.nullable(),
		no: entryId.nullable(),
		unknown: entryId.nullable(),
		ask: brief.nullable(),
		evidenceIds,
	}),
	z.strictObject({
		id: entryId,
		kind: z.literal("answer"),
		focus: brief,
		response: explanation,
		reason: explanation.nullable(),
		evidenceIds,
	}),
]);
export const decisionTree = z.strictObject({
	id: entryId,
	topic: brief,
	scene: brief,
	root: entryId,
	nodes: z.array(decisionNode).min(1).max(48),
});
export const questionCandidate = z.strictObject({
	id: entryId,
	topic: brief,
	condition: brief,
	difference: brief,
	opportunity: brief,
	question: brief,
	evidenceIds,
});
export const interviewUpdate = z.strictObject({
	evidence: z
		.array(
			z.strictObject({
				id: entryId,
				kind: evidenceKind.exclude(["correction"]),
				passageId: entryId.optional(),
				quote: explanation.optional(),
				/** IDs of context messages from this capture job's input. */
				contextIds: z.array(z.string()).max(8),
			}),
		)
		.max(12),
	trees: z.array(decisionTree).max(12),
	questions: z.array(questionCandidate).max(12),
	resolved: z.array(entryId).max(24),
	deferred: z.array(entryId).max(24),
	deferredTopics: z.array(brief).max(24),
	conflicts: z
		.array(
			z.strictObject({
				treeId: entryId,
				nodeId: entryId,
				evidenceIds,
				questionId: entryId.nullable(),
			}),
		)
		.max(12)
		.optional(),
});
export const selectedPath = z.strictObject({
	treeId: entryId,
	nodeIds: z.array(entryId).min(1).max(48),
});

export type MessageRef = z.infer<typeof messageRef>;
export type Passage = z.infer<typeof passage>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type DecisionNode = z.infer<typeof decisionNode>;
export type DecisionTree = z.infer<typeof decisionTree>;
export type QuestionCandidate = z.infer<typeof questionCandidate>;
export type InterviewUpdate = z.infer<typeof interviewUpdate>;
export type SelectedPath = z.infer<typeof selectedPath>;
export type Question = QuestionCandidate & {
	status: "ready" | "waiting" | "resolved" | "deferred";
	delivery?: Passage & { runId: string; sessionId: string };
	answer?: MessageRef;
};
export type Draft = {
	trees: DecisionTree[];
	evidence: Evidence[];
	questions: Question[];
	deferredTopics: string[];
};

export type SourceMessage = MessageRef & {
	text: string;
	createdAt: string;
	scope: string;
	principal: string;
};
