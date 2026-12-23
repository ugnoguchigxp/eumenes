import { random } from "../value-noise";
import { mix } from "../vector";
import { plantKinds, plantNames, type PlantName } from "./kinds";

/** One plant of size 1: strips of its picture, that arch up and out from its middle. */
export type PlantShape = {
	position: number[];
	normal: number[];
	uv: number[];
	index: number[];
};
/** `far`: as it is drawn some way off, with fewer blades and fewer parts to each. */
export function plantShape(name: PlantName, far = false): PlantShape {
	const kind = plantKinds[name];
	const r = random(5 + plantNames.indexOf(name));
	const between = ([a, b]: readonly [number, number]) => mix(a, b, r());
	const [left, right, bottom, top] = kind.spot;
	const shape: PlantShape = { position: [], normal: [], uv: [], index: [] };
	const many = kind.many[far ? 1 : 0];
	const parts = kind.parts[far ? 1 : 0];
	/** Fewer blades have to fill as much. */
	const wider = far ? Math.sqrt(kind.many[0] / kind.many[1]) : 1;
	for (let k = 0; k < many; k++) {
		const turn = (k / many) * Math.PI * 2 + 0.5 * r();
		const long = between(kind.long);
		const wide = (kind.wide * long * wider) / 2;
		const from = between(kind.from);
		const bend = between(kind.bend);
		const [c, s] = [Math.cos(turn), Math.sin(turn)];
		let out = between(kind.foot);
		let up = name === "lily" ? 0.004 * (k + 1) : 0;
		const first = shape.position.length / 3;
		for (let i = 0; i <= parts; i++) {
			const t = i / parts;
			const angle = from - bend * t * t;
			if (i) {
				out += (Math.cos(angle) * long) / parts;
				up += (Math.sin(angle) * long) / parts;
			}
			for (const w of [-1, 0, 1]) {
				const drop = Math.abs(w) * wide * kind.hang * 2;
				shape.position.push(
					out * c - w * wide * s,
					Math.max(0, up - drop),
					out * s + w * wide * c,
				);
				const tilt = 0.32 * w;
				const n = [
					-Math.sin(angle) * c - tilt * s,
					Math.cos(angle) + 0.12,
					-Math.sin(angle) * s + tilt * c,
				] as const;
				const l = Math.hypot(...n);
				shape.normal.push(n[0] / l, n[1] / l, n[2] / l);
				shape.uv.push(mix(left, right, 0.5 + 0.5 * w), mix(bottom, top, t));
			}
			if (i < parts)
				for (const o of [0, 1]) {
					const v = first + i * 3 + o;
					shape.index.push(v, v + 1, v + 3, v + 1, v + 4, v + 3);
				}
		}
	}
	return shape;
}
