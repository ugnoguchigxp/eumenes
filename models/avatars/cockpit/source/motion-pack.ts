/** Repack only animation data. Preserve every time, value, clip and target.
 * All non-animation binary ranges are copied verbatim, including sparse morph deltas.
 */
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { geometryData, motionData, imageData } from "../../tools/glb/audit";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const root = join(import.meta.dir, "..");
const io = new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const hash = (b: any) => createHash("sha256").update(b).digest("hex");
const u32 = (n: number) => {
	const b = Buffer.alloc(4);
	b.writeUInt32LE(n);
	return b;
};
const pad = (n: number) => (4 - (n % 4)) % 4;
const ext = "EXT_meshopt_compression";
const stride = { SCALAR: 4, VEC3: 12, VEC4: 16 };
function unpack(data: Buffer) {
	const jsonEnd = 20 + data.readUInt32LE(12);
	const g = JSON.parse(data.toString("utf8", 20, jsonEnd));
	const bin = data.subarray(jsonEnd + 8);
	const motion = new Set<number>(
		g.animations.flatMap((a) => a.samplers.flatMap((s) => [s.input, s.output])),
	);
	const vids = new Set<number>(
		Array.from(motion, (id) => g.accessors[id].bufferView),
	);
	const packed = (id: number) => {
		const view = g.bufferViews[id];
		const s = view.extensions?.[ext] ?? view;
		assert.equal(s.buffer, 0);
		return bin.subarray(s.byteOffset ?? 0, (s.byteOffset ?? 0) + s.byteLength);
	};
	const decoded = new Map();
	const view = (id: number) => {
		if (decoded.has(id)) return decoded.get(id);
		const b = packed(id),
			m = g.bufferViews[id].extensions?.[ext];
		if (!m) return b;
		assert.equal(m.mode, "ATTRIBUTES");
		const buf = Buffer.alloc(m.count * m.byteStride);
		MeshoptDecoder.decodeGltfBuffer(
			buf,
			m.count,
			m.byteStride,
			b,
			m.mode,
			m.filter,
		);
		decoded.set(id, buf);
		return buf;
	};
	const raw = (id: number): Buffer => {
		const a = g.accessors[id],
			begin = a.byteOffset ?? 0;
		assert(
			a.componentType === 5126 && stride[a.type] && !a.sparse && !a.normalized,
		);
		assert(!g.bufferViews[a.bufferView].byteStride);
		const buf = view(a.bufferView).subarray(
			begin,
			begin + a.count * stride[a.type],
		);
		assert.equal(buf.length, a.count * stride[a.type]);
		return buf;
	};
	for (const [i, a] of g.accessors.entries())
		if (!motion.has(i)) {
			for (const v of [
				a.bufferView,
				a.sparse?.indices?.bufferView,
				a.sparse?.values?.bufferView,
			])
				if (v != null) assert(!vids.has(v));
		}
	for (const image of g.images ?? []) assert(!vids.has(image.bufferView));
	const bytes = (x: any) => Buffer.byteLength(JSON.stringify(x));
	const payload = Array.from(vids, (i) => packed(i).length).reduce(
		(a, b) => a + b,
	);
	const overhead =
		bytes(g.animations) +
		Array.from(motion, (i) => bytes(g.accessors[i]) + 1).reduce(
			(a, b) => a + b,
		) +
		Array.from(vids, (i) => bytes(g.bufferViews[i]) + 1).reduce(
			(a, b) => a + b,
		);
	const metrics = {
		size: data.length,
		clips: g.animations.length,
		channels: g.animations.reduce((n, c) => n + c.channels.length, 0),
		payload,
		approxMotion: payload + overhead,
		accessors: motion.size,
	};
	return { g, motion, vids, raw, packed, metrics };
}
function rewrite(before) {
	const { motion, vids, raw, packed } = before;
	const g = structuredClone(before.g);
	const streams = new Map();
	for (const viewId of vids) {
		const ids = Array.from<number>(motion).filter(
			(i) => g.accessors[i].bufferView === viewId,
		);
		const step = stride[g.accessors[ids[0]].type];
		const space = Buffer.alloc(ids.reduce((n, i) => n + raw(i).length, 0));
		const offsets = new Map<string, number>();
		let cursor = 0;
		// The voyage already contains many of the shorter movements as contiguous slices.
		// Only share a slice when each original byte matches, down to the last float bit.
		for (const i of ids.sort(
			(a, b) => g.accessors[b].count - g.accessors[a].count,
		)) {
			const a = g.accessors[i],
				buf = raw(i);
			assert.equal(stride[a.type], step);
			const key = hash(buf);
			let at = offsets.get(key) ?? -1;
			if (at < 0) {
				const span = space.subarray(0, cursor);
				at = span.indexOf(buf);
				while (at >= 0 && at % step !== 0) at = span.indexOf(buf, at + 1);
				if (at < 0) {
					at = cursor;
					space.set(buf, cursor);
					cursor += buf.length;
				}
				offsets.set(key, at);
			}
			assert(space.subarray(at, at + buf.length).equals(buf));
			a.byteOffset = at;
			if (!at) delete a.byteOffset;
			if (a.normalized === false) delete a.normalized;
		}
		const sequence = space.subarray(0, cursor);
		const enc = Buffer.from(
			MeshoptEncoder.encodeVertexBufferLevel(
				sequence,
				cursor / step,
				step,
				3,
				0,
			),
		);
		const old = g.bufferViews[viewId];
		if (before.rebuild || enc.length < packed(viewId).length) {
			g.bufferViews[viewId] = {
				buffer: 1,
				byteLength: cursor,
				extensions: {
					[ext]: {
						buffer: 0,
						byteLength: enc.length,
						count: cursor / step,
						mode: "ATTRIBUTES",
						byteStride: step,
					},
				},
			};
			streams.set(viewId, enc);
		} else {
			for (const i of ids)
				g.accessors[i] = structuredClone(before.g.accessors[i]);
			g.bufferViews[viewId] = old;
		}
	}
	// Intern equal accessors and samplers; translate only their numerical references.
	const unique = [],
		ids = [],
		seen = new Map();
	for (const [i, a] of g.accessors.entries()) {
		if (!motion.has(i)) {
			ids.push(unique.push(a) - 1);
			continue;
		}
		const key = JSON.stringify(a);
		if (!seen.has(key)) seen.set(key, unique.push(a) - 1);
		ids.push(seen.get(key));
	}
	g.accessors = unique;
	for (const a of g.animations) {
		const fresh = [],
			map = new Map(),
			link = [];
		for (const s of a.samplers) {
			s.input = ids[s.input];
			s.output = ids[s.output];
			if (s.interpolation === "LINEAR") delete s.interpolation;
			const key = JSON.stringify(s);
			if (!map.has(key)) map.set(key, fresh.push(s) - 1);
			link.push(map.get(key));
		}
		a.samplers = fresh;
		for (const c of a.channels) c.sampler = link[c.sampler];
	}
	for (const m of g.meshes)
		for (const p of m.primitives) {
			if (p.indices != null) p.indices = ids[p.indices];
			for (const dict of [p.attributes, ...(p.targets ?? [])])
				for (const key of Object.keys(dict)) dict[key] = ids[dict[key]];
		}
	for (const skin of g.skins)
		if (skin.inverseBindMatrices != null)
			skin.inverseBindMatrices = ids[skin.inverseBindMatrices];
	const chunks = [];
	let size = 0,
		expanded = 0;
	for (const [i, v] of g.bufferViews.entries()) {
		const blob = streams.get(i) ?? packed(i);
		const storage = v.extensions?.[ext] ?? v;
		storage.byteOffset = size;
		assert.equal(blob.length, storage.byteLength);
		if (v.buffer === 1) {
			v.byteOffset = expanded;
			expanded += v.byteLength + pad(v.byteLength);
		}
		chunks.push(blob, Buffer.alloc(pad(blob.length)));
		size += blob.length + pad(blob.length);
	}
	g.buffers[0].byteLength = size;
	g.buffers[1].byteLength = expanded;
	const text = Buffer.from(JSON.stringify(g));
	const head = Buffer.concat([text, Buffer.alloc(pad(text.length), 32)]);
	return Buffer.concat([
		Buffer.from("glTF"),
		u32(2),
		u32(28 + head.length + size),
		u32(head.length),
		Buffer.from("JSON"),
		head,
		u32(size),
		Buffer.from("BIN\0"),
		...chunks,
	]);
}
async function check(source: Buffer, out: Buffer) {
	const old = unpack(source),
		next = unpack(out);
	assert(out.length < source.length);
	assert.deepEqual(old.vids, next.vids);
	for (const i of old.g.bufferViews.keys()) {
		if (!old.vids.has(i))
			assert(old.packed(i).equals(next.packed(i)), "model bytes " + i);
	}
	for (const tag of [
		"nodes",
		"materials",
		"images",
		"textures",
		"extras",
		"scenes",
		"extensionsUsed",
		"extensionsRequired",
		"asset",
	]) {
		assert.deepEqual(next.g[tag], old.g[tag]);
	}
	let keyed = 0;
	for (const [i, clip] of old.g.animations.entries()) {
		const c = next.g.animations[i];
		assert.equal(c.name, clip.name);
		assert.deepEqual(c.extras, clip.extras);
		assert.equal(c.channels.length, clip.channels.length);
		for (const [k, track] of clip.channels.entries()) {
			assert.deepEqual(track.target, c.channels[k].target);
			const a = clip.samplers[track.sampler],
				b = c.samplers[c.channels[k].sampler];
			for (const field of ["input", "output"])
				assert(old.raw(a[field]).equals(next.raw(b[field])));
			keyed += old.g.accessors[a.input].count;
		}
	}
	const x = await io.readBinary(source),
		y = await io.readBinary(out);
	for (const read of [geometryData, motionData, imageData])
		assert.deepEqual(read(x), read(y));
	return {
		old: old.metrics,
		new: next.metrics,
		keys: keyed,
		saved: source.length - out.length,
	};
}
export { root, io, unpack, rewrite };
if (import.meta.main)
	for (const [src, dst] of [
		["AI-Maid-san-Pilot.glb", "AI-Maid-san-Pilot-motion.glb"],
		["../maid/gait/AI-Maid-san.glb", "AI-Maid-san-r56-motion.glb"],
	]) {
		const data = Buffer.from(await Bun.file(join(root, src)).arrayBuffer());
		const output = rewrite(unpack(data));
		const stats = await check(data, output);
		console.log(dst, stats);
		await Bun.write(join(root, dst), output);
		await Bun.write(
			join(root, "work", dst + ".json"),
			JSON.stringify(stats, null, 2),
		);
	}
