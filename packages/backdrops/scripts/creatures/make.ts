/** bun make.ts <ID>… [--shape] : Blender で作り、圧縮して上限と照らし、合えば部品の assets/ へ写す。作り直しはこれ1つ。
 *  --shape は、つないで作る体（finish.py）を絵なしで素早く見るとき（写さない）。
 *  起動の前に dry.py が式を調べ、だめなら Blender を起動しない。Blender の決まりは ../workshop.ts。 */
import { join } from "node:path";
import { blender, watched, workOf } from "../workshop";

const here = import.meta.dir;
const args = process.argv.slice(2);
const ids = args.filter((arg) => !arg.startsWith("--"));
const shape = args.includes("--shape");
const good: string[] = [];
for (const id of ids) {
	const dry = await watched(
		["python3", "-B", join(here, "dry.py"), id],
		{ gigabytes: 2, seconds: 60 },
		{ MODELS_WORK: workOf("creatures") },
	);
	if (dry.code) {
		const said = dry.lines.filter((line) => line.trim()).slice(-12);
		console.log(
			`— ${id}\n✗ 起動前の検査で止めた（Blender は起動していない）${dry.why}\n${said.join("\n")}`,
		);
		continue;
	}
	const made = await blender(
		"creatures",
		join(here, `${id}.py`),
		[shape ? "shape" : "full"],
		{ gigabytes: 6, seconds: 240 },
	);
	console.log(
		`— ${id}  Blender ${made.seconds.toFixed(0)}秒、最大 ${made.used.toFixed(1)} GB${made.why ? `  ✗ 止めた：${made.why}` : ""}\n${made.said}`,
	);
	if (!made.code) good.push(id);
}
if (good.length && !shape) {
	const pack = Bun.spawn(["bun", join(here, "pack.ts"), ...good], {
		stdout: "inherit",
		stderr: "inherit",
	});
	if (await pack.exited) process.exit(1);
}
process.exit(good.length === ids.length ? 0 : 1);
