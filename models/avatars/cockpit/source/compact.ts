/** Minimal GLB writer for the rigid assets. Coordinates from Blender are in mm.
 * Float animation data and packed geometry are independent. Quantization is applied
 * only to a mesh child, so the original motion in metres remains interchangeable.
 */
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export const root = join(import.meta.dir, "..");
export const work = join(root, "work");
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const digest = (data: Uint8Array) =>
	createHash("sha256").update(data).digest("hex");
const align = (n: number) => (n + 3) & ~3;
const put32 = (v: number) => {
	let b = Buffer.alloc(4);
	b.writeUInt32LE(v);
	return b;
};
export const meshExt = "EXT_meshopt_compression";
export const quant = "KHR_mesh_quantization";
export const unlit = "KHR_materials_unlit";
export const solid = {
	pbrMetallicRoughness: { metallicFactor: 0.25, roughnessFactor: 0.43 },
};
export const glow = {
	extensions: { [unlit]: {} },
	doubleSided: true,
	pbrMetallicRoughness: { metallicFactor: 0 },
};
export const beam = { ...glow, alphaMode: "BLEND" };
export class Builder {
	g: any = {
		asset: { version: "2.0" },
		extensionsUsed: [meshExt, quant, unlit],
		extensionsRequired: [meshExt, quant],
		accessors: [],
		bufferViews: [],
		materials: [solid, glow],
		meshes: [],
		nodes: [],
		scenes: [{ nodes: [0] }],
		scene: 0,
		animations: [],
	};
	batches = new Map<string, any>();
	seen = new Map<string, number>();
	geometry = new Map<string, number>();
	report: any = {};
	factor: number;
	constructor(factor = 10) {
		this.factor = factor;
	}
	node(obj: any, parent?: number) {
		const i = this.g.nodes.push(obj) - 1;
		if (parent !== undefined) (this.g.nodes[parent].children ??= []).push(i);
		return i;
	}
	data(key: string, mode: string, source: Uint8Array, stride: number) {
		let bucket = this.batches.get(key);
		if (!bucket) {
			bucket = { id: this.batches.size, mode, stride, bytes: 0, parts: [] };
			this.batches.set(key, bucket);
		}
		const pos = { bufferView: bucket.id, byteOffset: bucket.bytes };
		bucket.parts.push(source);
		bucket.bytes += source.length;
		return pos;
	}
	acc(desc: any) {
		return this.g.accessors.push(desc) - 1;
	}
	motion(values: number[], size: number) {
		const bytes = Buffer.from(new Float32Array(values).buffer);
		const key = size + "#" + digest(bytes);
		const prev = this.seen.get(key);
		if (prev !== undefined) return prev;
		const p = this.data("motion" + size, "ATTRIBUTES", bytes, size * 4);
		const id = this.acc({
			...p,
			count: values.length / size,
			componentType: 5126,
			type: size === 1 ? "SCALAR" : "VEC" + size,
			...(size === 1
				? { min: [Math.fround(values[0])], max: [Math.fround(values.at(-1)!)] }
				: {}),
		});
		this.seen.set(key, id);
		return id;
	}
	clip(name: string, extras?: any) {
		const clip: any = { name, extras, samplers: [], channels: [] };
		this.g.animations.push(clip);
		return (node: number, path: string, times: number[], data: number[]) => {
			const size = path === "rotation" ? 4 : 3;
			assert(
				times.length * size === data.length &&
					times.every((t, i) => (i === 0 ? t >= 0 : t > times[i - 1])),
			);
			assert(data.every(Number.isFinite));
			const input = this.motion(times, 1);
			const output = this.motion(data, size);
			clip.channels.push({
				sampler: clip.samplers.push({ input, output }) - 1,
				target: { node, path },
			});
		};
	}
	// Each batch uses flat face normals and a linear RGBA palette. Vertices are shared at edges.
	attach(parent: number, chunks: any[], name?: string) {
		const primitiveData = [];
		for (let material = 0; material < this.g.materials.length; material++) {
			const map = new Map<string, number>(),
				points: number[][] = [],
				indices: number[] = [];
			const lo = [Infinity, Infinity, Infinity],
				hi = lo.map((x) => -x);
			for (const c of chunks)
				if (c.material === material) {
					const remap = c.points.map((pt: number[], i: number) => {
						const p = pt.map((x) => Math.round(x * this.factor));
						const rgba = c.colors ? c.colors[i] : c.color;
						assert(
							p.length === 3 &&
								p.every((x) => Number.isFinite(x) && Math.abs(x) <= 32767),
						);
						assert(
							rgba.length === 4 &&
								rgba.every(
									(x: number) => Number.isInteger(x) && x >= 0 && x <= 255,
								),
						);
						const data = p.concat(rgba);
						const key = data.join(",");
						if (!map.has(key)) {
							map.set(key, points.length);
							points.push(data);
						}
						return map.get(key);
					});
					for (let i = 0; i < c.indices.length; i += 3) {
						let a = remap[c.indices[i]],
							b = remap[c.indices[i + 1]],
							d = remap[c.indices[i + 2]];
						assert([a, b, d].every(Number.isInteger));
						if (a !== b && a !== d && b !== d) indices.push(a, b, d);
					}
				}
			if (!indices.length) continue;
			const order = new Uint32Array(indices);
			const [remap, count] = MeshoptEncoder.reorderMesh(order, true, true);
			const buf = Buffer.alloc(count * 12);
			assert(count < 65536);
			for (let i = 0; i < points.length; i++) {
				const at = remap[i] * 12;
				if (at >= buf.length) continue;
				for (let k = 0; k < 3; k++) {
					const x = points[i][k];
					buf.writeInt16LE(x, at + k * 2);
					lo[k] = Math.min(lo[k], x);
					hi[k] = Math.max(hi[k], x);
				}
				for (let j = 0; j < 4; j++) buf[at + 8 + j] = points[i][3 + j];
			}
			const tri = Buffer.from(new Uint16Array(order).buffer);
			primitiveData.push({ buf, tri, lo, hi, count, material });
		}
		assert(primitiveData.length);
		const key = primitiveData
			.map((d) => [d.material, digest(d.buf), digest(d.tri)].join("/"))
			.join("+");
		let idx = this.geometry.get(key);
		if (idx === undefined) {
			const primitives = primitiveData.map(
				({ buf, tri, lo, hi, count, material }) => {
					const vr = this.data("vertices", "ATTRIBUTES", buf, 12);
					const p = this.acc({
						...vr,
						componentType: 5122,
						normalized: true,
						count,
						type: "VEC3",
						min: lo,
						max: hi,
					});
					const col = this.acc({
						...vr,
						byteOffset: vr.byteOffset + 8,
						componentType: 5121,
						normalized: true,
						count,
						type: "VEC4",
					});
					const ix = this.acc({
						...this.data("triangles", "TRIANGLES", tri, 2),
						componentType: 5123,
						count: tri.length / 2,
						type: "SCALAR",
					});
					return {
						attributes: { POSITION: p, COLOR_0: col },
						indices: ix,
						material,
					};
				},
			);
			idx = this.g.meshes.push({ primitives }) - 1;
			this.geometry.set(key, idx);
		}
		const scale = 32767 / (1000 * this.factor);
		return this.node({ name, mesh: idx, scale: [scale, scale, scale] }, parent);
	}
	finish() {
		const g = this.g;
		const chunks: Buffer[] = [];
		let src = 0,
			dst = 0;
		for (const [key, { parts, bytes, mode, stride }] of this.batches) {
			const buffer = Buffer.concat(parts);
			assert.equal(buffer.length, bytes);
			const count = bytes / stride;
			const pack =
				mode === "ATTRIBUTES"
					? MeshoptEncoder.encodeVertexBufferLevel(buffer, count, stride, 3, 0)
					: MeshoptEncoder.encodeGltfBuffer(buffer, count, stride, mode, 0);
			const copy = new Uint8Array(bytes);
			MeshoptDecoder.decodeGltfBuffer(copy, count, stride, pack, mode);
			if (mode === "ATTRIBUTES") assert.equal(Buffer.compare(buffer, copy), 0);
			else {
				const a = new Uint16Array(buffer.buffer, buffer.byteOffset, count),
					b = new Uint16Array(copy.buffer);
				for (let i = 0; i < count; i += 3) {
					assert(
						[0, 1, 2].some((k) =>
							[0, 1, 2].every((j) => a[i + j] === b[i + ((j + k) % 3)]),
						),
					);
				}
			}
			const view: any = {
				buffer: 1,
				byteOffset: dst,
				byteLength: bytes,
				extensions: {
					[meshExt]: {
						buffer: 0,
						byteOffset: src,
						byteLength: pack.length,
						byteStride: stride,
						count,
						mode,
					},
				},
			};
			if (key === "vertices") {
				view.target = 34962;
				view.byteStride = stride;
			}
			if (key === "triangles") view.target = 34963;
			g.bufferViews.push(view);
			this.report[key] = pack.length;
			dst += align(bytes);
			src += align(pack.length);
			chunks.push(
				Buffer.from(pack),
				Buffer.alloc(align(pack.length) - pack.length),
			);
		}
		g.buffers = [
			{ byteLength: src },
			{ byteLength: dst, extensions: { [meshExt]: { fallback: true } } },
		];
		const header = Buffer.from(JSON.stringify(g));
		const json = Buffer.concat([
			header,
			Buffer.alloc(align(header.length) - header.length, 32),
		]);
		const glb = Buffer.concat([
			Buffer.from("glTF"),
			put32(2),
			put32(28 + json.length + src),
			put32(json.length),
			Buffer.from("JSON"),
			json,
			put32(src),
			Buffer.from("BIN\0"),
			...chunks,
		]);
		const prs = g.meshes.flatMap((m) => m.primitives);
		Object.assign(this.report, {
			json: json.length,
			bytes: glb.length,
			positions: prs.reduce(
				(s, p) => s + g.accessors[p.attributes.POSITION].count,
				0,
			),
			faces: prs.reduce((s, p) => s + g.accessors[p.indices].count / 3, 0),
			calls: g.nodes.reduce(
				(s, n) => s + (g.meshes[n.mesh]?.primitives.length ?? 0),
				0,
			),
			motions: g.animations.length,
		});
		return glb;
	}
}
