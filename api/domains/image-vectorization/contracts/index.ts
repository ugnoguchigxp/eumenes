import { z } from "zod";
import {
	imageArtifactId,
	vectorizationOptions,
	vectorizationResponse,
} from "../../larm/contracts";
import { parseResourceUri } from "../../resources/contracts";

export const vectorizationMedia = z.enum([
	"image/png",
	"image/jpeg",
	"image/webp",
]);
export const sourceRef = z
	.string()
	.max(256)
	.refine((value) => {
		const ref = parseResourceUri(value);
		return (
			!!ref &&
			!ref.action &&
			((ref.kind === "scratch" && z.uuid().safeParse(ref.id).success) ||
				(ref.kind === "image" && imageArtifactId.safeParse(ref.id).success))
		);
	});
export const convertInput = z.strictObject({
	imageRef: sourceRef,
	...vectorizationOptions.shape,
});
export const vectorizationJobInput = z.strictObject({ jobId: z.uuid() });
export const conversionMetadata = vectorizationResponse.omit({
	svg: true,
	truncated: true,
});

export const conversionSource = z.object({
	ref: sourceRef,
	name: z.string().min(1).max(240),
});
export const conversionJob = z.object({
	id: z.uuid(),
	source: conversionSource,
	state: z.enum([
		"starting",
		"converting",
		"cancelling",
		"completed",
		"failed",
		"cancelled",
	]),
	revision: z.number().int().min(1),
	createdAt: z.iso.datetime(),
	options: vectorizationOptions,
	errorCode: z.string().nullable(),
	releaseUnconfirmed: z.boolean(),
	artifact: z
		.object({
			name: z.string(),
			metadata: conversionMetadata,
		})
		.nullable(),
});
export type ConversionJob = z.infer<typeof conversionJob>;
export type ConversionSource = z.infer<typeof conversionSource>;
export type ConvertInput = z.infer<typeof convertInput>;
export type ConversionMetadata = z.infer<typeof conversionMetadata>;
export const conversionWorkspace = z.object({
	availability: z.enum([
		"available",
		"unconfigured",
		"unsupported",
		"unreachable",
	]),
	busy: z.boolean(),
	jobs: z.array(conversionJob),
	attachments: z.array(conversionSource),
});

export const errorStatus = {
	vectorization_input_limit: 413,
	vectorization_invalid_image: 400,
	vectorization_image_unavailable: 404,
	vectorization_not_found: 404,
	vectorization_busy: 429,
	vectorization_unconfigured: 503,
	vectorization_unsupported: 503,
} as const;

export const vectorizationAdapterRef = "adapter:image-vectorization@1";
export const vectorizationKind = "image.svg";
export const vectorizationQuery = "query:image-vectorization.workspace@1";
