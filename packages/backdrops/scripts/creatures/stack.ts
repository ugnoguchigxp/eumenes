/** bun stack.ts <出力名> <名前…> : check/<名前>.png を縦に並べて1枚にする。 */
import sharp from "sharp";
import { workOf } from "../workshop";
import { join } from "node:path";
const [out, ...names] = process.argv.slice(2),
	root = join(workOf("creatures"), "check");
const pics = await Promise.all(
	names.map((n) =>
		sharp(join(root, `${n}.png`)).toBuffer({ resolveWithObject: true }),
	),
);
const w = Math.max(...pics.map((p) => p.info.width));
let y = 0;
const at = pics.map((p) => {
	const top = y;
	y += p.info.height;
	return { input: p.data, left: 0, top };
});
await sharp({
	create: { width: w, height: y, channels: 3, background: "#000" },
})
	.composite(at)
	.png()
	.toFile(join(root, `${out}.png`));
console.log(join(root, `${out}.png`));
