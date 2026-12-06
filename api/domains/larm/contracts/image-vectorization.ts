import { z } from "zod";

export const vectorizationProtocol = "larm.image-vectorization.v1";
export const vectorizationOptions = z.strictObject({
	maxNewTokens: z.number().int().min(16).max(30_000).default(8192),
	temperature: z.number().min(0).max(1).default(0),
});
export const vectorizationLimits = {
	inputBytes: 4 * 1024 * 1024,
	inputPixels: 4_194_304,
	inputEdge: 8192,
	outputBytes: 2 * 1024 * 1024,
} as const;

const ms = z.number().nonnegative();
const device = z.string().min(1).max(128);
export const vectorizationResponse = z.strictObject({
	contractVersion: z.literal(vectorizationProtocol),
	model: z.string().min(1).max(128),
	modelRevision: z.string().regex(/^[a-f0-9]{40}$/),
	svg: z.string().min(1).max(vectorizationLimits.outputBytes),
	image: z.strictObject({
		width: z.number().int().positive().max(vectorizationLimits.inputEdge),
		height: z.number().int().positive().max(vectorizationLimits.inputEdge),
		orientation: z.literal("exif-normalized"),
	}),
	truncated: z.literal(false),
	usage: z.strictObject({
		inputTokens: z.number().int().min(1).max(32768),
		outputTokens: z.number().int().min(1).max(30_000),
	}),
	timings: z.strictObject({
		preprocessMs: ms,
		inferenceMs: ms,
		promptMs: ms,
		generationMs: ms,
		tokensPerSecond: ms,
		totalMs: ms,
	}),
	execution: z.strictObject({
		backend: device,
		llmDevice: device,
		visionDevice: device,
		quantization: device,
		projector: device,
		imageSize: z.number().int().positive(),
		flashAttention: z.boolean(),
		visionFlashAttention: z.boolean(),
	}),
});
export type VectorizationResponse = z.infer<typeof vectorizationResponse>;
