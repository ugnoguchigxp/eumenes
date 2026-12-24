/**
 * Builds a town's props in Blender, packs them as GLB (./megacity/glb.ts) and checks the files.
 * (The megacity's own are made by ./megacity/make.ts.)
 *
 * A file holds a prop near by, some way off and from afar, in metres: +y up, +z the front, x = 0 the
 * middle; the back of a wall prop at z = 0, the foot at y = 0. Blender is run one at a time.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Box3, Vector3, type BufferGeometry } from "three";
import { distances, readProp, Stuff } from "../src/parts/megacity/load";
import { packed, ready, type Built } from "./megacity/glb";

export type Spec = {
	/** Width, height, depth. */
	size: [number, number, number];
	/** It hangs from its back on; all the others stand about their middles. */
	wall?: true;
	/** Pieces that are laid end to end along x. */
	ends?: 0;
	/** How many of the near one's triangles are left some way off. */
	share?: number;
	/** How far off its size it may be, in metres: what grows is never quite as large as another time. */
	loose?: number;
	/** How many bytes its file may have, where that is not what the others may. */
	most?: number;
};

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
			script,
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
function endsMeet(shape: BufferGeometry, length: number) {
	const position = shape.getAttribute("position");
	const at = (end: number) => {
		const found: [number, number][] = [];
		for (let i = 0; i < position.count; i++) {
			corner.fromBufferAttribute(position, i);
			if (Math.abs(corner.x - end) < 2e-3) found.push([corner.y, corner.z]);
		}
		return found;
	};
	const [first, last] = [at(-length / 2), at(length / 2)];
	const met = (from: [number, number][], to: [number, number][]) =>
		from.every(([y, z]) =>
			to.some(([v, w]) => Math.abs(y - v) < 3e-3 && Math.abs(z - w) < 3e-3),
		);
	return first.length > 0 && met(first, last) && met(last, first);
}

/** Reads the file as a browser does, and answers what is not as it has to be. */
async function check(
	name: string,
	spec: Spec,
	bytes: Uint8Array,
	most: number,
) {
	const { size, wall, ends, loose: free } = spec;
	const allowed = spec.most ?? most;
	const faults: string[] = [];
	const must = (fine: boolean, fault: string) => {
		if (!fine) faults.push(`${name}: ${fault}`);
	};
	must(bytes.length <= allowed, `${bytes.length} bytes, over ${allowed}`);
	const shapes = await readProp(name, bytes.slice().buffer);
	const counts: number[] = [];
	let footprint = "";
	for (const distance of distances) {
		const shape = shapes[distance];
		counts.push(shape.getIndex()!.count / 3);
		for (const attribute of Object.values(shape.attributes))
			must(
				[...attribute.array].every(Number.isFinite),
				`${distance}: not a number`,
			);
		const look = shape.getAttribute("aLook");
		for (let i = 0; i < look.count; i++)
			if (Math.floor(look.getX(i)) === Stuff.picture) {
				faults.push(`${name}: ${distance}: a picture`);
				break;
			}
		if (ends !== undefined)
			must(endsMeet(shape, size[ends]), `${distance}: the ends do not meet`);
		const box = new Box3().setFromBufferAttribute(
			shape.getAttribute("position") as never,
		);
		const over = box.getSize(new Vector3()).toArray();
		const loose = distance === "far" ? 0.4 : 0.05;
		for (const [k, wanted] of size.entries())
			must(
				Math.abs(over[k]! - wanted) <=
					Math.max(distance === "far" ? 0.1 : 0.05, wanted * loose, free ?? 0),
				`${distance}: ${over[k]!.toFixed(3)} along ${"xyz"[k]} for ${wanted}`,
			);
		must(Math.abs(box.min.y) <= 0.03, `${distance}: its foot at ${box.min.y}`);
		if (wall)
			must(
				box.min.z >= -0.02 && box.min.z <= 0.06,
				`${distance}: its back at ${box.min.z}`,
			);
		const centre = box.getCenter(new Vector3());
		if (distance === "near") {
			must(Math.abs(centre.x) <= (free ?? 0.03), `its middle at x ${centre.x}`);
			if (!wall)
				must(
					Math.abs(centre.z) <= (free ?? 0.04),
					`its middle at z ${centre.z}`,
				);
			footprint = `x ${box.min.x.toFixed(3)}..${box.max.x.toFixed(3)}, z ${box.min.z.toFixed(3)}..${box.max.z.toFixed(3)}, height ${box.max.y.toFixed(3)}`;
		}
	}
	const [near, mid, far] = counts as [number, number, number];
	must(mid < near * 0.4, `mid has ${mid} of ${near} triangles`);
	must(far < mid * 0.5, `far has ${far} triangles to mid's ${mid}`);
	console.log(
		`${name}: ${bytes.length} bytes, triangles ${counts.join(" / ")}, ${footprint}`,
	);
	return faults;
}

/**
 * Makes the props of `town` (scripts/<town>/build.py into src/parts/<town>/assets), those that the command
 * line names or all: `[name...] [--work <directory>]`. No file may be larger than `most` bytes,
 * or than its own spec says.
 */
export async function makeProps(
	town: string,
	specs: Readonly<Record<string, Spec>>,
	most: number,
) {
	const assets = resolve(import.meta.dir, `../src/parts/${town}/assets`);
	const args = process.argv.slice(2);
	const flag = args.indexOf("--work");
	const work = resolve(
		flag >= 0 ? args[flag + 1]! : join(tmpdir(), `${town}-props`),
	);
	const named = args.filter(
		(a, i) => !a.startsWith("--") && !(flag >= 0 && i === flag + 1),
	);
	const names = named.length ? named : Object.keys(specs);
	for (const name of names)
		if (!specs[name]) throw new Error(`no such prop: ${name}`);
	for (const directory of [work, assets])
		if (!existsSync(directory)) mkdirSync(directory, { recursive: true });

	await ready();
	await blender(join(import.meta.dir, town, "build.py"), work, ...names);
	const bad: string[] = [];
	for (const name of names) {
		const spec = specs[name]!;
		const built: Built = JSON.parse(
			readFileSync(join(work, `${name}.json`), "utf8"),
		);
		const bytes = packed(name, built, spec.share ?? 0.24);
		writeFileSync(join(assets, `${name}.glb`), bytes);
		bad.push(...(await check(name, spec, bytes, most)));
	}
	if (bad.length) {
		console.error(bad.join("\n"));
		process.exit(1);
	}
}
