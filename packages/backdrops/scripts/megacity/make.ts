/**
 * The megacity's props: build them in Blender, pack them as GLB (./glb.ts) and check the files.
 *   bun packages/backdrops/scripts/megacity/make.ts [name...] [--work <directory>]
 * ./look.ts takes their pictures in the street.
 *
 * A file holds a prop near by, some way off and from afar, in metres: +y up, +z the front, x = 0 the
 * middle; the back of a wall prop at z = 0, the foot of a floor prop at y = 0. Blender is run one at a
 * time, and no file is larger than 40,000 bytes.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Box3, Vector3, type BufferGeometry } from "three";
import type { PropName } from "../../src/parts/megacity/kinds";
import { distances, readProp } from "../../src/parts/megacity/load";
import { packed, ready, type Built } from "./glb";

type Spec = {
	/** Width, height, depth; null where it is not fixed (the lamp's arm). */
	size: [number | null, number, number | null];
	/** It stands about its middle, not from its back on. */
	middle?: true;
	/** Pieces that are laid end to end along this axis. */
	ends?: 0 | 1;
	/** How many of the near one's triangles are left some way off. */
	share?: number;
};
const specs: Record<PropName, Spec> = {
	cooler: { size: [1.1, 0.95, 0.55] },
	pod: { size: [2.6, 2.5, 1.3] },
	lamp: { size: [null, 5.4, null], middle: true },
	vending: { size: [1.0, 1.83, 0.55] },
	stall: { size: [3.2, 2.7, 1.7] },
	bin: { size: [0.75, 1.05, 0.6] },
	pipes: { size: [1.2, 3.4, 0.4], ends: 1 },
	cables: { size: [3.2, 0.9, 0.25], ends: 0 },
	stool: { size: [0.39, 0.66, 0.39], middle: true },
	table: { size: [0.62, 0.86, 0.62], middle: true },
	crate: { size: [0.62, 0.34, 0.7], middle: true },
	produce: { size: [0.62, 0.36, 0.7], middle: true },
	bollard: { size: [0.25, 0.95, 0.25], middle: true },
	cabinet: { size: [0.95, 1.72, 0.48] },
	rail: { size: [2.06, 1.05, 0.18], middle: true },
	planter: { size: [1.75, 0.98, 0.76], middle: true, share: 0.15 },
	potted: { size: [0.72, 0.92, 0.75], middle: true },
	cargo: { size: [1.05, 1.16, 0.85], middle: true },
	door: { size: [1.0, 2.15, 0.13] },
	meter: { size: [0.25, 0.42, 0.16] },
	sconce: { size: [1.1, 0.17, 0.26] },
};
const most = 40_000;
const here = import.meta.dir;
const assets = resolve(here, "../../src/parts/megacity/assets");

/** One Blender at a time: waits while any other runs. */
async function blender(script: string, ...args: string[]) {
	for (let waited = 0; ; waited += 5) {
		if (Bun.spawnSync(["pgrep", "-x", "Blender"]).exitCode !== 0) break;
		if (waited >= 900) throw new Error("another Blender has run too long");
		await Bun.sleep(5000);
	}
	const run = Bun.spawnSync(
		[
			process.env.BLENDER ?? "blender",
			"-b",
			"--factory-startup",
			"--python-exit-code",
			"1",
			"-P",
			join(here, script),
			"--",
			...args,
		],
		{ stdout: "pipe", stderr: "pipe" },
	);
	if (run.exitCode !== 0)
		throw new Error(
			`${script}: ${run.stdout.toString().slice(-3000)}\n${run.stderr.toString().slice(-3000)}`,
		);
}

const corner = new Vector3();
/** What stands at one end of a piece has to stand at the other too. */
function endsMeet(shape: BufferGeometry, axis: 0 | 1, length: number) {
	const low = axis === 1 ? 0 : -length / 2;
	const position = shape.getAttribute("position");
	const at = (end: number) => {
		const found: number[][] = [];
		for (let i = 0; i < position.count; i++) {
			const p = corner.fromBufferAttribute(position, i).toArray();
			if (Math.abs(p[axis]! - end) < 2e-3)
				found.push(p.filter((_, k) => k !== axis));
		}
		return found;
	};
	const [first, last] = [at(low), at(low + length)];
	const met = (from: number[][], to: number[][]) =>
		from.every((a) =>
			to.some((b) => a.every((v, k) => Math.abs(v - b[k]!) < 3e-3)),
		);
	return first.length > 0 && met(first, last) && met(last, first);
}

/** Reads the file as a browser does, and answers what is not as it has to be. */
async function check(name: PropName, bytes: Uint8Array) {
	const { size, middle, ends } = specs[name];
	const faults: string[] = [];
	const must = (fine: boolean, fault: string) => {
		if (!fine) faults.push(`${name}: ${fault}`);
	};
	must(bytes.length <= most, `${bytes.length} bytes, over ${most}`);
	const shapes = await readProp(name, bytes.slice().buffer);
	const counts: number[] = [];
	for (const distance of distances) {
		const shape = shapes[distance];
		counts.push(shape.getIndex()!.count / 3);
		for (const attribute of Object.values(shape.attributes))
			must(
				[...attribute.array].every(Number.isFinite),
				`${distance}: not a number`,
			);
		if (ends !== undefined && distance !== "mid")
			must(
				endsMeet(shape, ends, size[ends]!),
				`${distance}: the ends do not meet`,
			);
		const box = new Box3().setFromBufferAttribute(
			shape.getAttribute("position") as never,
		);
		const over = box.getSize(new Vector3()).toArray();
		const loose = distance === "far" ? 0.4 : 0.05;
		for (const [k, wanted] of size.entries())
			if (wanted !== null)
				must(
					Math.abs(over[k]! - wanted) <=
						Math.max(distance === "far" ? 0.1 : 0.05, wanted * loose),
					`${distance}: ${over[k]!.toFixed(3)} along ${"xyz"[k]} for ${wanted}`,
				);
		must(Math.abs(box.min.y) <= 0.03, `${distance}: its foot at ${box.min.y}`);
		if (!middle)
			must(
				box.min.z >= -0.02 && box.min.z <= 0.06,
				`${distance}: its back at ${box.min.z}`,
			);
	}
	console.log(
		`${name}: ${bytes.length} bytes, triangles ${counts.join(" / ")}`,
	);
	return faults;
}

const args = process.argv.slice(2);
const flag = args.indexOf("--work");
const work = resolve(
	flag >= 0 ? args[flag + 1]! : join(tmpdir(), "megacity-props"),
);
const named = args.filter(
	(a, i) => !a.startsWith("--") && !(flag >= 0 && i === flag + 1),
);
const names = (named.length ? named : Object.keys(specs)) as PropName[];
for (const name of names)
	if (!specs[name]) throw new Error(`no such prop: ${name}`);
for (const directory of [work, assets])
	if (!existsSync(directory)) mkdirSync(directory, { recursive: true });

await ready();
await blender("build.py", work, ...names);
const bad: string[] = [];
for (const name of names) {
	const built: Built = JSON.parse(
		readFileSync(join(work, `${name}.json`), "utf8"),
	);
	const bytes = packed(name, built, specs[name].share ?? 0.24);
	writeFileSync(join(assets, `${name}.glb`), bytes);
	bad.push(...(await check(name, bytes)));
}
if (bad.length) {
	console.error(bad.join("\n"));
	process.exit(1);
}
