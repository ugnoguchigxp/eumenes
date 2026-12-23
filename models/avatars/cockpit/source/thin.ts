/** Adaptively thin the original r56/Pilot linear animation curves.
 * Time, exact retained samples, clip boundaries, rigs, morphs and surface data
 * are preserved. Joint groups can share input streams without baking new poses.
 */
import { root, rewrite, unpack } from "./motion-pack";
import { join } from "node:path";
import { Quaternion } from "three";
import assert from "node:assert/strict";

const sources = [
	["AI-Maid-san-Pilot.glb", "AI-Maid-san-Pilot"],
	["../maid/gait/AI-Maid-san.glb", "AI-Maid-san-r56"],
];
const read = async (name: string) =>
	Buffer.from(await Bun.file(join(root, name)).arrayBuffer());
const floats = (b: Buffer) =>
	new Float32Array(b.buffer, b.byteOffset, b.length / 4);
type Track = {
	node: number;
	name: string;
	path: string;
	id: number;
	v: Float32Array;
	w: number;
	t: Float32Array;
	budget: number;
	group: string;
	keys?: number[];
};
const isFinger = /^(Thumb|Index|Middle|Ring|Little)/;
const isArm = /^(Shoulder|UpperArm|ElbowFold|Forearm|Twist|Wrist)/;
const isLeg = /^(Thigh|Shin|Foot|Toe)/;
const isTip = /^(Ahoge|Bob|Hair|Ribbon)/;
const isHip = /^(Hips|Root)/;
const isBack = /^(Spine|Chest|Thorax)/;
function tracks(src, clip): Track[] {
	const pilot = clip.name.startsWith("motion_cockpit_");
	const gait = ["motion_walk", "motion_run"].includes(clip.name);
	const byId = new Map(clip.channels.map((c) => [c.sampler, c.target]));
	const inputs = clip.samplers.map((s) => floats(src.raw(s.input)));
	return clip.samplers.map((s, id) => {
		const { node, path } = byId.get(id) as any;
		const name = src.g.nodes[node].name.replace(/_JNT$/, "");
		const v = floats(src.raw(s.output)),
			t = inputs[id],
			w = v.length / t.length;
		assert(
			Number.isInteger(w) &&
				t.length >= 2 &&
				t.every((x, i) => isFinite(x) && (!i || x > t[i - 1])),
		);
		assert(v.every(isFinite));
		assert((s.interpolation ?? "LINEAR") === "LINEAR");
		const side = name.slice(-1);
		let group: string, budget: number;
		if (path === "weights") {
			group = w === 25 ? "face" : "cloth";
			budget = group === "face" ? 0.008 : 0.002;
		} else if (path === "translation") {
			group = isHip.test(name) || isLeg.test(name) ? "stance" : "move";
			budget = gait ? 0.00006 : pilot ? 0.0001 : 0.00014;
		} else {
			assert(path === "rotation" && w === 4);
			if (isFinger.test(name)) {
				group = "digits" + side;
				budget = pilot ? 0.006 : 0.009;
			} else if (isArm.test(name)) {
				group = "arm" + side;
				budget =
					(pilot ? 0.00095 : 0.0025) *
					(/^(Wrist|Twist|ElbowFold)/.test(name) ? 1.9 : 1);
			} else if (isBack.test(name)) {
				group = "back";
				budget = pilot ? 0.00068 : 0.00145;
			} else if (isLeg.test(name) || isHip.test(name)) {
				group = "stance";
				budget = gait ? 0.00038 : 0.0008;
			} else if (/^Head|^Neck/.test(name)) {
				group = "gaze";
				budget = 0.002;
			} else if (isTip.test(name)) {
				group = "hair";
				budget = 0.005;
			} else {
				group = "dress";
				budget = 0.0036;
			}
		}
		return { node, name, path, v, t, id, w, group, budget };
	});
}
const qa = new Quaternion(),
	qb = new Quaternion(),
	qc = new Quaternion();
function error(c: Track, start: number, end: number, k: number) {
	const { path, t, v, w } = c;
	const f = (t[k] - t[start]) / (t[end] - t[start]);
	if (path === "rotation") {
		qa.fromArray(v, start * 4).normalize();
		qb.fromArray(v, end * 4).normalize();
		qc.fromArray(v, k * 4).normalize();
		qa.slerp(qb, f);
		const d = Math.min(1, Math.abs(qa.dot(qc)));
		return 2 * Math.acos(d);
	}
	let worst = 0;
	for (let j = 0; j < w; j++) {
		const d = Math.abs(
			v[w * k + j] - (v[w * start + j] * (1 - f) + v[w * end + j] * f),
		);
		worst = path === "weights" ? Math.max(worst, d) : worst + d * d;
	}
	return path === "weights" ? worst : Math.sqrt(worst);
}
function pins(clip, list: Track[]) {
	const { group, t } = list[0],
		last = t.length - 1;
	const keep = new Set([0, last]);
	if (group === "face") {
		// Keep every extremum and both edges of an expression hold.
		const { v, w } = list[0];
		for (let j = 0; j < w; j++) {
			for (let i = 1; i < last; i++) {
				const a = v[w * (i - 1) + j],
					b = v[w * i + j],
					c = v[w * (i + 1) + j];
				if (
					(b - a) * (c - b) <= 0 &&
					Math.max(Math.abs(b - a), Math.abs(c - b)) > 1e-6
				)
					keep.add(i);
			}
		}
	}
	if (clip.name.startsWith("motion_cockpit_") && group !== "face") {
		const begin = clip.extras.timelineStart;
		const stops = clip.name.endsWith("_cruise")
			? [6, 10, 18]
			: [6, 10, 14, 17, 18, 22, 27];
		for (let i = 1; i < last; i++) {
			const sec = begin + t[i];
			if (stops.some((b) => Math.abs(sec - b) < 1e-5)) keep.add(i);
			if (
				["back", "move", "armR", "digitsR"].includes(group) &&
				((sec >= 7 && sec < 7.67) || (sec >= 8 && sec < 8.68))
			)
				keep.add(i);
		}
	}
	if (
		(clip.name === "motion_walk" || clip.name === "motion_run") &&
		group === "stance"
	) {
		// Preserve the two support transfers. Keep extra ankle samples near them.
		for (let i = 0; i <= last; i++)
			if (i % (last / 2) <= 1 || i % (last / 2) >= last / 2 - 1) keep.add(i);
	}
	return Array.from(keep).sort((a, b) => a - b);
}
function select(clip, curves: Track[]) {
	const groups = new Map<string, Track[]>();
	for (const c of curves) {
		const end = c.t.length - 1;
		assert(
			c.t.length === curves[0].t.length &&
				c.t.every((v, i) => v === curves[0].t[i]),
		);
		// Endpoint-only sampling is exact for constant support and rest channels.
		let flat = true;
		for (let i = 1; i < end && flat; i++) flat = error(c, 0, end, i) < 1e-7;
		if (flat) {
			c.keys = [0, end];
			continue;
		}
		if (!groups.has(c.group)) groups.set(c.group, []);
		groups.get(c.group)!.push(c);
	}
	function schedule(list: Track[]) {
		const required = pins(clip, list);
		const kept = [0];
		function split(lo: number, hi: number) {
			let index = -1,
				max = 1;
			for (const c of list) {
				for (let k = lo + 1; k < hi; k++) {
					const d = error(c, lo, hi, k) / c.budget;
					if (d > max) {
						max = d;
						index = k;
					}
				}
			}
			if (index !== -1) {
				split(lo, index);
				split(index, hi);
			} else kept.push(hi);
		}
		for (let j = 1; j < required.length; j++)
			split(required[j - 1], required[j]);
		return kept;
	}
	for (const list of groups.values()) {
		// Try joint-specific schedules as well as a shared time axis. Use an
		// estimated GLB cost to avoid excess timing accessors for short curves.
		const shared = schedule(list);
		for (const c of list) c.keys = shared;
		// Shared times keep support changes and coordinated hand gestures together.
		// They also let the shorter pilot clips reuse the full voyage streams.
		if (
			list.length === 1 ||
			list[0].group === "stance" ||
			clip.name.startsWith("motion_cockpit_") ||
			clip.name === "motion_greeting" ||
			clip.name.startsWith("motion_lab_")
		)
			continue;
		const families = [new Map<string, Track[]>()];
		for (const c of list) {
			const key = schedule([c]).join(",");
			if (!families[0].has(key)) families[0].set(key, []);
			families[0].get(key)!.push(c);
		}
		if (list[0].group.startsWith("digits")) {
			const byJoint = new Map<string, Track[]>();
			for (const c of list) {
				const key = c.name.at(-3)!;
				if (!byJoint.has(key)) byJoint.set(key, []);
				byJoint.get(key)!.push(c);
			}
			families.push(byJoint);
		}
		const cost = (n: number, k: number) => 128 + k * (3 + 10 * n);
		let best = cost(list.length, shared.length);
		for (const parts of families) {
			const options = Array.from(parts.values(), (sub) => ({
				sub,
				keys: schedule(sub),
			}));
			const local = options.reduce(
				(sum, { sub, keys }) => sum + cost(sub.length, keys.length),
				0,
			);
			if (local < best) {
				best = local;
				for (const { sub, keys } of options) for (const c of sub) c.keys = keys;
			}
		}
	}
}
function thin(source: Buffer) {
	const src = unpack(source);
	const g = structuredClone(src.g);
	const ids: number[] = [];
	g.accessors = [];
	for (const [i, a] of src.g.accessors.entries())
		if (!src.motion.has(i)) ids[i] = g.accessors.push(a) - 1;
	for (const m of g.meshes)
		for (const p of m.primitives) {
			if (p.indices != null) p.indices = ids[p.indices];
			for (const dict of [p.attributes, ...(p.targets ?? [])])
				for (const key of Object.keys(dict)) dict[key] = ids[dict[key]];
		}
	for (const s of g.skins)
		if (s.inverseBindMatrices != null)
			s.inverseBindMatrices = ids[s.inverseBindMatrices];
	const motion = new Set<number>(),
		bytes = new Map<number, Buffer>();
	const timing =
		src.g.accessors[src.g.animations[0].samplers[0].input].bufferView;
	function accessor(index, values: Float32Array, time = false) {
		const orig = src.g.accessors[index],
			type = orig.type;
		const count = values.length / { SCALAR: 1, VEC3: 3, VEC4: 4 }[type]!;
		const def = {
			type,
			count,
			componentType: 5126,
			bufferView: time ? timing : orig.bufferView,
			...(time ? { min: [values[0]], max: [values.at(-1)] } : {}),
		};
		const id = g.accessors.push(def) - 1;
		motion.add(id);
		bytes.set(
			id,
			Buffer.from(values.buffer, values.byteOffset, values.byteLength),
		);
		return id;
	}
	for (const clip of g.animations) {
		const curves = tracks(src, clip);
		select(clip, curves);
		for (const { id, v, w, t, keys } of curves) {
			const s = clip.samplers[id];
			const values = new Float32Array(w * keys!.length);
			for (const [j, i] of keys!.entries())
				values.set(v.subarray(i * w, (i + 1) * w), j * w);
			s.input = accessor(
				s.input,
				Float32Array.from(keys!, (i) => t[i]),
				true,
			);
			s.output = accessor(s.output, values);
		}
	}
	return rewrite({
		...src,
		g,
		motion,
		rebuild: true,
		raw: (i: number) => bytes.get(i),
	});
}
export { sources, read, tracks, error, thin };
if (import.meta.main)
	for (const [input, name] of sources) {
		const source = await read(input);
		const output = thin(source);
		const result = unpack(output);
		console.log(name, result.metrics);
		await Bun.write(join(root, "work", name + "-thin.glb"), output);
	}
