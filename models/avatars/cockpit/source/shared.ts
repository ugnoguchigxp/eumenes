/** One r56 mesh set and one armature. Preserve the original bind pose, skinned
 * surfaces, animation samples, expressions and controls. Seat-only changes
 * are standard glTF morph targets and explicit tracks for fixed joints. */
import { root, io, unpack, rewrite } from "./motion-pack";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import { join } from "node:path";
import assert from "node:assert/strict";

const read = async (name) =>
	Buffer.from(await Bun.file(join(root, name)).arrayBuffer());
const base = await read("AI-Maid-san-r56-thin.glb"),
	seat = await read("AI-Maid-san-Pilot-thin.glb");
const [normal, pilot] = [unpack(base), unpack(seat)];
const [A, B] = await Promise.all(
	[base, seat].map(async (b) => (await io.readBinary(b)).getRoot()),
);
const g = structuredClone(normal.g);
const work = join(root, "work");
const names = (src) => src.g.nodes.map((n) => n.name);
assert.deepEqual(names(normal), names(pilot));
assert.deepEqual(normal.g.skins[0].joints, pilot.g.skins[0].joints);
assert.deepEqual(
	A.listSkins()[0].getInverseBindMatrices().getArray(),
	B.listSkins()[0].getInverseBindMatrices().getArray(),
);

const ids: number[] = [];
g.accessors = [];
for (const [i, a] of normal.g.accessors.entries())
	if (!normal.motion.has(i)) ids[i] = g.accessors.push(structuredClone(a)) - 1;
for (const m of g.meshes)
	for (const p of m.primitives) {
		if (p.indices != null) p.indices = ids[p.indices];
		for (const dict of [p.attributes, ...(p.targets ?? [])])
			for (const k of Object.keys(dict)) dict[k] = ids[dict[k]];
	}
for (const s of g.skins)
	if (s.inverseBindMatrices != null)
		s.inverseBindMatrices = ids[s.inverseBindMatrices];

const extra = new Map<number, Buffer>();
function delta(values: Float32Array, pos: boolean) {
	// Only new shape keys use the EXPONENTIAL filter. Decode to obtain exact bounds.
	const n = values.length / 3;
	const peak = values.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
	const bits = Math.max(
		3,
		Math.min(24, Math.ceil(Math.log2(peak)) + (pos ? 23 : 17)),
	);
	const filtered = MeshoptEncoder.encodeFilterExp(
		values,
		n,
		12,
		bits,
		"SharedComponent",
	);
	const blob = Buffer.from(
		MeshoptEncoder.encodeVertexBufferLevel(filtered, n, 12, 3, 0),
	);
	const decoded = new Float32Array(n * 3);
	MeshoptDecoder.decodeGltfBuffer(
		new Uint8Array(decoded.buffer),
		n,
		12,
		blob,
		"ATTRIBUTES",
		"EXPONENTIAL",
	);
	const min = [Infinity, Infinity, Infinity],
		max = [-Infinity, -Infinity, -Infinity];
	let err = 0;
	for (const [j, v] of decoded.entries()) {
		min[j % 3] = Math.min(min[j % 3], v);
		max[j % 3] = Math.max(max[j % 3], v);
		err = Math.max(err, Math.abs(values[j] - v));
	}
	assert(err <= (pos ? 0.00000055 : 0.000034));
	const index = g.bufferViews.length;
	g.bufferViews.push({
		buffer: 1,
		byteLength: values.byteLength,
		byteStride: 12,
		target: 34962,
		extensions: {
			EXT_meshopt_compression: {
				buffer: 0,
				byteLength: blob.length,
				byteStride: 12,
				mode: "ATTRIBUTES",
				filter: "EXPONENTIAL",
				count: n,
			},
		},
	});
	extra.set(index, blob);
	return (
		g.accessors.push({
			bufferView: index,
			type: "VEC3",
			componentType: 5126,
			count: n,
			...(pos ? { min, max } : {}),
		}) - 1
	);
}
function attr(R, i, key) {
	const a = R.listNodes()[i].getMesh().listPrimitives()[0].getAttribute(key);
	const values = a.getArray();
	if (a.getNormalized()) {
		assert(values instanceof Int16Array);
		return Float32Array.from(values, (x) => Math.max(-1, x / 32767));
	}
	assert(values instanceof Float32Array);
	return values;
}
const mesh = (i) => g.meshes[g.nodes[i].mesh];
function morph(i: number, name: string, dp: Float32Array, dn?: Float32Array) {
	const m = mesh(i),
		p = m.primitives[0];
	assert(
		m.primitives.length === 1 &&
			g.accessors[p.attributes.POSITION].count === dp.length / 3,
	);
	m.extras ??= {};
	m.extras.targetNames ??= [];
	m.weights ??= [];
	p.targets ??= [];
	assert(
		m.weights.length === p.targets.length &&
			m.extras.targetNames.length === m.weights.length,
	);
	m.extras.targetNames.push(name);
	m.weights.push(0);
	p.targets.push({
		POSITION: delta(dp, true),
		...(dn ? { NORMAL: delta(dn, false) } : {}),
	});
}
const dress = [0, 9, 11, 12, 13, 39, 42, 43, 52];
for (const i of dress) {
	const diff = (key) => {
		const x = attr(A, i, key),
			y = attr(B, i, key);
		assert(x.length === y.length);
		return Float32Array.from(x, (v, j) => y[j] - v);
	};
	morph(i, "Seated", diff("POSITION"), i === 52 ? undefined : diff("NORMAL"));
}
const curves = await Bun.file(join(work, "shared-grip.json")).json();
const grip = new Float32Array(
	await Bun.file(join(work, "shared-grip.bin")).arrayBuffer(),
);
const unit = attr(A, 41, "POSITION").length;
const components = grip.length / (unit * 2);
assert(components === curves.motion_cockpit_voyage[1][0].length);
for (let k = 0; k < components; k++) {
	const pos = new Float32Array(unit),
		norm = new Float32Array(unit);
	for (let j = 0; j < unit; j++) {
		pos[j] = grip[2 * (k * unit + j)];
		norm[j] = grip[2 * (k * unit + j) + 1];
	}
	morph(41, "Grip_" + String(k + 1).padStart(2, "0"), pos, norm);
}
const views = new Map();
for (const clip of normal.g.animations)
	for (const s of clip.samplers) {
		views.set("times", normal.g.accessors[s.input].bufferView);
		const a = normal.g.accessors[s.output];
		views.set(a.type, a.bufferView);
	}
const motion = new Set<number>(),
	blocks = new Map();
const raw = (id) => blocks.get(id);
function stream(values, type) {
	const data =
		values instanceof Float32Array ? values : Float32Array.from(values);
	assert(data.every(Number.isFinite));
	const time = type === "times";
	const id =
		g.accessors.push({
			type: time ? "SCALAR" : type,
			count: data.length / { times: 1, SCALAR: 1, VEC4: 4, VEC3: 3 }[type],
			componentType: 5126,
			bufferView: views.get(type),
			...(time ? { min: [data[0]], max: [data.at(-1)] } : {}),
		}) - 1;
	motion.add(id);
	blocks.set(id, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
	return id;
}
function values(src, id) {
	const v = src.raw(id);
	return new Float32Array(v.buffer, v.byteOffset, v.byteLength / 4);
}
g.animations = [];
for (const src of [normal, pilot])
	for (const original of src.g.animations) {
		const clip = structuredClone(original);
		g.animations.push(clip);
		const duration = src.g.accessors[original.samplers[0].input].max[0];
		const present = new Set();
		const add = (node, path, t, data) => {
			const key = node + "/" + path;
			assert(!present.has(key));
			present.add(key);
			const type = { weights: "SCALAR", rotation: "VEC4", translation: "VEC3" }[
				path
			];
			const width =
				path === "weights"
					? mesh(node).weights.length
					: path === "rotation"
						? 4
						: 3;
			assert.equal(t.length * width, data.length);
			assert.equal(Math.fround(t.at(-1)), duration);
			const sampler =
				clip.samplers.push({
					input: stream(t, "times"),
					output: stream(data, type),
				}) - 1;
			clip.channels.push({ target: { node, path }, sampler });
		};
		clip.samplers = [];
		clip.channels = [];
		for (const ch of original.channels) {
			const { node, path } = ch.target;
			const s = original.samplers[ch.sampler];
			assert((s.interpolation ?? "LINEAR") === "LINEAR");
			const t = values(src, s.input);
			let v = values(src, s.output);
			if (src === normal && path === "weights" && dress.includes(node)) {
				const w = v.length / t.length;
				const ext = new Float32Array(v.length + t.length);
				for (let j = 0; j < t.length; j++)
					ext.set(v.subarray(j * w, (j + 1) * w), j * (w + 1));
				v = ext;
			}
			add(node, path, t, v);
		}
		if (src === normal) continue;
		const fixed = (i, path, pose) =>
			add(i, path, [0, duration], [...pose, ...pose]);
		// The original seated GLB stored its permanent posture as the node defaults.
		// Make it explicit for every standalone cockpit action in the shared rig.
		for (const i of g.skins[0].joints)
			for (const path of ["translation", "rotation"]) {
				if (present.has(i + "/" + path)) continue;
				const rest = path === "translation" ? [0, 0, 0] : [0, 0, 0, 1];
				const from = g.nodes[i][path] ?? rest,
					to = pilot.g.nodes[i][path] ?? rest;
				if (to.some((x, j) => Math.abs(from[j] - x) > 1e-9)) fixed(i, path, to);
			}
		for (const i of dress) {
			const state = mesh(i).weights.slice();
			state[state.length - 1] = 1;
			fixed(i, "weights", state);
		}
		const [times, gripWeights] = curves[clip.name];
		add(41, "weights", times, gripWeights.flat());
	}
g.extras.formaControls.motions.push(...pilot.g.extras.formaControls.motions);
g.extras.flight = pilot.g.extras.flight;
const data = rewrite({
	...normal,
	g,
	motion,
	raw,
	packed: (i) => extra.get(i) ?? normal.packed(i),
	rebuild: true,
});
const test = unpack(data);
assert.equal(test.metrics.clips, 52);
for (let i = 0; i < normal.g.bufferViews.length; i++)
	if (!normal.vids.has(i)) assert(normal.packed(i).equals(test.packed(i)));
const doc = await io.readBinary(data);
assert.equal(doc.getRoot().listMeshes().length, A.listMeshes().length);
assert.equal(doc.getRoot().listAnimations().length, 52);
for (const ext of doc.getRoot().listExtensionsUsed())
	if (ext.extensionName === "EXT_meshopt_compression") ext.dispose();
await io.write(join(work, "shared-plain.glb"), doc);
await Bun.write(join(work, "AI-Maid-san-52.glb"), data);
console.log(
	"Added morph bytes",
	Array.from(extra.values()).reduce((s, b) => s + b.length, 0),
	"shared",
	test.metrics,
);
