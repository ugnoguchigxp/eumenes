import { z } from "zod";
import { semanticReview } from "./consolidation";

export const reviewKinds = [
	"duplicate",
	"conflict",
	"compatible",
	"different",
	"insufficient",
] as const;
export const reviewOutput = z.strictObject({
	pairs: z
		.array(
			z.strictObject({
				ref: z.string().max(8),
				classification: z.enum(reviewKinds),
				consolidation: semanticReview.optional(),
			}),
		)
		.min(1)
		.max(6),
});
export type ReviewOutput = z.infer<typeof reviewOutput>;

export const reviewChoice = z.strictObject({
	id: z.string().length(64),
	expect: z.string().length(64),
	choice: z.enum(["keep", "left", "right"]),
});
