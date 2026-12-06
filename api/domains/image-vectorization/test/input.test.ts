import { expect, test } from "bun:test";
import sharp from "sharp";
import { convertInput } from "../contracts";
import { checkedImage } from "../service/input";

const raster = (width: number, height: number) =>
	sharp({ create: { width, height, channels: 3, background: "#23559c" } });
const signal = () => new AbortController().signal;
test.each(["png", "jpeg", "webp"] as const)(
	"keeps the original %s bytes for inference",
	async (format) => {
		const original = await raster(32, 64).toFormat(format).toBuffer();
		const converted = await checkedImage(
			{ bytes: original, mime: `image/${format}` },
			signal(),
		);
		expect(converted.dataUri).toBe(
			`data:image/${format};base64,${original.toString("base64")}`,
		);
	},
);

test("checks byte count, area and edge including the dimension boundary", async () => {
	for (const bytes of [
		new Uint8Array(4 * 1024 * 1024 + 1),
		await raster(2049, 2048).png().toBuffer(),
		await raster(8193, 2).png().toBuffer(),
	]) {
		await expect(
			checkedImage({ bytes, mime: "image/png" }, signal()),
		).rejects.toThrow("vectorization_input_limit");
	}
	const boundary = await raster(8192, 512).png().toBuffer();
	expect(
		(await checkedImage({ bytes: boundary, mime: "image/png" }, signal()))
			.bytes,
	).toEqual(boundary);
});

test("rejects mismatched MIME, broken PNG and files with an animation control chunk", async () => {
	const bytes = await raster(32, 64).png().toBuffer();
	await expect(
		checkedImage({ bytes, mime: "image/jpeg" }, signal()),
	).rejects.toThrow("vectorization_invalid_image");
	const animationChunk = Buffer.alloc(20);
	animationChunk.writeUInt32BE(8, 0);
	animationChunk.write("acTL", 4);
	animationChunk.writeUInt32BE(2, 8);
	const cases = [
		bytes.subarray(0, 40),
		Buffer.concat([bytes.subarray(0, 33), animationChunk, bytes.subarray(33)]),
	];
	for (const bytes of cases)
		await expect(
			checkedImage({ bytes, mime: "image/png" }, signal()),
		).rejects.toThrow("vectorization_invalid_image");
});

test("only accepts image references and bounded generation options", () => {
	const imageRef = `eumenes://scratch/${crypto.randomUUID()}`;
	expect(convertInput.parse({ imageRef })).toEqual({
		imageRef,
		maxNewTokens: 8192,
		temperature: 0,
	});
	for (const input of [
		{ imageRef: "https://example.invalid/a.png" },
		{ imageRef: "/tmp/a.png" },
		{ imageRef, prompt: "draw" },
		{ imageRef, model: "other" },
		{ imageRef, image: "data:image/png;base64,AAAA" },
		{ imageRef, maxNewTokens: 15 },
		{ imageRef, maxNewTokens: 30001 },
		{ imageRef, temperature: -0.01 },
		{ imageRef, temperature: 1.01 },
	])
		expect(convertInput.safeParse(input).success).toBe(false);
});
