/** bun make.ts [ID…] : Blender で作り、詰めて確かめ、部品が使っている種類は assets/ へ写し、並べて撮る（KINDS="shape beat" で撮る種類を選ぶ）。
 *  その前に dry.py が Blender を使わずに計算の間違いを調べる。Blender の決まりは ../workshop.ts。 */
import { join } from "node:path";
import { blender, watched } from "../workshop";
import { birds } from "./pack";

const here = import.meta.dir;
const asked = process.argv.slice(2);
const ids = asked.length ? asked : birds;
const dry = await watched(["python3", "-B", join(here, "dry.py"), ...ids], {
	gigabytes: 2,
	seconds: 60,
});
if (dry.code) {
	console.log(dry.why, dry.lines.join("\n"));
	process.exit(1);
}
const made = await blender("birds", join(here, "birds.py"), ids, {
	gigabytes: 3,
	seconds: 90,
});
console.log(made.said + (made.why ? `\n✗ ${made.why}` : ""));
if (made.code) process.exit(1);
const run = (...command: string[]) =>
	Bun.spawn(["bun", ...command], { stdout: "inherit", stderr: "inherit" })
		.exited;
if (await run(join(here, "pack.ts"), ...ids)) process.exit(1);
const kinds = process.env.KINDS?.split(" ") ?? [];
for (const id of ids) await run(join(here, "look.ts"), id, ...kinds);
