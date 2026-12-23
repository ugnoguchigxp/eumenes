import { expect, test } from "bun:test";
import sharp from "sharp";
import { bmpToPng, encodeBmp } from "./bmp";

const decoded = async (bmp: Uint8Array) =>
	sharp(await bmpToPng(bmp, 1_000_000))
		.removeAlpha()
		.raw()
		.toBuffer();

test.each([
	[1, 1],
	[2, 3],
	[3, 2],
	[13, 7],
])("a %dx%d picture comes back pixel for pixel", async (width, height) => {
	const pixels = Buffer.from(
		Array.from({ length: width * height * 3 }, (_, i) => (i * 73) & 255),
	);
	expect(await decoded(encodeBmp(pixels, width, height))).toEqual(pixels);
	const withAlpha = await sharp(pixels, { raw: { width, height, channels: 3 } })
		.ensureAlpha()
		.raw()
		.toBuffer();
	expect(encodeBmp(withAlpha, width, height, 4)).toEqual(
		encodeBmp(pixels, width, height),
	);
});

test("a palette picture keeps the palette's colours", async () => {
	const palette = [
		[200, 30, 10],
		[0, 90, 250],
	] as const;
	const bmp = Buffer.alloc(54 + 8 + 4);
	bmp.write("BM", 0, "latin1");
	for (const [at, value] of [
		[2, bmp.length],
		[10, 62],
		[14, 40],
		[18, 2],
		[22, 1],
		[34, 4],
	] as const)
		bmp.writeUInt32LE(value, at);
	bmp.writeUInt16LE(1, 26);
	bmp.writeUInt16LE(8, 28);
	// An 8-bit picture with two of its colours in use.
	bmp.writeUInt32LE(2, 46);
	palette.forEach(([r, g, b], i) => bmp.set([b, g, r, 0], 54 + i * 4));
	bmp.set([1, 0], 62);
	expect([...(await decoded(bmp))]).toEqual([...palette[1], ...palette[0]]);
});

test("a picture over the pixel limit is refused", async () => {
	await expect(
		bmpToPng(encodeBmp(Buffer.alloc(300), 10, 10), 99),
	).rejects.toThrow();
});
