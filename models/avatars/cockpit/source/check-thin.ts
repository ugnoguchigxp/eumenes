/** Validate decoded animations against both inputs at every source key and halfway
 * to the next key. All units in report are mm and degrees unless indicated. */
import { sources, read, tracks, error } from "./thin";
import { io, root, unpack } from "./motion-pack";
import { geometryData, motionData, imageData } from "../../tools/glb/audit";
import { join } from "node:path";
import assert from "node:assert/strict";
import { Quaternion, Vector3 } from "three";

function compareModel(before, after) {
	assert.deepEqual(before.vids, after.vids);
	for (const i of before.g.bufferViews.keys())
		if (!before.vids.has(i))
			assert(
				before.packed(i).equals(after.packed(i)),
				"Non-animation bytes in view " + i,
			);
	for (const k of [
		"asset",
		"nodes",
		"skins",
		"images",
		"materials",
		"textures",
		"scenes",
		"scene",
		"extras",
		"samplers",
		"extensionsUsed",
		"extensionsRequired",
		"extensions",
	]) {
		if (k !== "skins") assert.deepEqual(before.g[k], after.g[k]);
	}
	const definitions = (src) =>
		src.g.accessors.filter((_, i) => !src.motion.has(i));
	assert.deepEqual(definitions(before), definitions(after));
	assert.equal(before.metrics.channels, after.metrics.channels);
	assert.equal(before.metrics.clips, after.metrics.clips);
	assert(before.metrics.approxMotion > after.metrics.approxMotion);
}
function rig(g, clip, src) {
	const channels = clip.channels.map((c) => {
		const s = clip.samplers[c.sampler];
		const f = (id) => {
			const b = src.raw(id);
			return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
		};
		const t = f(s.input),
			v = f(s.output),
			w = v.length / t.length;
		const { node, path } = c.target;
		assert(
			t[0] === 0 &&
				t.every((x, k) => Number.isFinite(x) && (!k || x > t[k - 1])),
		);
		assert(v.every(Number.isFinite) && w % 1 === 0);
		assert.equal(s.interpolation ?? "LINEAR", "LINEAR");
		assert.equal(g.accessors[s.input].max[0], t.at(-1));
		if (path === "rotation")
			for (let i = 0; i < v.length; i += 4)
				assert(Math.abs(Math.hypot(...v.subarray(i, i + 4)) - 1) < 1e-4);
		return { t, v, w, node, path, i: 0, value: new Float64Array(w) };
	});
	const nodes = g.nodes.map((n) => ({
		p: new Vector3().fromArray(n.translation ?? [0, 0, 0]),
		q: new Quaternion().fromArray(n.rotation ?? [0, 0, 0, 1]),
		name: n.name.replace(/_JNT$/, ""),
		pos: new Vector3(),
		rot: new Quaternion(),
		children: n.children ?? [],
		parent: null,
	}));
	const ordered: any[] = [];
	function add(index, parent = null) {
		const n = nodes[index];
		n.parent = parent;
		ordered.push(n);
		n.children.forEach((i) => add(i, n));
	}
	assert(g.nodes.every((n) => !n.matrix && !n.scale));
	add(g.nodes.findIndex((n) => n.name === "Root_JNT"));
	assert(ordered.length >= g.skins[0].joints.length);
	const update = (time: number) => {
		for (const c of channels) {
			const { t, v, w, node, path, value } = c;
			while (c.i < t.length - 2 && time >= t[c.i + 1]) c.i++;
			const k = c.i,
				offset = w * k;
			const u = Math.min(1, Math.max(0, (time - t[k]) / (t[k + 1] - t[k])));
			if (path === "rotation") {
				Quaternion.slerpFlat(value, 0, v, offset, v, offset + w, u);
				nodes[node].q.fromArray(value).normalize();
			} else {
				for (let j = 0; j < w; j++)
					value[j] = v[offset + j] * (1 - u) + v[offset + j + w] * u;
				if (path === "translation") nodes[node].p.fromArray(value);
			}
		}
		for (const n of ordered) {
			n.rot.copy(n.q);
			n.pos.copy(n.p);
			if (n.parent) {
				n.rot.premultiply(n.parent.rot);
				n.pos.applyQuaternion(n.parent.rot).add(n.parent.pos);
			}
		}
	};
	return { ordered, channels, update };
}
function compareClip(old, next, id) {
	const clip = old.g.animations[id],
		c = next.g.animations[id];
	assert.equal(c.name, clip.name);
	assert.deepEqual(c.extras, clip.extras);
	assert.equal(c.channels.length, clip.channels.length);
	const a = rig(old.g, clip, old),
		b = rig(next.g, c, next);
	let keysBefore = 0,
		keysAfter = 0;
	const src = tracks(old, clip);
	for (const [k, ch] of clip.channels.entries()) {
		const original = a.channels[k],
			thin = b.channels[k];
		assert.deepEqual(ch.target, c.channels[k].target);
		keysBefore += original.t.length;
		keysAfter += thin.t.length;
		assert.equal(original.t.at(-1), thin.t.at(-1));
		assert(original.t.length >= thin.t.length);
		assert.equal(original.w, thin.w);
		const { t, v, w } = original;
		let start = 0;
		for (let j = 0; j < thin.t.length; j++) {
			const end = t.indexOf(thin.t[j], start);
			assert(end >= 0);
			assert.deepEqual(
				v.subarray(end * w, (end + 1) * w),
				thin.v.subarray(j * w, (j + 1) * w),
			);
			const ref = src[ch.sampler];
			for (let n = start + 1; n < end; n++)
				assert(error(ref, start, end, n) <= ref.budget + 1e-7);
			start = end;
		}
	}
	const t = a.channels[0].t,
		seconds = t.at(-1);
	const peaks: any = {};
	let count = 0,
		time = 0;
	const observe = (key: string, value: number, name: string) => {
		assert(Number.isFinite(value));
		if (!peaks[key] || value > peaks[key].value)
			peaks[key] = { value, name, time };
	};
	const pilot = clip.name === "motion_cockpit_voyage";
	const poses: any = {};
	const va = new Vector3(),
		vb = new Vector3();
	const samples = new Set<number>(t);
	for (let i = 1; i < t.length; i++) samples.add((t[i - 1] + t[i]) / 2);
	if (pilot) for (let i = 0; i <= 720; i++) samples.add(i / 24);
	for (time of Array.from(samples).sort((x, y) => x - y)) {
		a.update(time);
		b.update(time);
		count++;
		for (const [k, n] of a.ordered.entries()) {
			const m = b.ordered[k],
				name = n.name;
			const foot = /^(Toe|Foot)/.test(name);
			const finger = /^(Index|Middle|Ring|Little|Thumb)/.test(name);
			const hand = name.startsWith("Wrist");
			const head = name === "Head";
			const d = n.pos.distanceTo(m.pos) * 1000;
			observe("joint", d, name);
			if (foot || finger || hand || head) {
				const group = foot
					? "foot"
					: finger
						? "finger"
						: hand
							? "wrist"
							: "head";
				observe(group, d, name);
				// Additional probe at the face, shoe front and beyond the last knuckle.
				if (!hand) {
					const delta = foot
						? [0, -0.055, 0.14]
						: head
							? [0, 0.065, 0.096]
							: [0, 0, 0.02];
					va.fromArray(delta).applyQuaternion(n.rot).add(n.pos);
					vb.fromArray(delta).applyQuaternion(m.rot).add(m.pos);
					observe(group + "Probe", va.distanceTo(vb) * 1000, name);
				}
				if (
					pilot &&
					(finger || hand) &&
					name.endsWith("_R") &&
					((time >= 7.05 && time <= 7.61) || (time >= 8.03 && time <= 8.625))
				)
					observe("press", d, name);
			}
			observe("angle", (n.q.angleTo(m.q) * 180) / Math.PI, name);
		}
		for (const [k, ch] of a.channels.entries()) {
			const other = b.channels[k];
			if (ch.path === "weights") {
				for (let j = 0; j < ch.w; j++)
					observe(
						ch.w === 25 ? "faceWeight" : "clothWeight",
						Math.abs(ch.value[j] - other.value[j]),
						String(j),
					);
			}
			if (pilot && Number.isInteger(time * 24) && ch.path !== "weights") {
				const key =
					old.g.nodes[ch.node].name.replace(/_JNT$/, "") + "." + ch.path;
				(poses[key] ??= [])[Math.round(time * 24)] = Array.from(other.value);
			}
		}
	}
	return {
		data: { name: clip.name, keysBefore, keysAfter, seconds, count, peaks },
		poses,
	};
}
for (const [input, name] of sources) {
	const bytes = await read(input),
		output = await read("work/" + name + "-thin.glb");
	const old = unpack(bytes),
		next = unpack(output);
	compareModel(old, next);
	const x = await io.readBinary(bytes),
		y = await io.readBinary(output);
	for (const inspect of [geometryData, imageData])
		assert.deepEqual(inspect(x), inspect(y));
	assert.deepEqual(motionData(x).skins, motionData(y).skins);
	const clips = [],
		peaks: any = {};
	for (let i = 0; i < old.metrics.clips; i++) {
		const { data, poses } = compareClip(old, next, i);
		if (data.name === "motion_cockpit_voyage")
			await Bun.write(
				join(root, "work", "thin-poses.json"),
				JSON.stringify(poses),
			);
		for (const [k, peak] of Object.entries<any>(data.peaks)) {
			if (!peaks[k] || peak.value > peaks[k].value)
				peaks[k] = { ...peak, clip: data.name };
		}
		clips.push(data);
	}
	const sum = (key) => clips.reduce((a, b) => a + b[key], 0);
	const report = {
		old: old.metrics,
		lossless: unpack(await read(name + "-motion.glb")).metrics,
		new: next.metrics,
		before: sum("keysBefore"),
		after: sum("keysAfter"),
		compared: sum("count"),
		peaks,
		clips,
	};
	console.log(
		name,
		report.before,
		"->",
		report.after,
		"samples",
		report.compared,
	);
	for (const [k, p] of Object.entries<any>(peaks))
		console.log(k, p.value.toFixed(5), p.clip, p.name, p.time.toFixed(4));
	await Bun.write(
		join(root, "work", name + "-thin.json"),
		JSON.stringify(report, null, 2),
	);
	for (const ext of y.getRoot().listExtensionsUsed())
		if (ext.extensionName === "EXT_meshopt_compression") ext.dispose();
	await io.write(join(root, "work", name + "-thin-plain.glb"), y);
}
