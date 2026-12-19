import { z } from "zod";

export const topicKinds = [
	"decision",
	"pending",
	"correction",
	"discussion",
] as const;
export const topicResult = z.strictObject({
	entries: z
		.array(
			z.strictObject({
				existing: z.string().max(12).nullable(),
				group: z.string().trim().min(1).max(12),
				title: z.string().trim().min(1).max(80),
				kind: z.enum(topicKinds),
				text: z.string().trim().min(1).max(300),
				evidence: z.array(z.string().max(12)).min(1).max(8),
			}),
		)
		.max(8),
});
export type TopicResult = z.infer<typeof topicResult>;
export type TopicReference = {
	id: string;
	revision: string;
	digest: string;
	start: number;
	end: number;
};
export const historyTopicsSchema = z.array(
	z.object({
		id: z.string(),
		topicId: z.string(),
		title: z.string(),
		kind: z.enum(topicKinds),
		text: z.string(),
		sources: z.array(
			z.object({ id: z.string(), at: z.string(), text: z.string() }),
		),
	}),
);
