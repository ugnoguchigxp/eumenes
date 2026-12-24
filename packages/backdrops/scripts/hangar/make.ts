/**
 * The hangar's machine, its goods and what lies in the scrapyard: builds them in Blender (./build.py, ./goods.py,
 * ./wrecks.py and ./smelter.py), packs their files and checks them (./specs.ts).
 *   bun packages/backdrops/scripts/hangar/make.ts [file...] [--packed]
 * With names only those are built anew; with `--packed` what Blender wrote the last time is packed again.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { goodNames } from "../../src/parts/hangar/goods";
import { partNames } from "../../src/parts/hangar/machines";
import { smelterNames } from "../../src/parts/hangar/smelter";
import { wreckNames } from "../../src/parts/hangar/wrecks";
import { packed, ready, type Built } from "../megacity/glb";
import { blender, workOf } from "../workshop";
import { faultsOf } from "./specs";

const raw = join(workOf("hangar"), "raw");
const assets = join(import.meta.dir, "../../src/parts/hangar/assets");
mkdirSync(assets, { recursive: true });
const wanted = process.argv.slice(2).filter((name) => !name.startsWith("--"));
const makers: readonly [string, readonly string[]][] = [
	["build.py", partNames],
	["goods.py", goodNames],
	["wrecks.py", wreckNames],
	["smelter.py", smelterNames],
];
for (const name of wanted)
	if (!makers.some(([, names]) => names.includes(name)))
		throw new Error(`no such file: ${name}`);
if (!process.argv.includes("--packed"))
	for (const [script, names] of makers) {
		const own = wanted.filter((name) => names.includes(name));
		if (wanted.length && !own.length) continue;
		const run = await blender(
			"hangar",
			join(import.meta.dir, script),
			[raw, ...own],
			{ gigabytes: 8, seconds: 540 },
		);
		console.log(run.said);
		if (run.code) process.exit(1);
	}
await ready();
const files: Record<string, Uint8Array> = {};
for (const name of [
	...partNames,
	...goodNames,
	...wreckNames,
	...smelterNames,
]) {
	const built: Built = JSON.parse(
		readFileSync(join(raw, `${name}.json`), "utf8"),
	);
	// (Some way off a small thing has never fewer triangles than from afar.)
	const share = built.far.index.length / built.near.index.length;
	files[name] = packed(name, built, Math.min(1, Math.max(0.24, share * 1.1)));
	writeFileSync(join(assets, `${name}.glb`), files[name]);
}
const faults = await faultsOf(files);
if (faults.length) {
	console.error(faults.join("\n"));
	process.exit(1);
}
