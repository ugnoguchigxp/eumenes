import sharp from "sharp";
import { vectorizationLimits } from "../../larm/contracts";
import { vectorizationMedia } from "../contracts";

/** libvips can read the first frame of an APNG as a PNG. Check top-level chunks as well. */
function animatedPng(bytes: Buffer) {
	for (let offset = 8; offset + 12 <= bytes.length;) {
		const chunk = bytes.toString("ascii", offset + 4, offset + 8);
		if (chunk === "acTL") return true;
		if (chunk === "IEND") break;
		offset += bytes.readUInt32BE(offset) + 12;
	}
	return false;
}

export async function checkedImage(
	input: { bytes: Uint8Array; mime: string },
	signal: AbortSignal,
) {
	signal.throwIfAborted();
	if (input.bytes.length > vectorizationLimits.inputBytes)
		throw new Error("vectorization_input_limit");
	const mime = vectorizationMedia.safeParse(input.mime);
	if (!mime.success || input.bytes.length === 0)
		throw new Error("vectorization_invalid_image");
	const bytes = Buffer.from(input.bytes);
	const actualMime = bytes
		.subarray(0, 8)
		.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
		? "image/png"
		: bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
			? "image/jpeg"
			: bytes.toString("ascii", 0, 4) === "RIFF" &&
				  bytes.toString("ascii", 8, 12) === "WEBP"
				? "image/webp"
				: null;
	if (mime.data !== actualMime) throw new Error("vectorization_invalid_image");
	const meta = await sharp(bytes, {
		limitInputPixels: false,
		failOn: "warning",
	})
		.metadata()
		.catch(() => {
			throw new Error("vectorization_invalid_image");
		});
	if (
		!meta.width ||
		!meta.height ||
		mime.data !== `image/${meta.format}` ||
		(meta.pages ?? 1) > 1 ||
		meta.delay?.length ||
		(meta.format === "png" && animatedPng(bytes))
	)
		throw new Error("vectorization_invalid_image");
	if (
		Math.max(meta.width, meta.height) > vectorizationLimits.inputEdge ||
		meta.width * meta.height > vectorizationLimits.inputPixels
	)
		throw new Error("vectorization_input_limit");
	await sharp(bytes, {
		limitInputPixels: vectorizationLimits.inputPixels,
		failOn: "warning",
	})
		.raw()
		.toBuffer()
		.catch(() => {
			throw new Error("vectorization_invalid_image");
		});
	signal.throwIfAborted();
	return {
		bytes,
		mime: mime.data,
		dataUri: `data:${mime.data};base64,${bytes.toString("base64")}`,
	};
}
