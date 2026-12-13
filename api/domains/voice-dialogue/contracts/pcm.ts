import { z } from "zod";
import { speechDeliverySchema } from "../../delivery/contracts";

/** Explicit negotiation keeps previous SSE readers and WAV endpoints unchanged. */
export const speechPcmAccept = "text/event-stream; speech=pcm-v1";
const chunk = z.object({
	index: z.number().int().nonnegative(),
	text: z.string().max(65536),
	delivery: speechDeliverySchema.optional(),
});
const frame = {
	index: chunk.shape.index,
	requestId: z.string().min(1).max(256),
	offset: z.number().int().min(0).max(4_000_000),
};
const audio = z.string().min(4).max(32000);
export const speechPcmSchema = z.discriminatedUnion("phase", [
	chunk.extend({ ...frame, phase: z.literal("begin"), audio }),
	z.object({ ...frame, phase: z.literal("data"), audio }),
	z.object({ ...frame, phase: z.literal("end") }),
	z.object({ ...frame, phase: z.literal("discard") }),
]);
export type SpeechPcmFrame = z.infer<typeof speechPcmSchema>;

export const runPcmSchema = z.object({
	runId: z.string(),
	sessionId: z.uuid(),
	generationId: z.uuid(),
	frame: speechPcmSchema,
});
export const turnPcmSchema = z.object({
	utteranceId: z.uuid(),
	generation: z.number().int().positive(),
	audioGeneration: z.number().int().nonnegative(),
	preceding: z.array(chunk).max(3).optional(),
	frame: speechPcmSchema,
});
export type RunPcm = z.infer<typeof runPcmSchema>;
export type TurnPcm = z.infer<typeof turnPcmSchema>;
