import { limb, stack, wall, type Foot } from "../../../../parts/crags/shape";
import { noise2 } from "../../../../parts/value-noise";
import { mix, smooth, type V } from "../../../../parts/vector";
import { beam, tube, turned } from "../../../../parts/works/shape";
import {
	beside,
	footing,
	plant,
	rocksBeside,
	strew,
	tree,
	undergrowth,
	type Setting,
	type Stage,
} from "../stage";
import { amid, ropeRail } from "./paths";

/** The shore's line from `from` to `to` along the way, as feet of a wall `out` metres before the land's edge. */
function shoreline(
	stage: Stage,
	from: number,
	to: number,
	low: number,
	out: number,
	lean: number,
) {
	const { land, visit } = stage;
	const [a, b] = [land.route.at(Math.max(0, from)).x, land.route.at(to).x];
	const shore = (x: number) => land.viewsAt(x).shore * visit.side;
	const feet: Foot[] = [];
	for (let x = a; x <= b; x += 2.5) {
		const z = shore(x);
		const slope = shore(x + 1.5) - shore(x - 1.5);
		const long = Math.hypot(slope, 3);
		const [nx, nz] = [(-slope / long) * visit.side, (3 / long) * visit.side];
		const high = footing(stage, x - nx * 1.7, z - nz * 1.7) + 0.1;
		if (high < low + 1.5) continue;
		const off = out + lean * (high - low);
		feet.push({ x: x + nx * off, z: z + nz * off, low, high });
	}
	return feet;
}

/** Out in the sea, `along` the way from the scene's middle and `out` from the shore. */
function atSea(stage: Stage, along: number, out: number) {
	const { land, plan, visit } = stage;
	const { x } = land.route.at(plan.mid.s + along);
	return { x, z: (land.viewsAt(x).shore + out) * visit.side };
}

/** High over the sea: its cliff, the rocks standing off it, and wind-bent pines. */
export const cliff: Setting = function* (stage) {
	const { visit, crags, land, random: r } = stage;
	const rocky = visit.dress === "rocky";
	const feet = shoreline(stage, visit.from - 16, visit.to + 16, -3.5, 0.3, 0.1);
	if (feet.length > 2)
		yield* wall(
			crags.dry,
			feet,
			{
				block: [5.8, 2.6],
				push: 2.4,
				lean: 0.1,
				step: 0.62,
				seed: 38 + visit.index,
			},
			visit.side > 0,
		);
	for (const [along, out, wide, high] of [
		[between(r, 20, 60), between(r, 34, 60), 8, 27],
		[between(r, 45, 85), between(r, 55, 90), 5.5, 19],
		[between(r, -40, 10), between(r, 24, 40), 3.6, 9],
		[between(r, 55, 80), between(r, 24, 34), 3, 6],
	] as const) {
		yield* stack(
			crags.dry,
			{
				...atSea(stage, along, out),
				low: -5,
				high: high * (0.8 + 0.4 * r()),
				wide: wide * (0.85 + 0.3 * r()),
				stretch: 1.1 + 0.4 * r(),
				turn: r() * 3,
			},
			{
				block: [4.6, 2.6],
				push: 1.7,
				step: 0.66,
				seed: Math.floor(60 + 30 * r()),
			},
		);
		yield;
	}
	if (visit.unique === "seaCave") yield* seaCave(stage);
	if (visit.unique === "lighthouse") yield* lighthouse(stage);
	ropeRail(stage, visit.from + 8, visit.to - 8, visit.side * 1.7);
	yield;
	yield* rocksBeside(stage, {
		every: rocky ? 5 : 9,
		off: [2.6, 8],
		across: [0.6, rocky ? 3 : 2.2],
		dry: true,
		pattern: "outcrop",
	});
	yield* rocksBeside(stage, {
		every: 8,
		off: [2.2, 7],
		across: [0.4, 1.4],
		dry: true,
	});
	yield;
	const pines = { pines: 13, grassy: 5, rocky: 6 }[visit.dress as "pines"];
	for (let k = 0; k < pines; k++) {
		const s = mix(visit.from + 5, visit.to - 5, (k + r()) / pines);
		const seaward = r() < 0.3;
		const { x, z } = beside(
			stage,
			s,
			visit.side * (seaward ? 4.2 + 1.2 * r() : -(4 + 9 * r())),
		);
		const soil = land.soil(x, z);
		if (soil.sea > 0 || soil.path < 3.4) continue;
		tree(stage, x, z, seaward ? 4.6 + 2 * r() : 6.5 + 5 * r());
	}
	yield* pressed(stage);
	yield* undergrowth(stage, 60);
};
const between = (r: () => number, a: number, b: number) => mix(a, b, r());

/** Low bushes that the wind keeps down, in thickets with rounded backs. */
function* pressed(stage: Stage): Generator<void> {
	const { visit, land, random: r } = stage;
	for (let k = 0; k < visit.long * 42; k++) {
		if (k % 400 === 399) yield;
		const s = mix(visit.from, visit.to, r());
		const { x, z } = beside(stage, s, (r() < 0.5 ? -1 : 1) * (2.4 + 20 * r()));
		if (r() > smooth(0.58, 0.72, noise2(x / 9, z / 6, 44))) continue;
		const soil = land.soil(x, z);
		if (soil.sea > 0 || soil.path < 2.3 || soil.woods > 0.4 || soil.h < 5)
			continue;
		plant(stage, "shrub", x, z, 0.45 + 0.5 * r(), {
			y: soil.h - 0.04,
			stretch: 0.75,
		});
	}
}

/** A headland the sea has worn through: daylight shows under it. */
function* seaCave(stage: Stage): Generator<void> {
	const { crags, plan } = stage;
	const a = atSea(stage, 30, 6);
	const b = atSea(stage, 52, 62);
	const line = Array.from({ length: 15 }, (_, i): readonly [V, number] => {
		const t = i / 14;
		// In from the cliff, over the opening, and down into the sea.
		const up = 15.5 - 1.5 * t - 21 * smooth(0.74, 1, t);
		return [
			[mix(a.x, b.x, t), up, mix(a.z, b.z, t)],
			mix(8.4, 6, t) -
				2.6 * Math.sin(Math.min(1, t / 0.8) * Math.PI) +
				2.5 * smooth(0.8, 1, t),
		];
	});
	yield* limb(crags.dry, line, {
		block: [5, 2.7],
		push: 1.7,
		step: 0.66,
		seed: 77,
	});
	yield;
	for (const [t, wide] of [
		[0.12, 7],
		[0.93, 8],
	] as const) {
		yield* stack(
			crags.dry,
			{
				x: mix(a.x, b.x, t),
				z: mix(a.z, b.z, t),
				low: -5,
				high: 17,
				wide,
				stretch: 1.25,
				turn: 0.4,
			},
			{ block: [5, 2.7], push: 1.6, step: 0.66, seed: 78 },
		);
		yield;
	}
	stage.sight = {
		at: [mix(a.x, b.x, 0.5), 6, mix(a.z, b.z, 0.5)],
		from: plan.mid.s - 46,
		to: plan.mid.s + 8,
	};
}

/** A white tower on a skerry, its lamp turning by itself. */
function* lighthouse(stage: Stage): Generator<void> {
	const { crags, works, plan } = stage;
	const { x, z } = atSea(stage, 62, 74);
	yield* stack(
		crags.dry,
		{ x, z, low: -5, high: 11.5, wide: 13, stretch: 1.5, turn: 0.3 },
		{ block: [5, 2.4], push: 2, step: 0.8, seed: 91 },
	);
	yield;
	const y = 5.4;
	const foot: V = [x, y, z];
	turned(
		works,
		foot,
		[
			[3.1, -2],
			[3.1, 0.5],
			[2.75, 0.7],
			[2.3, 6],
			[1.95, 12.4],
			[2, 12.6],
			[2.75, 12.9],
			[2.75, 13.2],
			[1.5, 13.22],
		],
		{ stuff: "whitewash", sides: 32 },
	);
	turned(
		works,
		foot,
		[
			[1.42, 13.2],
			[1.42, 15.5],
		],
		{ stuff: "lamp", sides: 12 },
	);
	turned(
		works,
		foot,
		[
			[1.75, 15.45],
			[1.6, 15.7],
			[0.9, 16.5],
			[0.16, 16.95],
			[0.12, 18.2],
			[0.01, 18.25],
		],
		{ stuff: "roof", sides: 24 },
	);
	for (let k = 0; k < 14; k++) {
		const at = (n: number, h: number): V => {
			const a = (n / 14) * Math.PI * 2;
			return [x + Math.cos(a) * 2.62, y + h, z + Math.sin(a) * 2.62];
		};
		tube(
			works,
			[
				[at(k, 13.1), 0.035],
				[at(k, 14.2), 0.035],
			],
			{ stuff: "iron", sides: 5 },
		);
		for (const h of [13.7, 14.2])
			tube(
				works,
				[
					[at(k, h), 0.028],
					[at(k + 1, h), 0.028],
				],
				{ stuff: "iron", sides: 5 },
			);
	}
	// Its door and its windows, one above the other.
	const face = Math.atan2(plan.mid.z - z, plan.mid.x - x);
	for (const [h, r, tall, wide] of [
		[1.4, 2.68, 2, 0.95],
		[5.2, 2.37, 0.9, 0.55],
		[9, 2.16, 0.9, 0.55],
	] as const) {
		const c: V = [x + Math.cos(face) * r, y + h, z + Math.sin(face) * r];
		const side: V = [
			-Math.sin(face) * wide * 0.5,
			0,
			Math.cos(face) * wide * 0.5,
		];
		beam(
			works,
			[c[0] - side[0], c[1], c[2] - side[2]],
			[c[0] + side[0], c[1], c[2] + side[2]],
			[tall, 0.12],
			{ stuff: "plank", shade: 0.7 },
		);
	}
	stage.sight = {
		at: [x, y + 10, z],
		from: plan.mid.s - 56,
		to: plan.mid.s + 20,
	};
}

/** Down by the water: ledges of rock, boulders and shingle between the path and the sea. */
export const shore: Setting = function* (stage) {
	const { visit, plan, crags, works, land, random: r } = stage;
	const ledges = visit.dress === "ledges";
	for (let k = 0; k < (ledges ? 17 : 8); k++) {
		const along = mix(-0.5, 0.5, (k + r()) / (ledges ? 17 : 8)) * visit.long;
		const p = atSea(stage, along, -3.6 + 15 * r() ** 1.4);
		const near = land.route.near(p.x, p.z, 24);
		const wide = 1.7 + 2.6 * r();
		const stretch = 1.4 + 0.7 * r();
		if (!near || near.away < wide * stretch * 1.15 + 1.6) continue;
		yield* stack(
			crags.dry,
			{
				...p,
				low: -1.6,
				high: 1.9 + 1.3 * r(),
				wide,
				stretch,
				turn: plan.mid.heading + 0.5 * (r() - 0.5),
			},
			{
				block: [2.4, 0.75],
				push: 0.5,
				step: 0.34,
				seed: Math.floor(100 * r()),
			},
		);
		stage.solid.push({ ...p, r: wide, what: "ledge" });
		yield;
	}
	const boulders = { ledges: 26, boulders: 74, shingle: 22 }[
		visit.dress as "ledges"
	];
	for (let k = 0; k < boulders; k++) {
		const p = atSea(stage, (r() - 0.5) * visit.long, -9 + 14 * r());
		strew(
			stage,
			p.x,
			p.z,
			0.5 + (visit.dress === "boulders" ? 2.6 : 1.3) * r() ** 1.8,
			{ dry: true, pattern: r() < 0.3 ? "heap" : "single" },
		);
		yield;
	}
	for (let k = 0; k < (visit.dress === "shingle" ? 42 : 18); k++) {
		const s = mix(visit.from, visit.to, r());
		const p = beside(stage, s, visit.side * (2.4 + 8 * r()));
		if (land.soil(p.x, p.z).sea > 0) continue;
		strew(stage, p.x, p.z, 1.6 + 1.6 * r(), { dry: true, pattern: "pebbles" });
		yield;
	}
	// Wood the sea has brought and bleached.
	for (let k = 0; k < 5; k++) {
		const s = mix(visit.from + 8, visit.to - 8, r());
		const p = beside(stage, s, visit.side * (3.6 + 3.4 * r()));
		const a = p.p.heading + (r() - 0.5) * 1.4;
		const long = 1.6 + 2.6 * r();
		const at = (t: number): V => {
			const [x, z] = [
				p.x + Math.cos(a) * long * (t - 0.5),
				p.z + Math.sin(a) * long * (t - 0.5),
			];
			return [x, footing(stage, x, z) + 0.09 + 0.06 * Math.sin(t * 9), z];
		};
		if (
			land.soil(at(0)[0], at(0)[2]).sea > 0 ||
			land.soil(at(1)[0], at(1)[2]).path < 1.8 ||
			land.soil(at(0)[0], at(0)[2]).path < 1.8
		)
			continue;
		const w = 0.09 + 0.09 * r();
		tube(
			works,
			[0, 0.3, 0.65, 1].map((t): readonly [V, number] => [
				at(t),
				w * (1 - 0.6 * t),
			]),
			{ stuff: "bleached", seed: k, sides: 8, lump: 0.2 },
		);
	}
	if (visit.unique === "oldBoat") oldBoat(stage);
	if (visit.unique === "blowhole") yield* blowhole(stage);
	yield;
	yield* rocksBeside(stage, {
		every: 9,
		side: -visit.side,
		off: [2.6, 6],
		across: [0.6, 2.4],
		dry: true,
		pattern: "outcrop",
	});
	for (let k = 0; k < 6; k++) {
		const { x, z } = beside(
			stage,
			mix(visit.from, visit.to, (k + r()) / 6),
			-visit.side * (7 + 8 * r()),
		);
		tree(stage, x, z, 6 + 5 * r());
	}
	yield* pressed(stage);
	yield* undergrowth(stage, 50);
};

/** What is left of a wooden boat, leaning in the shingle: its ribs, and the planks that still hold. */
function oldBoat(stage: Stage) {
	const { plan, works, random: r } = stage;
	const p = plan.place(6, 6.4);
	const y = footing(stage, p.x, p.z) - 0.22;
	const heading = plan.mid.heading + 0.32;
	const lean = 0.3 * stage.visit.side;
	const long = 7.6;
	/** `t` from stem to stern (-1 to 1), `a` round a rib from the keel up, on side `w`. */
	const at = (t: number, a: number, w: number): V => {
		const beamy = 1.32 * (1 - Math.abs(t) ** 2.6) ** 0.7 + 0.04;
		const sheer = 0.42 * t * t;
		const aside = w * beamy * Math.sin(a * 1.45) ** 0.85;
		const up = 0.1 + 1.12 * (1 - Math.cos(a * 1.5)) * 0.95 + sheer * a;
		const [ca, sa] = [Math.cos(lean), Math.sin(lean)];
		const [o, u] = [aside * ca - up * sa, up * ca + aside * sa];
		const l = (t * long) / 2;
		return [
			p.x + Math.cos(heading) * l - Math.sin(heading) * o,
			y + u,
			p.z + Math.sin(heading) * l + Math.cos(heading) * o,
		];
	};
	const of = (k: number) => ({
		stuff: "bleached" as const,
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
	for (let k = -8; k <= 8; k++) {
		const t = k / 8.6;
		for (const w of [-1, 1]) {
			// (The side towards the sea has lost the most.)
			const whole = w === stage.visit.side ? 0.55 + 0.4 * r() : 0.9 + 0.1 * r();
			curve((q) => at(t, q * whole, w), 0.042, k + 20, 7);
		}
	}
	for (const w of [-1, 1])
		for (let row = 0; row < 8; row++) {
			const a = 0.12 + row * 0.115;
			const gone = w === stage.visit.side ? row > 2 : row > 6;
			for (let k = 0; k < 6; k++) {
				if (gone ? r() < 0.75 : r() < 0.12) continue;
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
	for (const t of [-0.35, 0.3])
		beam(works, at(t, 0.72, -1), at(t, 0.72, 1), [0.04, 0.24], of(3));
	stage.solid.push({ x: p.x, z: p.z, r: 2.4, what: "boat" });
	stage.sight = {
		at: [p.x, y + 0.9, p.z],
		from: plan.mid.s - 18,
		to: plan.mid.s + 5,
	};
}

/** A hole in a ledge that the swell blows through, now and again. */
function* blowhole(stage: Stage): Generator<void> {
	const { crags, plan } = stage;
	const p = atSea(stage, 8, 1.5);
	for (let k = 0; k < 5; k++) {
		const a = (k / 5) * Math.PI * 2;
		yield* stack(
			crags.dry,
			{
				x: p.x + Math.cos(a) * 2.7,
				z: p.z + Math.sin(a) * 2.2,
				low: -1.8,
				high: 3.1 + 0.5 * Math.sin(k * 3),
				wide: 1.75,
				stretch: 1.3,
				turn: a + 1.57,
			},
			{ block: [2.2, 0.75], push: 0.42, step: 0.3, seed: 40 + k },
		);
		yield;
	}
	stage.solid.push({ ...p, r: 4.6, what: "blowhole" });
	for (let k = 0; k < 7; k++)
		stage.puffs.push({
			at: [p.x + 0.3 * (k % 3) - 0.3, 1.2 + 0.86 * k, p.z],
			wide: 1 + 0.24 * k,
			thick: 0.75 - 0.05 * k,
			how: "burst",
			turn: k / 7,
		});
	stage.sight = {
		at: [p.x, 3.5, p.z],
		from: plan.mid.s - 26,
		to: plan.mid.s + 7,
	};
}
