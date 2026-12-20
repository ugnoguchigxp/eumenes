import { z } from "zod";
const attachmentMime = z.enum([
	"image/jpeg",
	"image/png",
	"image/bmp",
	"image/webp",
]);
/** A Web observation. Only the host supplies the registered title, description and pixel size. */
const captureInfo = {
	capturedAt: z.iso.datetime(),
	settingsRevision: z.number().int().nonnegative(),
};
export const artifactCaptureSchema = z.union([
	z.strictObject({
		...captureInfo,
		artifactRevisionId: z.string().min(1).max(200),
		variantId: z.string().min(1).max(80),
		contentRevision: z.number().int().nonnegative().optional(),
	}),
	// Local artifacts have no published revision. Never accept an arbitrary title or caption.
	z.strictObject({ ...captureInfo, panelKind: z.enum(["openui", "markdown"]) }),
]);
export type ArtifactCapture = z.infer<typeof artifactCaptureSchema>;

export const attachmentSchema = z.object({
	id: z.uuid(),
	conversationId: z.string(),
	name: z.string(),
	mime: attachmentMime,
	originalMime: attachmentMime,
	width: z.number().int().positive(),
	height: z.number().int().positive(),
	size: z.number().int().positive(),
	digest: z.string(),
	createdAt: z.string(),
	/** Host-made reference data shown with the image (e.g. detected objects); never set by clients. */
	annotation: z
		.object({
			source: z.string().min(1).max(80),
			data: z.record(z.string(), z.unknown()),
		})
		.optional(),
});
export type Attachment = z.infer<typeof attachmentSchema>;
/** Eumenes resource caps; the current Provider's possibly lower limits are also enforced. */
export const attachmentLimits = {
	maxBytes: 3 * 1024 * 1024,
	maxImages: 8,
	maxPixels: 16 * 1024 * 1024,
	maxDimension: 8192,
	maxAspect: 100,
	pendingHours: 24,
	pendingBytes: 64 * 1024 * 1024,
	annotationBytes: 16 * 1024,
};
export const attachmentErrors = {
	image_count_exceeded: 413,
	attachment_not_found: 404,
	attachment_source_unavailable: 409,
	artifact_capture_stale: 409,
	attachment_capacity: 429,
	attachment_annotation_too_large: 413,
} as const;
