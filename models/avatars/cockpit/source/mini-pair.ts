import { Builder, root, work } from "./compact";
import { src, nodeName, get, hues, fixed, tidy } from "./mechanism";
import { baseData } from "./mini-base";
import { Quaternion } from "three";
import assert from "node:assert/strict";
import { join } from "node:path";
const parts = await Bun.file(join(work, "mini.json")).json();
const writer = new Builder(1);
const g = writer.g;
g.asset = { version: "2.0", copyright: src.asset.copyright };
g.extras = src.extras;
const ids = new Map();
for (const name of [
	"Cockpit",
	"Canopy",
	"Helm",
	"PanelKey1",
	"PanelKey2",
	"OrbitTrace",
	"OverheadTrace",
]) {
	const raw = src.nodes.find((n) => n.name === name);
	const parent =
		name === "Cockpit"
			? undefined
			: name === "OverheadTrace"
				? ids.get("Canopy")
				: 0;
	const node = writer.node(
		{ name, translation: tidy(raw.translation), rotation: tidy(raw.rotation) },
		parent,
	);
	ids.set(name, node);
	writer.factor = name.startsWith("PanelKey") ? 10 : name === "Helm" ? 2 : 1;
	const chunks = parts
		.filter(([p]) => (name === "Cockpit" ? fixed.includes(p) : p === name))
		.map(([region, c, pts, indices]) => ({
			region,
			material: c >= 16 ? 1 : 0,
			points:
				region === "Deck"
					? pts.map(([x, y, z]) => [x, Math.floor(y + 0.0001), z])
					: pts,
			indices,
			color: hues.get(c),
		}));
	writer.attach(node, chunks);
}
for (const [idx, clip] of src.animations.entries()) {
	const add = writer.clip(clip.name, clip.extras);
	for (const ch of clip.channels) {
		const s = clip.samplers[ch.sampler],
			path = ch.target.path;
		const name = nodeName(ch.target.node),
			node = ids.get(name);
		if (node === undefined) continue;
		const t = get(s.input),
			out = get(s.output),
			width = out.length / t.length;
		const val = (i: number) => out.slice(i * width, i * width + width);
		if (!idx)
			g.nodes[node][path] = val(0).map((x) => Math.round(x * 1e7) / 1e7);
		const same = (i: number, v: number[]) =>
			val(i).every((x, j) => Math.abs(x - v[j]) < 1e-7);
		if (t.every((_, i) => same(i, g.nodes[node][path]))) continue;
		let keep = [0];
		if (name.endsWith("Trace")) {
			let a = 0;
			for (let i = 1; i < t.length; i++) {
				const q = val(i),
					p = val(i - 1);
				const da =
					2 *
					Math.acos(
						Math.min(1, Math.abs(q.reduce((v, x, k) => v + x * p[k], 0))),
					);
				if (a + da > 2.9) {
					keep.push(i - 1);
					a = 0;
				}
				a += da;
			}
		} else {
			const angle = path === "rotation";
			const error = angle ? 0.001 : name === "Helm" ? 0.00014 : 1e-8;
			function split(a, b) {
				let peak = error,
					where = -1;
				const x = val(a),
					y = val(b);
				for (let i = a + 1; i < b; i++) {
					const f = (t[i] - t[a]) / (t[b] - t[a]),
						v = val(i);
					const d = angle
						? new Quaternion()
								.fromArray(x)
								.normalize()
								.slerp(new Quaternion().fromArray(y).normalize(), f)
								.angleTo(new Quaternion().fromArray(v).normalize())
						: Math.hypot(...v.map((e, j) => e - (x[j] + f * (y[j] - x[j]))));
					if (d > peak) {
						peak = d;
						where = i;
					}
				}
				if (where !== -1) {
					split(a, where);
					keep.push(where);
					split(where, b);
				}
			}
			split(0, t.length - 1);
		}
		keep.push(t.length - 1);
		const quant = (v: number) => Math.round(v * 131072) / 131072;
		add(
			node,
			path,
			keep.map((i) => t[i]),
			keep
				.flatMap(val)
				.map((x) => (name.startsWith("PanelKey") ? x : quant(x))),
		);
	}
}
for (const node of g.nodes) {
	if (node.translation)
		node.translation = node.translation.map((x) => Math.round(x * 1e6) / 1e6);
	if (node.rotation && node.rotation.every((x, k) => x === (k === 3 ? 1 : 0)))
		delete node.rotation;
}
const cockpit = writer.finish();
const total = cockpit.length + baseData.length;
console.log("Cockpit", writer.report, "Total", total);
for (const [key, data] of [
	["Cockpit", cockpit],
	["Hologram-Base", baseData],
]) {
	await Bun.write(join(work, key + "-mini.glb"), data);
}
if (process.argv.includes("--publish")) {
	assert(total <= 50000);
	await Bun.write(join(root, "Cockpit-mini.glb"), cockpit);
	await Bun.write(join(root, "Hologram-Base-mini.glb"), baseData);
}
