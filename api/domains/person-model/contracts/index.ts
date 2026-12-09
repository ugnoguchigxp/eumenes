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
const conditionNode = z.strictObject({
	id: entryId,
	kind: z.literal("condition"),
	focus: brief,
	condition: brief,
	yes: entryId.nullable(),
	no: entryId.nullable(),
	unknown: entryId.nullable(),
	ask: brief.nullable(),
	evidenceIds,
});
export const decisionNode = z.discriminatedUnion("kind", [
	conditionNode,
	z.strictObject({
		id: entryId,
		kind: z.literal("answer"),
		focus: brief,
		response: explanation,
		reason: explanation.nullable(),
		evidenceIds,
	}),
]);
const maxTreeNodes = 48;
export const decisionTree = z.strictObject({
	id: entryId,
	topic: brief,
	scene: brief,
	root: entryId,
	nodes: z.array(decisionNode).min(1).max(maxTreeNodes),
});
const questionBranch = z.strictObject({
	treeId: entryId,
	nodeId: entryId,
	branch: z.enum(["yes", "no", "unknown"]),
});
export const questionCandidate = z.strictObject({
	id: entryId,
	topic: brief,
	condition: brief,
	difference: brief,
	opportunity: brief,
	question: brief,
	evidenceIds,
	targetBranch: questionBranch.optional(),
});
const interviewEvidenceKind = evidenceKind.exclude(["correction"]);
const interviewEvidence = z.strictObject({
	id: entryId,
	kind: interviewEvidenceKind,
	passageId: entryId.optional(),
	quote: explanation.optional(),
	contextIds: z.array(z.string()).max(8),
});
const conditionPatch = conditionNode
	.pick({
		id: true,
		yes: true,
		no: true,
		unknown: true,
		ask: true,
		evidenceIds: true,
	})
	.partial({
		yes: true,
		no: true,
		unknown: true,
		ask: true,
		evidenceIds: true,
	});
const treePatch = decisionTree.pick({ id: true }).extend({
	nodes: z
		.array(z.union([decisionNode, conditionPatch]))
		.min(1)
		.max(maxTreeNodes),
});
const maxTreeUpdates = 12;

function interviewUpdateFor(topic: z.ZodType<string>) {
	return z.strictObject({
		evidence: z.array(interviewEvidence).max(12),
		treePatches: z.array(treePatch).max(maxTreeUpdates).optional(),
		trees: z
			.array(
				decisionTree.partial({ scene: true, root: true }).extend({
					topic: topic.optional(),
				}),
			)
			.max(maxTreeUpdates),
		questions: z.array(questionCandidate.extend({ topic })).max(12),
		resolved: z.array(z.strictObject({ id: entryId, evidenceIds })).max(24),
		deferred: z.array(entryId).max(24),
		deferredTopics: z.array(topic).max(24),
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
}

export const interviewUpdate = interviewUpdateFor(brief);

export function interviewOutputSchema(input: {
	topics: string[];
	passages: ReadonlyArray<{ id: string }>;
	premises: ReadonlyArray<Pick<MessageRef, "id" | "role">>;
	trees: ReadonlyArray<{ id: string }>;
}) {
	const topic = z.enum(input.topics);
	const evidence = interviewEvidence.omit({ quote: true }).extend({
		kind: input.premises.some(({ role }) => role === "assistant")
			? interviewEvidenceKind
			: interviewEvidenceKind.exclude(["conditional"]),
		passageId: input.passages.length
			? z.enum(input.passages.map(({ id }) => id))
			: entryId,
		contextIds: input.premises.length
			? z.array(z.enum(input.premises.map(({ id }) => id))).max(8)
			: z.array(entryId).max(0),
	});
	const schema = interviewUpdateFor(topic).extend({
		evidence: z.array(evidence).max(input.passages.length ? 12 : 0),
		trees: z.array(decisionTree.extend({ topic })).max(maxTreeUpdates),
	});
	return z.toJSONSchema(
		input.trees.length
			? schema.extend({
					treePatches: z
						.array(
							treePatch.extend({ id: z.enum(input.trees.map(({ id }) => id)) }),
						)
						.max(maxTreeUpdates),
				})
			: schema.omit({ treePatches: true }),
	);
}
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
	targetBranch?: z.infer<typeof questionBranch> & {
		scene: string;
		condition: string;
	};
	status: "ready" | "waiting" | "resolved" | "deferred";
	delivery?: Passage & { runId: string; sessionId: string };
	answer?: MessageRef;
	answerEvidenceIds?: string[];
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
