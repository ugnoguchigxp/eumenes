/** bun plants_webp.ts : python3 plants.py を動かし、glb/plants.webp（60 KB 以内）にして、部品の assets/ へ写す。
 *  check/plants.png は青灰色に重ねた確かめ用。透明な所の色も保つ（exact）ので、縁がにじまない。 */
import { rmSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { deliver, workOf } from "../workshop";

const root = workOf("creatures");
const made = Bun.spawnSync(
	["python3", "-B", join(import.meta.dir, "plants.py")],
	{
		stdout: "inherit",
		stderr: "inherit",
		env: { ...process.env, MODELS_WORK: root },
	},
);
if (made.exitCode !== 0) process.exit(made.exitCode ?? 1);
const raw = join(root, "check", "plants.rgba"),
	out = join(root, "glb", "plants.webp");
const pixels = Buffer.from(await Bun.file(raw).arrayBuffer());
const picture = () =>
	sharp(pixels, { raw: { width: 1024, height: 512, channels: 4 } });
let quality = 88;
for (; quality >= 30; quality -= 4) {
	await picture()
		.webp({
			quality,
			alphaQuality: 80,
			effort: 6,
			exact: true,
			smartSubsample: true,
		})
		.toFile(out);
	if (statSync(out).size <= 60 * 1024) break;
}
console.log(
	`plants.webp ${(statSync(out).size / 1024).toFixed(1)} KB、質 ${quality}`,
);
const seen = await sharp(out).ensureAlpha().png().toBuffer();
await sharp({
	create: {
		width: 1024,
		height: 512,
		channels: 4,
		background: { r: 92, g: 118, b: 134, alpha: 1 },
	},
})
	.composite([{ input: seen }])
	.png()
	.toFile(join(root, "check", "plants.png"));
rmSync(raw);
deliver("creatures", "plants.webp");
