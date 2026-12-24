import { mix, type V } from "../../../../parts/vector";
import { beam, post, rope, tube } from "../../../../parts/works/shape";
import { POND } from "../lies";
import { footing, type Stage } from "../stage";
import { amid } from "./paths";

/** How a boat lies: the lowest of its keel, which way its bow points and how far it leans over. */
type Lying = {
	foot: V;
	heading: number;
	lean: number;
	/** Metres from stem to stern, and from its middle to its side. */
	long: number;
	beam: number;
	/** An old wreck, that has lost the most on this side; whole without. */
	worn?: -1 | 1;
};

/** A wooden boat: its ribs, its planks, or those that still hold, and its thwarts. Returns where its bow is. */
export function boat(
	{ works, random: r }: Stage,
	{ foot, heading, lean, long, beam: broad, worn }: Lying,
): V {
	/** `t` from stem to stern (-1 to 1), `a` round a rib from the keel up, on side `w`. */
	const at = (t: number, a: number, w: number): V => {
		const beamy = broad * (1 - Math.abs(t) ** 2.6) ** 0.7 + 0.04;
		const deep = broad / 1.32;
		const aside = w * beamy * Math.sin(a * 1.45) ** 0.85;
		const up = 0.1 + (1.06 * (1 - Math.cos(a * 1.5)) + 0.42 * t * t * a) * deep;
		const [ca, sa] = [Math.cos(lean), Math.sin(lean)];
		const [o, u] = [aside * ca - up * sa, up * ca + aside * sa];
		const l = (t * long) / 2;
		return [
			foot[0] + Math.cos(heading) * l - Math.sin(heading) * o,
			foot[1] + u,
			foot[2] + Math.sin(heading) * l + Math.cos(heading) * o,
		];
	};
	const of = (k: number) => ({
		stuff: worn ? ("bleached" as const) : ("plank" as const),
		seed: k,
		shade: 0.7 + 0.25 * r(),
	});
	const curve = (from: (q: number) => V, w: number, k: number, parts = 14) =>
		tube(
			works,
			Array.from({ length: parts + 1 }, (_, i): readonly [V, number] => [
				from(i / parts),
				w,
			]),
			{ ...of(k), sides: 5 },
		);
	curve((q) => at(mix(-1, 1, q), 0, 1), 0.1, 1);
	for (let k = -8; k <= 8; k++)
		for (const w of [-1, 1]) {
			const least = !worn ? 1 : w === worn ? 0.55 : 0.9;
			const whole = mix(least, w === worn ? 0.95 : 1, r());
			curve((q) => at(k / 8.6, q * whole, w), 0.042, k + 20, 7);
		}
	for (const w of [-1, 1])
		for (let row = 0; row < 8; row++) {
			const a = 0.12 + row * 0.115;
			const lost = !worn ? 0 : row > (w === worn ? 2 : 6) ? 0.75 : 0.12;
			for (let k = 0; k < 6; k++) {
				if (lost && r() < lost) continue;
				const [from, to] = [-0.97 + k * 0.325, -0.97 + (k + 1) * 0.325];
				for (let i = 0; i < 3; i++) {
					const [q0, q1] = [mix(from, to, i / 3), mix(from, to, (i + 1) / 3)];
					const [m, n] = [at(q0, a, w), at(q1, a, w)];
					const above = at((q0 + q1) / 2, a + 0.1, w);
					const c = amid(m, n, 0.5);
					beam(works, m, n, [0.15, 0.03], {
						...of(k + row * 7),
						up: [above[0] - c[0], above[1] - c[1], above[2] - c[2]],
					});
				}
			}
		}
	if (!worn) {
		// Its rail, and the boards one stands on, over the water that it lies in.
		for (const w of [-1, 1]) curve((q) => at(mix(-1, 1, q), 1, w), 0.045, 5);
		for (let k = -9; k <= 9; k++) {
			const t = k / 11.5;
			beam(
				works,
				at(t, 0.42, -1),
				at(t, 0.42, 1),
				[0.03, long / 23.6],
				of(k + 40),
			);
		}
	}
	for (const t of worn ? [-0.35, 0.3] : [-0.5, 0.05, 0.55])
		beam(works, at(t, 0.72, -1), at(t, 0.72, 1), [0.04, 0.24], of(3));
	return at(1, 0.8, 1);
}

/** A small boat on the pond near the way, made fast to a post on the shore. */
export function* mooredBoat(stage: Stage): Generator<void> {
	const { plan, works, visit } = stage;
	const { level, inside } = plan.pond!;
	/** Where, `along` the way, the water is so deep, from the way on. */
	const shoreAt = (along: number, deep: number) => {
		for (let down = 1.5; down < POND.off; down += 0.15) {
			const p = plan.place(along, down);
			if (inside(p.x, p.z) > deep) return p;
		}
		return plan.place(along, POND.off);
	};
	const p = shoreAt(3, 1.9);
	const [a, b] = [shoreAt(0, 1.9), shoreAt(6, 1.9)];
	const bow = boat(stage, {
		foot: [p.x, level - 0.2, p.z],
		// Along the shore, its bow a little towards it.
		heading: Math.atan2(b.z - a.z, b.x - a.x) - 0.2 * visit.side,
		lean: 0.02,
		long: 4.8,
		beam: 0.74,
	});
	yield;
	const q = shoreAt(plan.within(bow[0], bow[2]).along + 1.2, -0.9);
	const top = footing(stage, q.x, q.z) + 0.72;
	post(works, [q.x, top - 0.72, q.z], 0.72, 0.065, { stuff: "bark", seed: 9 });
	rope(works, bow, [q.x, top - 0.14, q.z], 0.16, 0.014, {
		stuff: "rope",
	});
	stage.solid.push({ x: q.x, z: q.z, r: 0.1, what: "mooring post" });
	stage.sight = {
		at: [p.x, level + 0.6, p.z],
		from: plan.mid.s - 22,
		to: plan.mid.s,
	};
}
