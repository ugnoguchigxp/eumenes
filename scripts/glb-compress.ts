/**
 * Make a GLB smaller without a difference the eye can see:
 *   bun scripts/glb-compress.ts <file.glb>... [--out <directory>]
 *
 * Vertex positions (and their morph deltas) stay 32-bit floats in the model's
 * own units, because the avatar shaders work in those units; they only snap to
 * a grid 2^18 steps across the model (0.015 mm for a figure 2 m tall), which
 * packs far better. Normals, colours, weights and texture coordinates go to
 * 16 bits, vertices are put in an order that packs well, the buffers are packed
 * with meshopt (the loader in web/src/components/domains/glb-scene.ts unpacks
 * them), and PNG pictures become lossless WebP when every pixel survives.
 * Compared pixel by pixel, a figure differs only along edges and hair strands.
 * A file that is already packed is left alone.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { type Document, NodeIO, type Primitive } from "@gltf-transform/core";
import {
	ALL_EXTENSIONS,
	EXTMeshoptCompression,
	EXTTextureWebP,
} from "@gltf-transform/extensions";
import { quantize, reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const bits = 16;
/** Everything but POSITION: a quantized position would rescale the model's own space. */
const quantized = /^(NORMAL|TANGENT|COLOR_\d+|WEIGHTS_\d+|TEXCOORD_\d+)$/;
const nothing = /^$/;
/** Steps across the model's extent that a position snaps to. */
const steps = 2 ** 18;
/** The step for morph deltas of normals, which are about one unit long. */
const normalStep = 2 ** -14;

type Json = { nodes?: Record<string, unknown>[] };

function primitives(document: Document): Primitive[] {
	return document
		.getRoot()
		.listMeshes()
		.flatMap((mesh) => mesh.listPrimitives());
}

/** Count each exact position: packing may change the order of vertices, never a position. */
function positionsOf(document: Document) {
	const seen = new Map<string, number>();
	let vertices = 0;
	let triangles = 0;
	for (const primitive of primitives(document)) {
		const position = primitive.getAttribute("POSITION");
		if (!position) continue;
		const values = position.getArray();
		if (!(values instanceof Float32Array))
			throw new Error("positions are no longer 32-bit floats");
		const words = new Uint32Array(
			values.buffer,
			values.byteOffset,
			values.length,
		);
		for (let i = 0; i < words.length; i += 3) {
			const key = `${words[i]},${words[i + 1]},${words[i + 2]}`;
			seen.set(key, (seen.get(key) ?? 0) + 1);
		}
		vertices += position.getCount();
		triangles +=
			(primitive.getIndices()?.getCount() ?? position.getCount()) / 3;
	}
	return { vertices, triangles, positions: seen };
}

function normalsOf(document: Document) {
	return primitives(document).map((primitive) => {
		const normal = primitive.getAttribute("NORMAL");
		if (!normal) return new Float32Array();
		const out = new Float32Array(normal.getCount() * 3);
		const one = [0, 0, 0];
		for (let i = 0; i < normal.getCount(); i++) {
			normal.getElement(i, one);
			out.set(one, i * 3);
		}
		return out;
	});
}

/** The largest angle, in degrees, any normal turned by. */
function turned(before: Float32Array[], after: Float32Array[]) {
	let worst = 0;
	before.forEach((from, at) => {
		const to = after[at];
		if (!to || to.length !== from.length)
			throw new Error("normals changed in number");
		for (let i = 0; i < from.length; i += 3) {
			const a = Math.hypot(from[i]!, from[i + 1]!, from[i + 2]!);
			const b = Math.hypot(to[i]!, to[i + 1]!, to[i + 2]!);
			if (!a || !b) continue;
			const cosine =
				(from[i]! * to[i]! +
					from[i + 1]! * to[i + 1]! +
					from[i + 2]! * to[i + 2]!) /
				(a * b);
			worst = Math.max(worst, Math.acos(Math.min(1, cosine)));
		}
	});
	return (worst * 180) / Math.PI;
}

function same(before: Map<string, number>, after: Map<string, number>) {
	if (before.size !== after.size) return false;
	for (const [key, count] of before) if (after.get(key) !== count) return false;
	return true;
}

/** Round every value to a multiple of `step`; answers the largest move. */
function snapped(values: unknown, step: number) {
	if (!(values instanceof Float32Array)) return 0;
	let moved = 0;
	for (let i = 0; i < values.length; i++) {
		const to = Math.round(values[i]! / step) * step;
		moved = Math.max(moved, Math.abs(to - values[i]!));
		values[i] = to;
	}
	return moved;
}

/** Snap positions and morph deltas to a power-of-two grid; answers the largest move of a position. */
function snap(document: Document) {
	let extent = 0;
	for (const primitive of primitives(document)) {
		const position = primitive.getAttribute("POSITION");
		if (!position) continue;
		const [low, high] = [
			position.getMinNormalized([]),
			position.getMaxNormalized([]),
		];
		for (let axis = 0; axis < 3; axis++)
			extent = Math.max(extent, Math.abs(low[axis]!), Math.abs(high[axis]!));
	}
	if (!extent) return { step: 0, moved: 0 };
	const step = 2 ** Math.ceil(Math.log2(extent * 2)) / steps;
	let moved = 0;
	const done = new Set<unknown>();
	const once = (values: unknown, by: number) => {
		if (!values || done.has(values)) return 0;
		done.add(values);
		return snapped(values, by);
	};
	for (const primitive of primitives(document)) {
		moved = Math.max(
			moved,
			once(primitive.getAttribute("POSITION")?.getArray(), step),
		);
		for (const target of primitive.listTargets()) {
			moved = Math.max(
				moved,
				once(target.getAttribute("POSITION")?.getArray(), step),
			);
			once(target.getAttribute("NORMAL")?.getArray(), normalStep);
		}
	}
	return { step, moved };
}

/** PNG to lossless WebP, kept only when it decodes to the very same pixels. */
async function repack(document: Document) {
	let saved = 0;
	let changed = 0;
	for (const texture of document.getRoot().listTextures()) {
		const image = texture.getImage();
		if (!image || texture.getMimeType() !== "image/png") continue;
		const source = sharp(image);
		const about = await source.metadata();
		if (about.depth !== "uchar" || about.icc) continue;
		const packed = await source
			.clone()
			.webp({ lossless: true, exact: true, effort: 6 })
			.toBuffer();
		if (packed.length >= image.length) continue;
		const [from, to] = await Promise.all([
			source.clone().ensureAlpha().raw().toBuffer(),
			sharp(packed).ensureAlpha().raw().toBuffer(),
		]);
		if (!from.equals(to)) continue;
		saved += image.length - packed.length;
		changed += 1;
		texture.setImage(new Uint8Array(packed)).setMimeType("image/webp");
	}
	if (changed) document.createExtension(EXTTextureWebP).setRequired(true);
	return { changed, saved };
}

/** The JSON part of a GLB and the bytes that follow it. */
function parts(bytes: Buffer) {
	if (
		bytes.readUInt32LE(0) !== 0x46546c67 ||
		bytes.readUInt32LE(16) !== 0x4e4f534a
	)
		throw new Error("not a GLB");
	const length = bytes.readUInt32LE(12);
	return {
		json: JSON.parse(bytes.subarray(20, 20 + length).toString("utf8")) as Json,
		rest: bytes.subarray(20 + length),
	};
}

/**
 * Writing rounds a node's placement (a scale of 1.000001 becomes none), which
 * moves bones by a hair. Put back every node's placement exactly as it was.
 */
function restorePlacement(original: Buffer, out: string) {
	const from = parts(original).json.nodes ?? [];
	const written = parts(readFileSync(out));
	const to = written.json.nodes ?? [];
	if (
		from.length !== to.length ||
		from.some((node, at) => node.name !== to[at]!.name)
	)
		throw new Error("the nodes changed in number or order");
	from.forEach((node, at) => {
		for (const key of ["translation", "rotation", "scale", "matrix"]) {
			if (key in node) to[at]![key] = node[key];
			else delete to[at]![key];
		}
	});
	const text = Buffer.from(JSON.stringify(written.json), "utf8");
	const json = Buffer.concat([
		text,
		Buffer.alloc((4 - (text.length % 4)) % 4, 0x20),
	]);
	const head = Buffer.alloc(20);
	head.writeUInt32LE(0x46546c67, 0);
	head.writeUInt32LE(2, 4);
	head.writeUInt32LE(20 + json.length + written.rest.length, 8);
	head.writeUInt32LE(json.length, 12);
	head.writeUInt32LE(0x4e4f534a, 16);
	writeFileSync(out, Buffer.concat([head, json, written.rest]));
}

async function compress(io: NodeIO, path: string, out: string) {
	const original = readFileSync(path);
	const document = await io.readBinary(new Uint8Array(original));
	if (
		document
			.getRoot()
			.listExtensionsUsed()
			.some(
				(extension) => extension.extensionName === "EXT_meshopt_compression",
			)
	) {
		console.log(`${path}: already packed, left alone`);
		return;
	}
	const grid = snap(document);
	const before = { ...positionsOf(document), normals: normalsOf(document) };
	const pictures = await repack(document);
	await document.transform(
		quantize({
			pattern: quantized,
			patternTargets: nothing,
			quantizeNormal: bits,
			quantizeColor: bits,
			quantizeWeight: bits,
			quantizeTexcoord: bits,
			cleanup: false,
		}),
	);
	// Measured before the vertices are put in a new order.
	const angle = turned(before.normals, normalsOf(document));
	await document.transform(
		reorder({ encoder: MeshoptEncoder, target: "size" }),
	);
	document
		.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({
			method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
		});
	await io.write(out, document);
	restorePlacement(original, out);

	// Read the written file back: this is what a browser will unpack.
	const after = positionsOf(await io.read(out));
	if (
		after.vertices !== before.vertices ||
		after.triangles !== before.triangles ||
		!same(before.positions, after.positions)
	)
		throw new Error(`${path}: the packed file does not hold the same shape`);
	console.log(
		`${path}: ${(original.length / 1e6).toFixed(1)} MB -> ${(statSync(out).size / 1e6).toFixed(1)} MB` +
			` | ${after.vertices} vertices and ${after.triangles} triangles` +
			` | positions on a grid of ${grid.step} units, moved by at most ${grid.moved.toExponential(2)}` +
			` | normals turned by at most ${angle.toFixed(4)} degrees` +
			` | ${pictures.changed} pictures to lossless WebP (-${(pictures.saved / 1e6).toFixed(1)} MB)`,
	);
}

const args = process.argv.slice(2);
const flag = args.indexOf("--out");
const directory = flag >= 0 ? args[flag + 1] : undefined;
const files = args.filter(
	(_, at) => !(flag >= 0 && (at === flag || at === flag + 1)),
);
if (!files.length || (flag >= 0 && !directory))
	throw new Error(
		"usage: bun scripts/glb-compress.ts <file.glb>... [--out <directory>]",
	);
if (directory) mkdirSync(directory, { recursive: true });
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({
		"meshopt.decoder": MeshoptDecoder,
		"meshopt.encoder": MeshoptEncoder,
	});
for (const file of files)
	await compress(
		io,
		resolve(file),
		directory ? join(resolve(directory), basename(file)) : resolve(file),
	);
