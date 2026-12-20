import type { SourceRef } from "eumenes-memory";
import { z } from "zod";

export const consolidationMode = z.enum([
	"off",
	"preview",
	"exact",
	"semantic",
]);
export type ConsolidationMode = z.infer<typeof consolidationMode>;

/** Assigned by a trusted importer or an owner action, never by a review model. */
export const consolidationIdentity = z.strictObject({
	origin: z.enum(["usage", "evaluation"]),
	caseId: z.string().min(1).max(160),
	episodeId: z.string().min(1).max(160),
	propositionId: z.string().min(1).max(160),
});
export type ConsolidationIdentity = z.infer<typeof consolidationIdentity>;

export type ConsolidationSourceStamp = {
	ref: SourceRef;
	generation: number;
};

export type ConsolidationContext = {
	stamp: ConsolidationSourceStamp;
	text: string;
};

export const semanticReview = z.strictObject({
	representative: z.enum(["left", "right"]),
	leftQuote: z.string().trim().min(1).max(600),
	rightQuote: z.string().trim().min(1).max(600),
});
export type SemanticReview = z.infer<typeof semanticReview>;
