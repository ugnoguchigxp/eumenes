import { z } from "zod";
import { readBounded } from "../../infrastructure/bounded-read";

export const imageToolInput = z.strictObject({
	model: z.string().min(1).max(200),
	prompt: z.string().min(1).max(8192),
});
export const imageRequestFile = imageToolInput.extend({
	format: z.enum(["png", "webp"]),
	deadline: z.number().int().positive(),
});
export const imageError = z.enum([
	"deadline_exceeded",
	"cloud_image_authentication_failed",
	"cloud_image_model_unavailable",
	"cloud_image_rate_limited",
	"cloud_image_request_rejected",
	"cloud_image_invalid_response",
	"cloud_image_response_unknown",
]);
export const imageReceipt = z.union([
	z.strictObject({ modelId: z.string().min(1).max(200) }),
	z.strictObject({ code: imageError }),
]);

export const cloudImageDirectoryEnv = "EUMENES_CLOUD_IMAGE_DIRECTORY";
export const cloudImageKeyEnv = "EUMENES_CLOUD_IMAGE_KEY";
export const imageRequestName = "request.json";
export const imageReceiptName = "result.json";
export const imageBytesName = "image.bin";
export const maxCloudImageBytes = 16 * 1024 * 1024;

const imageResponse = z.object({
	data: z.tuple([z.object({ b64_json: z.base64() })]),
});

export async function requestOpenAiImage(
	request: z.infer<typeof imageRequestFile>,
	key: string,
	signal: AbortSignal,
	fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
	signal.throwIfAborted();
	if (Date.now() >= request.deadline) throw new Error("deadline_exceeded");
	const response = await fetcher(
		"https://api.openai.com/v1/images/generations",
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${key}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				model: request.model,
				prompt: request.prompt,
				output_format: request.format,
				n: 1,
			}),
			redirect: "error",
			signal,
		},
	);
	if (!response.ok) {
		await response.body?.cancel().catch(() => {});
		if (response.status === 401 || response.status === 403)
			throw new Error("cloud_image_authentication_failed");
		if (response.status === 404)
			throw new Error("cloud_image_model_unavailable");
		if (response.status === 429) throw new Error("cloud_image_rate_limited");
		throw new Error(
			response.status < 500
				? "cloud_image_request_rejected"
				: "cloud_image_response_unknown",
		);
	}
	const raw = await readBounded(response.body, {
		limit: Math.ceil(maxCloudImageBytes / 3) * 4 + 16384,
		tooLarge: "cloud_image_invalid_response",
		missing: "cloud_image_invalid_response",
		signal,
	});
	try {
		const parsed = imageResponse.parse(
			JSON.parse(new TextDecoder().decode(raw)),
		);
		const bytes = Buffer.from(parsed.data[0].b64_json, "base64");
		if (bytes.length === 0 || bytes.length > maxCloudImageBytes)
			throw new Error("cloud_image_invalid_response");
		return bytes;
	} catch {
		throw new Error("cloud_image_invalid_response");
	}
}
