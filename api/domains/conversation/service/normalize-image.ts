import sharp, { type Sharp } from "sharp";
import { bmpToPng, encodeBmp } from "../../../infrastructure/bmp";
import {
	attachmentLimits as cap,
	type Attachment,
} from "../contracts/attachments";

function dimensions(width: number, height: number) {
	if (
		!Number.isInteger(width) ||
		!Number.isInteger(height) ||
		width < 1 ||
		height < 1
	)
		throw new Error("image_invalid");
	if (
		width > cap.maxDimension ||
		height > cap.maxDimension ||
		width * height > cap.maxPixels ||
		Math.max(width / height, height / width) > cap.maxAspect
	)
		throw new Error("image_dimensions_exceeded");
}

/** Fully decode before accepting. EXIF rotation and white alpha composition match preview and inference. */
export async function normalizeImage(raw: Uint8Array, declaredMime: string) {
	if (!raw.length) throw new Error("image_invalid");
	if (raw.length > cap.maxBytes) throw new Error("image_too_large");
	const buffer = Buffer.from(raw);
	const isBmp = buffer.subarray(0, 2).toString() === "BM";
	let pipeline: Sharp;
	let originalMime: Attachment["originalMime"];
	try {
		if (isBmp) {
			if (buffer.length < 26) throw new Error("image_invalid");
			const dib = buffer.readUInt32LE(14);
			if (![12, 40, 56, 108, 124].includes(dib) || buffer.length < 14 + dib)
				throw new Error("image_invalid");
			const w = dib === 12 ? buffer.readUInt16LE(18) : buffer.readInt32LE(18);
			const h =
				dib === 12 ? buffer.readUInt16LE(20) : Math.abs(buffer.readInt32LE(22));
			dimensions(w, h);
			const bpp = buffer.readUInt16LE(dib === 12 ? 24 : 28);
			const compression = dib === 12 ? 0 : buffer.readUInt32LE(30);
			if (![1, 4, 8, 16, 24, 32].includes(bpp) || ![0, 3].includes(compression))
				throw new Error("image_format_unsupported");
			const start = buffer.readUInt32LE(10);
			const end = start + Math.ceil((w * bpp) / 32) * 4 * h;
			if (end > buffer.length || buffer.readUInt32LE(2) > buffer.length)
				throw new Error("image_invalid");
			// BI_RGB reserves the fourth byte, which the reader takes for alpha unless every one is 0. Only a DIB that
			// declares an alpha mask means it.
			if (
				bpp === 32 &&
				compression === 0 &&
				!(dib >= 56 && buffer.readUInt32LE(66) !== 0)
			)
				for (let at = start + 3; at < end; at += 4) buffer[at] = 255;
			pipeline = sharp(await bmpToPng(buffer, cap.maxPixels), {
				limitInputPixels: cap.maxPixels,
			});
			originalMime = "image/bmp";
		} else {
			pipeline = sharp(buffer, {
				limitInputPixels: false,
				failOn: "warning",
			});
			const meta = await pipeline.metadata();
			if (
				meta.format !== "jpeg" &&
				meta.format !== "png" &&
				meta.format !== "webp"
			)
				throw new Error("image_format_unsupported");
			dimensions(meta.width ?? 0, meta.height ?? 0);
			if (
				meta.format === "webp" &&
				((meta.pages ?? 1) > 1 || meta.delay?.length)
			)
				throw new Error("image_format_unsupported");
			originalMime = `image/${meta.format}`;
		}
		if (
			declaredMime &&
			declaredMime !== originalMime &&
			!(declaredMime === "image/x-ms-bmp" && originalMime === "image/bmp")
		)
			throw new Error("image_mime_mismatch");
		const normalized = pipeline
			.rotate()
			.flatten({ background: "#ffffff" })
			.toColourspace("srgb");
		const preview = await normalized
			.clone()
			.png()
			.toBuffer({ resolveWithObject: true });
		dimensions(preview.info.width, preview.info.height);
		let bytes: Buffer;
		if (originalMime === "image/jpeg")
			bytes = await normalized.jpeg({ quality: 95 }).toBuffer();
		else if (originalMime === "image/webp")
			bytes = await normalized.webp({ quality: 90 }).toBuffer();
		else if (originalMime === "image/bmp") {
			const raw = await normalized.raw().toBuffer({ resolveWithObject: true });
			bytes = encodeBmp(
				raw.data,
				raw.info.width,
				raw.info.height,
				raw.info.channels,
			);
		} else bytes = preview.data;
		if (bytes.length > cap.maxBytes) throw new Error("image_too_large");
		return {
			bytes,
			preview: preview.data,
			mime: originalMime,
			originalMime,
			width: preview.info.width,
			height: preview.info.height,
		};
	} catch (error) {
		if (error instanceof Error && /^image_[a-z_]+$/.test(error.message))
			throw error;
		throw new Error("image_invalid");
	}
}
