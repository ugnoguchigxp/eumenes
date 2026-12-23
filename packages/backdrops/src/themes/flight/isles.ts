import {
	mountainKinds,
	rangeGlsl,
	rangeHeight,
	siteIn,
	type Layout,
	type Stock,
} from "../../parts/mountains";
import { MASSIF } from "../../parts/mountains/erosion";
import { cellHash } from "../../parts/mountains/roughness";
import type { Octave } from "../../parts/noise";

/**
 * The lonely islands of the open ocean. The sea's bottom rolls gently, with wide shallow banks;
 * where it comes up to the surface it is a low cay of sand. On the shallowest places stand
 * mountains worn by rivers (../../parts/mountains), drowned to their feet: most of them small and low, one
 * now and then great. Bottom, beach and mountain are one height over the sea, so the shallows, the
 * reefs, the beaches and how the waves run lower there all follow the shore as it is.
 */

/** The bottom's noise; the height in it that is the sea's; and metres for each unit off that. */
export const seabed = {
	octaves: [
		{ m: 4, a: 1 },
		{ m: 11, a: 0.45 },
		{ m: 29, a: 0.2 },
		{ m: 71, a: 0.08 },
		{ m: 181, a: 0.035 },
		{ m: 457, a: 0.014 },
	] as readonly Octave[],
	shore: 0.46,
	metres: 100,
	/** Only the waves heap a cay up: it never stands higher than this. */
	cay: 6,
};
/** Metres under the sea the bottom lies beneath a mountain, and the mountain's height by which it does. */
const FOOT = -6;
const STANDS = 18;

/** The mountains the islands are made of, drawn small. */
export const isleStock: readonly Stock[] = [
	{ kind: mountainKinds.old, seed: 41, cells: 512 },
	{ kind: mountainKinds.old, seed: 53, cells: 512 },
	{ kind: mountainKinds.range, seed: 41, cells: 512 },
	{ kind: mountainKinds.volcano, seed: 92, cells: 512 },
];
/** Which of them the low islands are, and the great ones, each as often as it stands here. */
const lowOnes = [0, 0, 1, 1, 2];
const greatOnes = [0, 1, 2, 3];
/** Metres a side of a cell, which holds one island or none. */
const CELL = 3600;
/** The share of the cells that hold one, and of those the share that are great. */
const SHARE = 0.72;
const GREAT = 0.11;
/** Metres across the square of a low one's mountain and of a great one's: the island is about half as wide. */
const LOWEST = [620, 1520] as const;
const GREATEST = [2700, 3700] as const;
/** Metres over the sea that none reaches. */
export const ISLES_HIGH = 460;
/** Deeper than this no island stands: they rise from the banks. */
const DEEPEST = -30;

const lone = { cell: CELL, meet: 30, reach: 1, none: 0 } as const;

/** Where the islands' mountains stand, over the bottom `bottom` (metres at absolute metres). */
export const islesOver = (
	bottom: (x: number, z: number) => number,
): Layout => ({
	...lone,
	site(i, j) {
		const roll = (use: number) => cellHash(i, j, 613 * 131 + use);
		if (roll(0) >= SHARE) return;
		const great = roll(1) < GREAT;
		// Metres across its square, and about how high from the bottom to its top.
		const [least, most] = great ? GREATEST : LOWEST;
		const across = least + (most - least) * roll(2);
		const rise = great
			? 150 + 130 * roll(2) + 60 * roll(3)
			: 15 + 10 * roll(2) + 34 * roll(3) ** 3;
		let best = { x: 0, z: 0, high: DEEPEST };
		for (let k = 0; k < 14; k++) {
			const x = (i + 0.1 + 0.8 * roll(20 + k)) * CELL;
			const z = (j + 0.1 + 0.8 * roll(40 + k)) * CELL;
			const off = across * 0.2;
			const high =
				(2 * bottom(x, z) +
					bottom(x + off, z) +
					bottom(x - off, z) +
					bottom(x, z + off) +
					bottom(x, z - off)) /
				6;
			if (high > best.high) best = { x, z, high };
		}
		if (best.high <= DEEPEST) return;
		const turn = roll(4) * Math.PI * 2;
		const kinds = great ? greatOnes : lowOnes;
		const which = kinds[Math.floor(roll(5) * kinds.length)]!;
		return {
			x: best.x,
			z: best.z,
			c: (Math.cos(turn) * MASSIF) / across,
			s: (Math.sin(turn) * MASSIF) / across,
			flip: roll(6) < 0.5 ? 1 : -1,
			which,
			tall: rise / isleStock[which]!.kind.peak,
			foot: 0,
		};
	},
});

/** The great islands whose cells lie within `reach` cells of `x`, `z`: their middles and metres across. */
export function greatIsles(
	standing: Layout,
	x: number,
	z: number,
	reach: number,
) {
	const found: { x: number; z: number; across: number }[] = [];
	const ci = Math.floor(x / CELL);
	const cj = Math.floor(z / CELL);
	for (let j = cj - reach; j <= cj + reach; j++)
		for (let i = ci - reach; i <= ci + reach; i++) {
			const site = siteIn(standing, i, j);
			if (!site) continue;
			const across = MASSIF / Math.hypot(site.c, site.s);
			if (across >= GREATEST[0]) found.push({ x: site.x, z: site.z, across });
		}
	return found;
}

/** The bottom, or a cay, from the noise's sum: metres over the sea. */
export function bottomOf(sum: number) {
	const h = (sum - seabed.shore) * seabed.metres;
	return h > 0 ? seabed.cay * (1 - Math.exp(-h / seabed.cay)) : h;
}

/** An island, or the bottom, over the sea at absolute metres `x`, `z`, where the bottom lies at `bottom`. */
export function isleHeight(
	standing: Layout,
	heights: readonly (Float32Array | undefined)[],
	x: number,
	z: number,
	bottom: number,
) {
	const mountain = rangeHeight(standing, heights, x, z);
	const t = Math.min(1, mountain / STANDS);
	return bottom + (FOOT - bottom) * t * t * (3 - 2 * t) + mountain;
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
/**
 * The same for the shaders: `vec4 isleAt(p, dx, dy, size, fine)`, the mountain read as finely as
 * the step dx, dy asks for and the bottom as a grid `size` metres apart can show it (`fine` not:
 * its large shapes alone): metres over the sea, the slope in x and z, and how far the mountain
 * stands above the land round it.
 */
export const isleGlsl = /* glsl */ `
${rangeGlsl(lone)}
vec4 isleAt(vec2 p, vec2 dx, vec2 dy, float size, bool fine) {
	vec3 b = vec3(${f(-seabed.shore)}, 0.0, 0.0);
	${seabed.octaves
		.slice(0, 4)
		.map(({ m, a }) => `b += ${f(a)} * keep(${m}, size) * noised(p, ${m});`)
		.join("\n\t")}
	if (fine) {
		${seabed.octaves
			.slice(4)
			.map(({ m, a }) => `b += ${f(a)} * keep(${m}, size) * noised(p, ${m});`)
			.join("\n\t\t")}
	}
	b *= ${f(seabed.metres)};
	if (b.x > 0.0) {
		float k = exp(-b.x / ${f(seabed.cay)});
		b = vec3(${f(seabed.cay)} * (1.0 - k), b.yz * k);
	}
	vec4 m = massifs(p, dx, dy);
	float t = clamp(m.x / ${f(STANDS)}, 0.0, 1.0);
	float over = t * t * (3.0 - 2.0 * t);
	float comes = 6.0 * t * (1.0 - t) / ${f(STANDS)} * (${f(FOOT)} - b.x);
	return vec4(mix(b.x, ${f(FOOT)}, over) + m.x, b.yz * (1.0 - over) + (1.0 + comes) * m.yz, m.w);
}
`;
