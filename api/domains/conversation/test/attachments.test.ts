import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { openStore } from "../../../infrastructure/sqlite";
import { migrations, createConversationService } from "..";
import { normalizeImage } from "../service/normalize-image";

import { syntheticImages } from "./image.fixture";
test("JPG PNG BMP fully decode; normalized pixels, alpha and EXIF match previews", async () => {
	for (const f of await syntheticImages()) {
		const v = await normalizeImage(
			new Uint8Array(await f.arrayBuffer()),
			f.type,
		);
		expect(String(v.mime)).toBe(f.type);
		expect(v.width).toBe(24);
		expect(v.height).toBe(18);
		const pixel = await sharp(v.preview).raw().toBuffer();
		expect(pixel[0]).toBeGreaterThan(200);
		expect(pixel[1]).toBeLessThan(60);
	}
	const rotated = await sharp({
		create: { width: 30, height: 20, channels: 3, background: "red" },
	})
		.jpeg()
		.withMetadata({ orientation: 6 })
		.toBuffer();
	const v = await normalizeImage(rotated, "image/jpeg");
	expect([v.width, v.height]).toEqual([20, 30]);
	const alpha = await sharp({
		create: {
			width: 2,
			height: 2,
			channels: 4,
			background: { r: 255, g: 0, b: 0, alpha: 0 },
		},
	})
		.png()
		.toBuffer();
	const flat = await normalizeImage(alpha, "image/png");
	expect(
		[...(await sharp(flat.bytes).raw().toBuffer())].every((x) => x === 255),
	).toBe(true);
});
test("the reserved byte of a 32-bit BMP is no transparency, whatever it holds", async () => {
	for (const dib of [40, 56, 108, 124]) {
		const start = 14 + dib;
		const bmp = Buffer.alloc(start + 8);
		bmp.write("BM", 0, "latin1");
		bmp.writeUInt32LE(bmp.length, 2);
		bmp.writeUInt32LE(start, 10);
		bmp.writeUInt32LE(dib, 14);
		bmp.writeInt32LE(2, 18);
		bmp.writeInt32LE(1, 22);
		bmp.writeUInt16LE(1, 26);
		bmp.writeUInt16LE(32, 28);
		bmp.set([0, 0, 255, 7, 255, 0, 0, 128], start);
		const { preview } = await normalizeImage(bmp, "image/bmp");
		const pixels = await sharp(preview).removeAlpha().raw().toBuffer();
		expect([...pixels]).toEqual([255, 0, 0, 0, 0, 255]);
	}
});
test("rejects broken and mismatched images and predecode dimensions", async () => {
	const png = (await syntheticImages())[1]!;
	const bytes = new Uint8Array(await png.arrayBuffer());
	await expect(normalizeImage(bytes, "image/jpeg")).rejects.toThrow(
		"image_mime_mismatch",
	);
	await expect(
		normalizeImage(bytes.subarray(0, 25), "image/png"),
	).rejects.toThrow("image_invalid");
	await expect(
		normalizeImage(new Uint8Array(3145729), "image/png"),
	).rejects.toThrow("image_too_large");
	const huge = Buffer.from(await (await syntheticImages())[2]!.arrayBuffer());
	huge.writeInt32LE(999999, 18);
	await expect(normalizeImage(huge, "image/bmp")).rejects.toThrow(
		"image_dimensions_exceeded",
	);
});
test("attachment owner, conversation, replay identity and restart persistence", async () => {
	const dir = mkdtempSync(join(tmpdir(), "image-attachment-"));
	const path = join(dir, "db");
	let store = openStore(path, migrations);
	try {
		let c = createConversationService(store, { principal: "owner-a" });
		const f = (await syntheticImages())[1]!;
		const id = crypto.randomUUID();
		const a = await c.uploadAttachment("main", id, f);
		expect(await c.uploadAttachment("main", id, f)).toEqual(a);
		expect(() => c.attachmentContent("other", id)).toThrow(
			"attachment_not_found",
		);
		expect(() =>
			createConversationService(store, {
				principal: "owner-b",
			}).attachmentContent("main", id),
		).toThrow("attachment_not_found");
		await expect(
			c.uploadAttachment("main", id, (await syntheticImages())[0]!),
		).rejects.toThrow("request_conflict");
		await c.append({
			id: "image-message",
			role: "user",
			conversationId: "main",
			text: "",
			attachments: [a],
			createdAt: new Date().toISOString(),
			runId: null,
		});
		await store.close();
		store = openStore(path, migrations);
		c = createConversationService(store, { principal: "owner-a" });
		expect(c.get("main").messages[0]!.attachments).toEqual([a]);
		expect(c.attachmentContent("main", id).bytes.length).toBe(a.size);
		await c.retract({ messageId: "image-message" });
		expect(() => c.attachmentContent("main", id)).toThrow(
			"attachment_source_unavailable",
		);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
test("a host annotation is kept with the attachment metadata and bounded in size", async () => {
	const dir = mkdtempSync(join(tmpdir(), "image-annotation-"));
	const store = openStore(join(dir, "db"), migrations);
	try {
		const c = createConversationService(store, { principal: "owner-a" });
		const f = (await syntheticImages())[0]!;
		const annotation = {
			source: "object-recognition",
			data: { objects: [{ label: "cup", box: [1, 2, 3, 4], score: 0.5 }] },
		};
		const id = crypto.randomUUID();
		const a = await c.uploadAttachment("main", id, f, annotation);
		expect(a.annotation).toEqual(annotation);
		expect(await c.uploadAttachment("main", id, f)).toEqual(a);
		const plain = await c.uploadAttachment("main", crypto.randomUUID(), f);
		expect(plain.annotation).toBeUndefined();
		await expect(
			c.uploadAttachment("main", crypto.randomUUID(), f, {
				source: "object-recognition",
				data: { notes: "x".repeat(20_000) },
			}),
		).rejects.toThrow("attachment_annotation_too_large");
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("still WebP is decoded, oriented, flattened and stays WebP; motion, spoofing and truncation are rejected", async () => {
	const raw = await sharp({
		create: {
			width: 24,
			height: 18,
			channels: 4,
			background: { r: 0, g: 0, b: 0, alpha: 0 },
		},
	})
		.withMetadata({ orientation: 6 })
		.webp()
		.toBuffer();
	const image = await normalizeImage(raw, "image/webp");
	expect(image).toMatchObject({
		width: 18,
		height: 24,
		mime: "image/webp",
		originalMime: "image/webp",
	});
	expect((await sharp(image.bytes).metadata()).format).toBe("webp");
	expect((await sharp(image.preview).metadata()).format).toBe("png");
	expect(
		[...(await sharp(image.bytes).raw().toBuffer())].every((c) => c === 255),
	).toBe(true);
	await expect(normalizeImage(raw, "image/png")).rejects.toThrow(
		"image_mime_mismatch",
	);
	await expect(
		normalizeImage(raw.subarray(0, 32), "image/webp"),
	).rejects.toThrow("image_invalid");
	const motion = await sharp(
		Buffer.concat([Buffer.alloc(12, 0), Buffer.alloc(12, 255)]),
		{ raw: { width: 2, height: 4, channels: 3, pageHeight: 2 } },
	)
		.webp({ delay: [120, 130], loop: 1 })
		.toBuffer();
	await expect(normalizeImage(motion, "image/webp")).rejects.toThrow(
		"image_format_unsupported",
	);
});
