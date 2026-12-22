import type { HeightAt } from "./dunes";
import { cellHash } from "../mountains/erosion";

/**
 * An oasis, seldom: where the sand lies lowest between the dunes the ground water shows, a small
 * lake with damp sand, reeds and date palms round it. Each wide cell of the land holds one or none.
 */

/** Metres a side of a cell, the share of the cells with water, and how far off the middle it may lie. */
export const OASIS_CELL = 16384;
const SHARE = 0.22;
const STRAY = 3600;
/** Metres from the shore the hollow round the lake begins to rise into the dunes, and is them again. */
const HOLLOW = [60, 240] as const;
/** How the ground rises from the water: metres a metre, and the lip at the shore. */
const RISE = 0.035;
const LIP = 0.25;
/** How much narrower than long a lake is. */
const NARROW = 1.6;

export type Oasis = {
	x: number;
	z: number;
	/** Its turn: cosine and sine. */
	c: number;
	s: number;
	/** About half its length, metres, and the water's height. */
	radius: number;
	level: number;
	/** Two angles that bend its shore. */
	a: number;
	b: number;
	/** The cell, so that its palms are its own. */
	cell: readonly [number, number];
};

/** The cell's oasis, if it holds one. `sand`: the ground without water; `rocky`: rock stands near there. */
export function oasisAt(
	i: number,
	j: number,
	sand: HeightAt,
	rocky: (x: number, z: number) => boolean,
): Oasis | undefined {
	const roll = (use: number) => cellHash(i, j, 409 * 131 + use);
	if (roll(0) >= SHARE) return;
	const radius = 65 + 35 * roll(1);
	let best: { x: number; z: number; low: number } | undefined;
	for (let k = 0; k < 240; k++) {
		const x = (i + 0.5) * OASIS_CELL + (roll(20 + 2 * k) - 0.5) * 2 * STRAY;
		const z = (j + 0.5) * OASIS_CELL + (roll(21 + 2 * k) - 0.5) * 2 * STRAY;
		if (rocky(x, z)) continue;
		let low = sand(x, z);
		for (let n = 0; n < 8; n++)
			low +=
				sand(
					x + 150 * Math.cos((n * Math.PI) / 4),
					z + 150 * Math.sin((n * Math.PI) / 4),
				) / 8;
		if (!best || low < best.low) best = { x, z, low };
	}
	if (!best) return;
	let level = sand(best.x, best.z);
	for (let n = 0; n < 8; n++)
		level = Math.min(
			level,
			sand(
				best.x + radius * Math.cos((n * Math.PI) / 4),
				best.z + radius * Math.sin((n * Math.PI) / 4),
			),
		);
	const turn = roll(2) * Math.PI * 2;
	return {
		x: best.x,
		z: best.z,
		c: Math.cos(turn),
		s: Math.sin(turn),
		radius,
		level: level - 1,
		a: roll(3) * 6.28,
		b: roll(4) * 6.28,
		cell: [i, j],
	};
}

/** Metres from the shore, about: below 0 on the water. */
export function shoreAt(o: Oasis, x: number, z: number) {
	const dx = x - o.x;
	const dz = z - o.z;
	const u = dx * o.c - dz * o.s;
	const v = (dx * o.s + dz * o.c) * NARROW;
	const a = Math.atan2(v, u);
	return (
		Math.hypot(u, v) -
		o.radius *
			(1 +
				0.16 * Math.sin(2 * a + o.a) +
				0.1 * Math.sin(3 * a + o.b) +
				0.05 * Math.sin(7 * a + o.a))
	);
}

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** The ground `h` at `x`, `z` with the lake and its hollow in it. */
export function withOasis(o: Oasis, x: number, z: number, h: number) {
	if (Math.abs(x - o.x) > 600 || Math.abs(z - o.z) > 600) return h;
	const shore = shoreAt(o, x, z);
	const k = smooth(...HOLLOW, shore);
	const bowl = o.level + Math.max(0, shore) * RISE + LIP * smooth(0, 6, shore);
	return bowl + (h - bowl) * k;
}

/** Palms handed to the shaders: eight numbers each (./palms.ts). */
export const PALM = 8;
/** Metres across the picture of their shade. */
export const SHADE_SPAN = 640;
/** The most palms an oasis has. */
export const PALMS = 520;

/**
 * An oasis' date palms, in groves round its shore and thinner away from it: place from its middle,
 * height of the ground, height of the trunk; turn, lean and size of the crown.
 */
export function palmsOf(o: Oasis, ground: HeightAt) {
	const roll = (k: number, use: number) =>
		cellHash(o.cell[0] * 5000 + k, o.cell[1], 523 * 131 + use);
	/** Groves: thick round a few places on the shore. */
	const groves = Array.from({ length: 5 }, (_, k) => ({
		at: roll(k, 90) * 6.28,
		wide: 0.35 + 0.5 * roll(k, 91),
	}));
	const out: number[] = [];
	for (let k = 0; k < 6000 && out.length < PALMS * PALM; k++) {
		const angle = roll(k, 0) * 6.283;
		const far = roll(k, 1);
		const away = o.radius * 2.4 * Math.sqrt(far);
		const x = Math.cos(angle) * away;
		const z = Math.sin(angle) * away;
		const shore = shoreAt(o, o.x + x, o.z + z);
		if (shore < 3 || shore > 80) continue;
		let thick = 0.04;
		for (const { at, wide } of groves) {
			const off = Math.atan2(Math.sin(angle - at), Math.cos(angle - at));
			thick = Math.max(thick, Math.exp(-((off / wide) ** 2)));
		}
		thick *= 1 - smooth(16, 80, shore) * 0.95;
		if (roll(k, 2) > thick) continue;
		// Young ones, all crown, stand among the tall.
		const young = roll(k, 3) < 0.24;
		const tall = young ? 0.6 + 1.6 * roll(k, 4) : 7 + 11 * roll(k, 4);
		const turn = roll(k, 5) * 6.283;
		out.push(
			x,
			ground(o.x + x, o.z + z) - 0.2,
			z,
			tall,
			Math.cos(turn),
			Math.sin(turn),
			(0.4 + 2.6 * roll(k, 6)) * (young ? 0.2 : 1),
			(young ? 0.55 : 0.85) + 0.35 * roll(k, 7),
		);
	}
	return new Float32Array(out);
}

/** The cells round the eye whose oases the shaders are given. */
export const OASES = 4;

/**
 * The oases of the four cells nearest `x`, `z` (absolute metres), nearest first, `at` giving a
 * cell's; and the same for the shaders, places counted from `fromX`, `fromZ`.
 */
export function oasesAround(
	at: (i: number, j: number) => Oasis | undefined,
	x: number,
	z: number,
	fromX: number,
	fromZ: number,
) {
	const i0 = Math.round(x / OASIS_CELL) - 1;
	const j0 = Math.round(z / OASIS_CELL) - 1;
	const near = [0, 1, 2, 3]
		.map((n) => at(i0 + (n & 1), j0 + (n >> 1)))
		.filter((o) => o !== undefined)
		.sort(
			(a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z),
		);
	const data = new Float32Array(OASES * 8);
	near.forEach((o, n) =>
		data.set(
			[o.x - fromX, o.z - fromZ, o.c, o.s, o.radius, o.level, o.a, o.b],
			n * 8,
		),
	);
	return { near, data };
}

/**
 * The same water for the shaders: `hollowed(p, h, shore)` puts the lakes and their hollows into
 * the ground h (height and slope) and says how far the nearest shore is, below 0 on the water.
 */
export const oasisGlsl = /* glsl */ `
/** Two vectors an oasis: its middle and turn; its size (0: none), the water's height, its shore's bends. */
uniform vec4 uOases[${OASES * 2}];
float shoreOf(vec2 p, vec4 a, vec4 b) {
	vec2 d = p - a.xy;
	vec2 q = vec2(d.x * a.z - d.y * a.w, (d.x * a.w + d.y * a.z) * ${NARROW});
	float t = atan(q.y, q.x);
	return length(q) - b.x * (1.0 + 0.16 * sin(2.0 * t + b.z) + 0.1 * sin(3.0 * t + b.w) + 0.05 * sin(7.0 * t + b.z));
}
/** The slope of \`shoreOf\`, its shore's bends left out. */
vec2 fromShore(vec2 p, vec4 a) {
	vec2 d = p - a.xy;
	vec2 q = vec2(d.x * a.z - d.y * a.w, (d.x * a.w + d.y * a.z) * ${NARROW});
	q /= max(length(q), 1e-3);
	q.y *= ${NARROW};
	return vec2(q.x * a.z + q.y * a.w, q.y * a.z - q.x * a.w);
}
vec3 hollowed(vec2 p, vec3 h, out float shore) {
	shore = 1e5;
	for (int n = 0; n < ${OASES}; n++) {
		vec4 a = uOases[n * 2];
		vec4 b = uOases[n * 2 + 1];
		if (b.x <= 0.0 || max(abs(p.x - a.x), abs(p.y - a.y)) > 600.0) continue;
		shore = shoreOf(p, a, b);
		float k = smoothstep(${HOLLOW[0]}.0, ${HOLLOW[1]}.0, shore);
		float bowl = b.y + max(0.0, shore) * ${RISE} + ${LIP} * smoothstep(0.0, 6.0, shore);
		float t = clamp((shore - ${HOLLOW[0]}.0) / ${HOLLOW[1] - HOLLOW[0]}.0, 0.0, 1.0);
		float steeper = 6.0 * t * (1.0 - t) / ${HOLLOW[1] - HOLLOW[0]}.0;
		vec2 slope = fromShore(p, a) * ((h.x - bowl) * steeper + (1.0 - k) * ${RISE} * step(0.0, shore));
		return vec3(mix(bowl, h.x, k), h.yz * k + slope);
	}
	return h;
}
`;
