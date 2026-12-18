import { z } from "zod";

export const reportReceiptSchema = z
	.strictObject({
		messageId: z.string().min(1).max(512),
		destination: z.string().uuid(),
		seq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
		event: z.enum(["displayed", "interrupted", "ended"]),
		/** Number of consecutive audible clauses which reached a natural end. */
		position: z.number().int().nonnegative().max(1000000),
	})
	.refine((r) => r.event !== "ended" || r.position > 0);
export type ReportReceipt = z.infer<typeof reportReceiptSchema>;
export const reportStatusSchema = z.strictObject({
	displayed: z.boolean(),
	audio: z.enum(["unconfirmed", "interrupted", "ended"]),
	position: z.number().int().nonnegative(),
	seq: z.number().int().nonnegative(),
});
export type ReportStatus = z.infer<typeof reportStatusSchema>;
