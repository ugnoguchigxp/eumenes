/**
 * The hangar's machine: builds it in Blender (./build.py), packs its files and checks them (./specs.ts).
 *   bun packages/backdrops/scripts/hangar/make.ts [file...] [--packed]
 * With names only those are built anew; with `--packed` what Blender wrote the last time is packed again.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { partNames } from "../../src/parts/hangar/machines";
import { packed, ready, type Built } from "../megacity/glb";
import { blender, workOf } from "../workshop";
import { faultsOf } from "./specs";

const raw = join(workOf("hangar"), "raw");
const assets = join(import.meta.dir, "../../src/parts/hangar/assets");
mkdirSync(assets, { recursive: true });
const wanted = process.argv.slice(2).filter((name) => !name.startsWith("--"));
for (const name of wanted)
	if (!(partNames as readonly string[]).includes(name))
		throw new Error(`no such file: ${name}`);
if (!process.argv.includes("--packed")) {
	const run = await blender("hangar", join(import.meta.dir, "build.py"), [raw, ...wanted], {
		gigabytes: 8,
		seconds: 540,
	});
	console.log(run.said);
	if (run.code) process.exit(1);
}
await ready();
const files: Record<string, Uint8Array> = {};
for (const name of partNames) {
	const built: Built = JSON.parse(readFileSync(join(raw, `${name}.json`), "utf8"));
	files[name] = packed(name, built, 0.24);
	writeFileSync(join(assets, `${name}.glb`), files[name]);
}
const faults = await faultsOf(files);
if (faults.length) {
	console.error(faults.join("\n"));
	process.exit(1);
}
