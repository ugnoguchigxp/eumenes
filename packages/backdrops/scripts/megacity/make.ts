/**
 * The megacity's props: build them in Blender, pack them as GLB, check the files and take pictures.
 *   bun packages/backdrops/scripts/megacity/make.ts [name...] [--work <directory>] [--no-render]
 *
 * A file holds two meshes, `<name>_near` and `<name>_far`, in metres: +y up, +z the front, x = 0 the
 * middle; the back of a wall prop at z = 0, the foot of a floor prop at y = 0. `COLOR_0` is its own
 * colour (linear) and, in alpha, how much of the placer's tint it takes. `TEXCOORD_0` is how much a
 * corner shines and how open it is (the baked shade). Blender is run one at a time.
 */
import {
	Document,
	NodeIO,
	type Accessor,
	type TypedArray,
} from "@gltf-transform/core";
import {
	EXTMeshoptCompression,
	KHRMeshQuantization,
} from "@gltf-transform/extensions";
import { quantize, reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";

type Vec = [number, number, number];
type Spec = {
	/** Width, height, depth; null where the width is not fixed (the lamp's post). */
	size: [number | null, number, number | null];
	near: number;
	far: number;
	/** Pieces that are laid end to end along this axis. */
	ends?: 0 | 1;
	/** Of the pictures. */
	tint: Vec;
	view: Vec;
};
const specs: Record<string, Spec> = {
	cooler: {
		size: [1.1, 0.95, 0.55],
		near: 1200,
		far: 120,
		tint: [0.5, 0.47, 0.4],
		view: [0.55, 0.28, 1],
	},
	pod: {
		size: [2.6, 2.5, 1.3],
		near: 1200,
		far: 120,
		tint: [0.42, 0.39, 0.36],
		view: [0.6, 0.02, 1],
	},
	lamp: {
		size: [null, 5.4, null],
		near: 1500,
		far: 150,
		tint: [0.3, 0.33, 0.36],
		view: [1, 0.05, 0.45],
	},
	vending: {
		size: [1.05, 1.85, 0.8],
		near: 1500,
		far: 150,
		tint: [0.33, 0.12, 0.13],
		view: [0.5, 0.3, 1],
	},
	stall: {
		size: [3.2, 2.7, 1.7],
		near: 3000,
		far: 300,
		tint: [0.4, 0.14, 0.12],
		view: [0.45, 0.22, 1],
	},
	bin: {
		size: [0.7, 1.05, 0.6],
		near: 1500,
		far: 150,
		tint: [1, 1, 1],
		view: [0.55, 0.5, 1],
	},
	pipes: {
		size: [1.2, 3.4, 0.4],
		near: 1500,
		far: 150,
		ends: 1,
		tint: [0.2, 0.3, 0.27],
		view: [0.6, 0.12, 1],
	},
	cables: {
		size: [3.2, 0.9, 0.25],
		near: 1500,
		far: 150,
		ends: 0,
		tint: [0.45, 0.34, 0.14],
		view: [0.3, 0.2, 1],
	},
};
const most = 40_000;
const shapes = ["near", "far"] as const;
type Shape = (typeof shapes)[number];
type Plain = {
	position: number[];
	normal: number[];
	color: number[];
	uv: number[];
	index: number[];
};

const here = import.meta.dir;
const root = resolve(here, "../../../..");
const assets = resolve(here, "../../src/parts/megacity/assets");
const pictures = join(
	root,
	"verification-reports/images/avatar-walk-cyberpunk/parts",
);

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

/** Packs the corners' numbers into bytes and joins corners that came out alike. */
function welded(from: Plain) {
	const seen = new Map<string, number>();
	const position: number[] = [];
	const normal: number[] = [];
	const color: number[] = [];
	const uv: number[] = [];
	const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
	const places: number[] = [];
	for (let i = 0; i < from.position.length / 3; i++) {
		const p = from.position.slice(3 * i, 3 * i + 3);
		const n = from.normal
			.slice(3 * i, 3 * i + 3)
			.map((v) => Math.round(v * 127));
		const c = from.color.slice(4 * i, 4 * i + 4).map(byte);
		const t = from.uv.slice(2 * i, 2 * i + 2).map(byte);
		const key = `${p.map((v) => Math.round(v * 2000))}|${n}|${c}|${t}`;
		let at = seen.get(key);
		if (at === undefined) {
			at = seen.size;
			seen.set(key, at);
			position.push(...p);
			normal.push(...n);
			color.push(...c);
			uv.push(...t);
		}
		places.push(at);
	}
	const index: number[] = [];
	for (let i = 0; i < from.index.length; i += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => places[from.index[i + k]!]!);
		if (a !== b && b !== c && c !== a) index.push(a!, b!, c!);
	}
	// (Corners that only dropped triangles used must not stay in the file.)
	const used = new Map<number, number>();
	for (const at of index) if (!used.has(at)) used.set(at, used.size);
	const keep = <T>(values: T[], width: number) =>
		[...used.keys()].flatMap((at) =>
			values.slice(at * width, (at + 1) * width),
		);
	return {
		position: new Float32Array(keep(position, 3)),
		normal: new Int8Array(keep(normal, 3)),
		color: new Uint8Array(keep(color, 4)),
		uv: new Uint8Array(keep(uv, 2)),
		index: new Uint16Array(index.map((at) => used.get(at)!)),
	};
}

async function pack(io: NodeIO, name: string, plain: Record<Shape, Plain>) {
	const document = new Document();
	const buffer = document.createBuffer();
	const scene = document.createScene(name);
	const accessor = (
		type: "SCALAR" | "VEC2" | "VEC3" | "VEC4",
		array: TypedArray,
		normalized = false,
	) =>
		document
			.createAccessor()
			.setBuffer(buffer)
			.setType(type)
			.setArray(array)
			.setNormalized(normalized);
	for (const shape of shapes) {
		const data = welded(plain[shape]);
		const primitive = document
			.createPrimitive()
			.setAttribute("POSITION", accessor("VEC3", data.position))
			.setAttribute("NORMAL", accessor("VEC3", data.normal, true))
			.setAttribute("COLOR_0", accessor("VEC4", data.color, true))
			.setAttribute("TEXCOORD_0", accessor("VEC2", data.uv, true))
			.setIndices(accessor("SCALAR", data.index));
		const mesh = document
			.createMesh(`${name}_${shape}`)
			.addPrimitive(primitive);
		scene.addChild(document.createNode(`${name}_${shape}`).setMesh(mesh));
	}
	await document.transform(
		quantize({
			pattern: /^POSITION$/,
			quantizePosition: 14,
			quantizationVolume: "scene",
			cleanup: false,
		}),
		reorder({ encoder: MeshoptEncoder, target: "size" }),
	);
	document.createExtension(KHRMeshQuantization).setRequired(true);
	document
		.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({
			method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
		});
	await io.write(join(assets, `${name}.glb`), document);
}

/** The values of an accessor as a shader would get them. */
function values(accessor: Accessor) {
	const out: number[] = [];
	const one: number[] = [];
	for (let i = 0; i < accessor.getCount(); i++)
		out.push(...accessor.getElement(i, one));
	return out;
}

function bounds({ position }: Plain) {
	const low: Vec = [Infinity, Infinity, Infinity];
	const high: Vec = [-Infinity, -Infinity, -Infinity];
	position.forEach((v, i) => {
		low[i % 3] = Math.min(low[i % 3]!, v);
		high[i % 3] = Math.max(high[i % 3]!, v);
	});
	return { low, high, size: high.map((v, i) => v - low[i]!) as Vec };
}

/** What stands at one end of a piece has to stand at the other too. */
function endsMeet(data: Plain, axis: 0 | 1, length: number) {
	const low = axis === 1 ? 0 : -length / 2;
	const at = (end: number) => {
		const found: number[][] = [];
		for (let i = 0; i < data.position.length / 3; i++) {
			const p = data.position.slice(3 * i, 3 * i + 3);
			if (Math.abs(p[axis]! - end) > 2e-3) continue;
			found.push([
				...p.filter((_, k) => k !== axis),
				...data.color.slice(4 * i, 4 * i + 4),
				...data.uv.slice(2 * i, 2 * i + 2),
			]);
		}
		return found;
	};
	const [first, last] = [at(low), at(low + length)];
	const alike = (a: number[], b: number[]) =>
		a.every((v, k) => Math.abs(v - b[k]!) <= (k < 2 ? 2e-3 : 0.04));
	return (
		first.length > 0 &&
		first.length === last.length &&
		first.every((a) => last.some((b) => alike(a, b))) &&
		last.every((a) => first.some((b) => alike(a, b)))
	);
}

/** Reads the written file back, as a browser would, and answers what is not as it has to be. */
async function check(io: NodeIO, name: string) {
	const spec = specs[name]!;
	const path = join(assets, `${name}.glb`);
	const faults: string[] = [];
	const must = (fine: boolean, fault: string) => {
		if (!fine) faults.push(fault);
	};
	const bytes = statSync(path).size;
	must(bytes <= most, `${bytes} bytes, over ${most}`);
	const file = readFileSync(path);
	const json = JSON.parse(
		file.subarray(20, 20 + file.readUInt32LE(12)).toString("utf8"),
	);
	must(
		json.extensionsRequired?.includes("EXT_meshopt_compression"),
		"not packed",
	);
	for (const key of ["images", "textures", "materials", "skins", "animations"])
		must(!json[key]?.length, `holds ${key}`);
	const document = await io.read(path);
	const nodes = document.getRoot().listNodes();
	const meshes = document.getRoot().listMeshes();
	must(
		meshes.map((mesh) => mesh.getName()).join() === `${name}_near,${name}_far`,
		"mesh names",
	);
	const read = {} as Record<Shape, Plain>;
	for (const shape of shapes) {
		const node = nodes.find((n) => n.getName() === `${name}_${shape}`);
		const primitives = node?.getMesh()?.listPrimitives() ?? [];
		if (!node || primitives.length !== 1) {
			faults.push(`${shape}: not one primitive`);
			continue;
		}
		const primitive = primitives[0]!;
		must(primitive.getMode() === 4, `${shape}: not triangles`);
		must(
			[...primitive.listSemantics()].sort().join() ===
				"COLOR_0,NORMAL,POSITION,TEXCOORD_0",
			`${shape}: attributes`,
		);
		const indices = primitive.getIndices();
		if (!indices) {
			faults.push(`${shape}: no index`);
			continue;
		}
		const matrix = node.getWorldMatrix();
		const position = values(primitive.getAttribute("POSITION")!).map(
			(_, i, all) => {
				const k = i % 3;
				const from = i - k;
				return (
					matrix[k]! * all[from]! +
					matrix[4 + k]! * all[from + 1]! +
					matrix[8 + k]! * all[from + 2]! +
					matrix[12 + k]!
				);
			},
		);
		const data: Plain = {
			position,
			normal: values(primitive.getAttribute("NORMAL")!),
			color: values(primitive.getAttribute("COLOR_0")!),
			uv: values(primitive.getAttribute("TEXCOORD_0")!),
			index: values(indices),
		};
		read[shape] = data;
		must(data.color.length / 4 === position.length / 3, `${shape}: no alpha`);
		for (const list of Object.values(data))
			must((list as number[]).every(Number.isFinite), `${shape}: not a number`);
		must(
			data.uv.every((v) => v >= 0 && v <= 1),
			`${shape}: TEXCOORD_0 outside 0..1`,
		);
		for (let i = 0; i < data.normal.length; i += 3)
			if (Math.abs(Math.hypot(...data.normal.slice(i, i + 3)) - 1) > 0.03) {
				faults.push(`${shape}: a normal is not of length 1`);
				break;
			}
		must(
			data.index.length / 3 <= spec[shape],
			`${shape}: ${data.index.length / 3} triangles, over ${spec[shape]}`,
		);
		if (spec.ends !== undefined)
			must(
				endsMeet(data, spec.ends, spec.size[spec.ends]!),
				`${shape}: the ends do not meet`,
			);
	}
	if (!read.near || !read.far) return { faults, read, bytes };
	const near = bounds(read.near);
	const far = bounds(read.far);
	const [w, h, d] = spec.size;
	for (const [axis, wanted] of [w, h, d].entries())
		if (wanted !== null)
			must(
				Math.abs(near.size[axis]! - wanted) <= wanted * 0.03,
				`size ${"xyz"[axis]}: ${near.size[axis]!.toFixed(3)} for ${wanted}`,
			);
	for (let axis = 0; axis < 3; axis++)
		must(
			Math.abs(far.size[axis]! - near.size[axis]!) <=
				Math.max(0.05, near.size[axis]! * 0.08),
			`far differs from near along ${"xyz"[axis]}: ${far.size[axis]!.toFixed(3)} for ${near.size[axis]!.toFixed(3)}`,
		);
	must(Math.abs(near.low[1]) <= 0.01, `lowest point at y ${near.low[1]}`);
	if (name === "lamp") {
		must(Math.abs(near.high[2] - 1.95) <= 0.06, `arm reaches ${near.high[2]}`);
		must(Math.abs(near.low[0] + near.high[0]) <= 0.01, "post off the middle");
		const plate: number[] = [];
		const { position, normal, uv } = read.near;
		for (let i = 0; i < position.length / 3; i++)
			if (uv[2 * i]! > 0.9 && normal[3 * i + 1]! < -0.9)
				plate.push(...position.slice(3 * i, 3 * i + 3));
		const light = bounds({ ...read.near, position: plate });
		must(
			Math.abs(light.low[1] - 5.24) < 0.01 &&
				Math.abs(light.size[0] - 0.3) < 0.02 &&
				Math.abs(light.size[2] - 1.2) < 0.03 &&
				Math.abs((light.low[2] + light.high[2]) / 2 - 1.1) < 0.02,
			`light plate: ${JSON.stringify(light)}`,
		);
	} else {
		must(
			near.low[2] >= -0.006 && near.low[2] <= d! * 0.03,
			`back at z ${near.low[2]}`,
		);
		must(Math.abs(near.low[0] + near.high[0]) <= w! * 0.03, "off the middle");
	}
	console.log(
		`${name}: ${bytes} bytes | ` +
			shapes
				.map(
					(shape) =>
						`${shape} ${read[shape].index.length / 3} triangles, ${read[shape].position.length / 3} corners`,
				)
				.join(" | ") +
			` | ${near.size.map((v) => v.toFixed(2)).join(" x ")} m, z ${near.low[2].toFixed(3)}..${near.high[2].toFixed(3)}`,
	);
	return { faults, read, bytes };
}

function previewShot(name: string, data: string, out: string) {
	const spec = specs[name]!;
	const near = bounds(JSON.parse(readFileSync(data, "utf8")).near);
	const [w, h, d] = near.size;
	const [vx, vy, vz] = spec.view;
	const length = Math.hypot(vx, vy, vz);
	// How wide one of them looks from there. They stand apart along x only: a wall is behind some.
	const seen = (w * vz + d * vx) / Math.hypot(vx, vz);
	const gap = Math.max(seen * 0.14, 0.12);
	const apart = ((seen + gap) * Math.hypot(vx, vz)) / vz / 2;
	const middle: Vec = [
		(near.low[0] + near.high[0]) / 2,
		(near.low[1] + near.high[1]) / 2,
		(near.low[2] + near.high[2]) / 2,
	];
	const lens = 70;
	const distance =
		Math.max(((2 * seen + gap) * lens) / 36, ((h + d * 0.3) * lens) / 24) *
			1.12 +
		d / 2;
	const wall =
		spec.size[2] !== null && !["vending", "stall", "bin"].includes(name);
	return {
		out,
		width: 1200,
		height: 800,
		lens,
		look: middle,
		eye: middle.map((v, i) => v + (spec.view[i]! / length) * distance),
		wall: wall ? -0.01 : null,
		floor: wall ? null : -0.005,
		items: shapes.map((shape, i) => ({
			file: data,
			shape,
			at: [i ? apart : -apart, 0, 0],
			tint: spec.tint,
		})),
	};
}

/** All of them beside each other, to see how large each is. */
function sheetShot(files: Record<string, string>, out: string) {
	const row: [name: string, x: number, y: number, z: number, turn?: number][] =
		[
			["lamp", -6.6, 0, 0.4],
			["stall", -4.0, 0, 0],
			["vending", -1.45, 0, 0],
			["bin", -0.3, 0, 0.3],
			["pipes", 1.0, 0, 0],
			["pod", 3.6, 1.7, 0],
			["cooler", 3.0, 0.45, 0],
			["cables", 3.6, 4.35, 0],
		];
	return {
		out,
		width: 1920,
		height: 1000,
		lens: 60,
		look: [-0.7, 2.55, 0],
		eye: [3.2, 3.4, 19.5],
		wall: -0.012,
		floor: -0.005,
		items: row
			.filter(([name]) => files[name])
			.map(([name, x, y, z]) => ({
				file: files[name],
				shape: "near",
				at: [x, y, z],
				tint: specs[name]!.tint,
			})),
	};
}

const args = process.argv.slice(2);
const flag = args.indexOf("--work");
const work = resolve(
	flag >= 0 ? args[flag + 1]! : join(tmpdir(), "megacity-props"),
);
const render = !args.includes("--no-render");
const named = args.filter(
	(a, i) => !a.startsWith("--") && !(flag >= 0 && i === flag + 1),
);
const names = named.length ? named : Object.keys(specs);
for (const name of names)
	if (!specs[name]) throw new Error(`no such prop: ${name}`);

const plainDirectory = join(work, "plain");
const readDirectory = join(work, "read");
for (const directory of [plainDirectory, readDirectory, assets, pictures])
	mkdirSync(directory, { recursive: true });

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
	.registerExtensions([KHRMeshQuantization, EXTMeshoptCompression])
	.registerDependencies({
		"meshopt.decoder": MeshoptDecoder,
		"meshopt.encoder": MeshoptEncoder,
	});

await blender("build.py", plainDirectory, ...names);
const bad: string[] = [];
const readFile = (name: string) => join(readDirectory, `${name}.json`);
for (const name of names) {
	await pack(
		io,
		name,
		JSON.parse(readFileSync(join(plainDirectory, `${name}.json`), "utf8")),
	);
	const { faults, read } = await check(io, name);
	writeFileSync(readFile(name), JSON.stringify(read));
	bad.push(...faults.map((fault) => `${name}: ${fault}`));
}

if (render) {
	const png = (name: string) => join(work, `${name}.png`);
	const shots = names.map((name) =>
		previewShot(name, readFile(name), png(name)),
	);
	const all = Object.keys(specs).filter((name) => existsSync(readFile(name)));
	const sheet = all.length === Object.keys(specs).length;
	if (sheet)
		shots.push(
			sheetShot(
				Object.fromEntries(all.map((name) => [name, readFile(name)])),
				png("sheet"),
			) as (typeof shots)[number],
		);
	const job = join(work, "job.json");
	writeFileSync(job, JSON.stringify({ shots }));
	await blender("render.py", job);
	for (const name of [...names, ...(sheet ? ["sheet"] : [])])
		await sharp(png(name))
			.jpeg({ quality: 90 })
			.toFile(join(pictures, `${name}.jpg`));
}

if (bad.length) {
	console.error(bad.join("\n"));
	process.exit(1);
}
