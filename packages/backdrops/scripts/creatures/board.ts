/** bun board.ts <出力名> <列数> <場面> <ID…> : 1種類1枚ずつ撮って、名前付きの一覧にする（look.ts を使う。Blender は使わない）。 */
import sharp from "sharp";
import { workOf } from "../workshop";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
const [out, cols, scene, ...ids] = process.argv.slice(2),
	root = join(workOf("creatures"), "check"),
	columns = Number(cols),
	w = 450,
	h = 254;
const folder = mkdtempSync(join(root, "board-")),
	label = folder.split("/").pop()!;
const failed: string[] = [];
await Promise.all(
	[0, 1].map(async (lane) => {
		for (const id of ids.filter((_, i) => i % 2 === lane)) {
			const p = Bun.spawn(
				["bun", join(import.meta.dir, "look.ts"), id, `${label}/${id}`, scene!],
				{ stdout: "ignore", stderr: "pipe" },
			);
			if (await p.exited)
				failed.push(
					`${id}: ${(await new Response(p.stderr).text()).slice(-200)}`,
				);
		}
	}),
);
const tiles = await Promise.all(
	ids.map(async (id, i) => {
		const file = join(folder, `${id}.png`),
			name = Buffer.from(
				`<svg width="${w}" height="20"><rect width="${w}" height="20" fill="black" fill-opacity="0.6"/><text x="6" y="15" font-size="13" font-family="Helvetica" fill="white">${id}</text></svg>`,
			);
		return {
			input: await sharp(await sharp(file).resize(w, h).png().toBuffer())
				.composite([{ input: name, left: 0, top: 0 }])
				.png()
				.toBuffer(),
			left: (i % columns) * w,
			top: Math.floor(i / columns) * h,
		};
	}),
);
await sharp({
	create: {
		width: w * columns,
		height: h * Math.ceil(ids.length / columns),
		channels: 3,
		background: "#000",
	},
})
	.composite(tiles)
	.png()
	.toFile(join(root, `${out}.png`));
rmSync(folder, { recursive: true });
console.log(join(root, `${out}.png`), failed.join("\n"));
