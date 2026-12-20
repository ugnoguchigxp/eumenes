import { z } from "zod";
import { dateTimeWithOffset } from "../../../infrastructure/iso-date-time";
import { attributionSchema } from "./attribution";
const ref = z.string().uuid();
const imageAnswerEvidenceSchema = z.object({
	requestId: z.string().min(1),
	attemptId: z.string().min(1),
	adoptedAt: z.string().datetime({ offset: true }),
});
const imageReferenceSchema = z.object({
	messageId: z.string(),
	attachmentIds: z.array(z.uuid()).max(8),
	/** Host evidence of a completed image-bearing call and adopted answer, not a correctness judgement. */
	answerEvidence: imageAnswerEvidenceSchema.optional(),
});
export type ImageReference = z.infer<typeof imageReferenceSchema>;
export type ImageAnswerTrace = {
	requestId: string;
	attemptId: string;
	inputs: Array<Pick<ImageReference, "messageId" | "attachmentIds">>;
};
export const historySearchInput = z
	.object({
		query: z.string().trim().max(200).default(""),
		from: dateTimeWithOffset.optional(),
		until: dateTimeWithOffset.optional(),
		speaker: z.enum(["user", "assistant"]).optional(),
		cursor: ref.optional(),
		limit: z.number().int().min(1).max(20).default(10),
	})
	.strict()
	.refine(
		(v) => !v.from || !v.until || Date.parse(v.from) < Date.parse(v.until),
	);
export const historyReadInput = z
	.object({
		messageRef: ref,
		before: z.number().int().min(0).max(9).default(2),
		after: z.number().int().min(0).max(9).default(2),
		cursor: ref.optional(),
	})
	.strict()
	.refine((v) => v.before + v.after < 10);
const historyViewSchema = z.object({
	kind: z.literal("conversation_source"),
	messageRef: ref,
	messageId: z.string(),
	conversationId: z.string(),
	speaker: z.enum(["user", "assistant"]),
	attribution: attributionSchema.optional(),
	createdAt: z.string(),
	revision: z.string(),
	digest: z.string(),
	viewId: ref,
	viewDigest: z.string(),
	start: z.number().int().nonnegative(),
	end: z.number().int().nonnegative(),
	text: z.string(),
	/** Transcript links, not image content or a claim of successful recognition. */
	imageReferences: z.array(imageReferenceSchema).optional(),
	truncated: z.boolean(),
	nextCursor: ref.nullable(),
});
const historyScopeSchema = z.object({
	conversationId: z.string(),
	conversationRevision: z.number(),
	scopeRef: ref,
	scannedMessages: z.number(),
	scannedBytes: z.number(),
	scanComplete: z.boolean(),
	expiresAt: z.string(),
});
export const historySearchResultSchema = z.object({
	candidates: z.array(historyViewSchema).max(20),
	cursor: ref.nullable(),
	scope: historyScopeSchema,
});
export const historyReadResultSchema = z.object({
	messages: z.array(historyViewSchema).max(10),
	scope: historyScopeSchema,
});
export type HistorySearchInput = z.input<typeof historySearchInput>;
export type HistoryReadInput = z.input<typeof historyReadInput>;
export type HistoryView = z.infer<typeof historyViewSchema>;
export type HistoryScope = z.infer<typeof historyScopeSchema>;
/** A bounded window into the original conversation, with its cited message identified. */
export type ConversationSourceContext = {
	conversationId: string;
	messageId: string;
	messages: Array<{
		messageId: string;
		createdAt: string;
		speaker: "user" | "assistant";
		text: string;
		truncated: boolean;
	}>;
};
/** Host only. Agent and authenticated API scopes never exchange references. */
export type HistoryOwner = {
	key: string;
	conversationId: string;
	deadline: number;
	excludeMessageId?: string;
};
