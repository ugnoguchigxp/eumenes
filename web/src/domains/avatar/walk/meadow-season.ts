import type { Vector3, Vector4 } from "three";

/**
 * What the season makes of the meadow: worked out here once a frame, and handed to the grass's cards
 * and the ground alike (./meadow-glsl.ts) so that no pixel has to. Seasons run 0 to 4 from the start
 * of March.
 */
type Growth = {
	at: number;
	height: number;
	dry: number;
	young: number;
};
const growth: Growth[] = [
	{ at: 0, height: 0.05, dry: 0.85, young: 0 },
	{ at: 0.45, height: 0.13, dry: 0.15, young: 1 },
	{ at: 1, height: 0.32, dry: 0, young: 0.5 },
	{ at: 1.6, height: 0.55, dry: 0.05, young: 0 },
	{ at: 2.2, height: 0.5, dry: 0.35, young: 0 },
	{ at: 2.7, height: 0.42, dry: 0.8, young: 0 },
	{ at: 3.2, height: 0.12, dry: 1, young: 0 },
	{ at: 3.7, height: 0.05, dry: 1, young: 0 },
];

const smooth = (from: number, to: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
	return t * t * (3 - 2 * t);
};
const blend = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The grass at `season`, turning smoothly round the year; `stubble` is the share of the field's
 * clumps that are winter stubble: in through December, out in March.
 */
export function grassOf(
	season: number,
): Omit<Growth, "at"> & { stubble: number } {
	const s = ((season % 4) + 4) % 4;
	let i = growth.length - 1;
	while (i > 0 && growth[i]!.at > s) i--;
	const a = growth[i]!;
	const b = growth[(i + 1) % growth.length]!;
	const span = (b.at - a.at + 4) % 4 || 4;
	const t = (((s - a.at + 4) % 4) / span) as number;
	const e = t * t * (3 - 2 * t);
	// Counted on past the turn of the year, so that the winter is one stretch.
	const winter = s < 1 ? s + 4 : s;
	return {
		height: blend(a.height, b.height, e),
		dry: blend(a.dry, b.dry, e),
		young: blend(a.young, b.young, e),
		stubble: smooth(3.02, 3.3, winter) * (1 - smooth(3.98, 4.22, winter)),
	};
}

type Rgb = readonly [number, number, number];
const mixed = (a: Rgb, b: Rgb, t: number): Rgb => [
	blend(a[0], b[0], t),
	blend(a[1], b[1], t),
	blend(a[2], b[2], t),
];
const times = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];

/** The meadow's colours, its silver grass and its flowers at `season`. */
export function meadowOf(season: number) {
	const s = ((season % 4) + 4) % 4;
	const { dry, young, stubble } = grassOf(s);
	/** In from a to b and out from c to d. */
	const window = (a: number, b: number, c: number, d: number) =>
		smooth(a, b, s) * (1 - smooth(c, d, s));
	// Fresh in spring, deep in summer; straw in autumn, dead through winter.
	const straw = mixed(
		[0.64, 0.58, 0.42],
		[0.62, 0.56, 0.44],
		smooth(0.7, 1, dry),
	);
	const dead = mixed(
		[0.64, 0.57, 0.42],
		[0.64, 0.58, 0.46],
		smooth(0.65, 1, dry),
	);
	// Nothing green is left at the blades' feet once they are dead.
	const green = mixed(
		mixed([0.34, 0.45, 0.25], [0.47, 0.57, 0.32], young),
		times(straw, 0.9),
		smooth(0.85, 1, dry),
	);
	const blade = (up: number) =>
		mixed(green, straw, Math.min(1, dry * (0.75 + 0.5 * up)));
	// Silver grass's plumes: reddish as they open, silver in autumn, dull in winter.
	const plume = mixed(
		mixed([0.64, 0.55, 0.52], [0.76, 0.73, 0.68], smooth(2.15, 2.55, s)),
		[0.78, 0.73, 0.64],
		smooth(2.95, 3.35, s),
	);
	const plumes = window(1.85, 2.1, 3.55, 3.8);
	return {
		green,
		straw,
		dead,
		/** How far a dead blade among the rest shows it: less while the grass grows. */
		deadShare: blend(0.38 - 0.06 * young, 0.85, smooth(0.1, 0.6, dry)),
		/** The height of a card of silver grass, in metres; back by March to where it starts from. */
		reed:
			0.92 *
			(0.35 +
				0.9 * smooth(0.3, 1.9, s) -
				0.18 * smooth(3, 3.5, s) -
				0.72 * smooth(3.6, 3.98, s)),
		plume,
		plumes,
		dandelions: window(0.05, 0.3, 1.05, 1.35),
		foxtails: window(1.15, 1.45, 3.05, 3.35),
		fleabane: window(0.45, 0.85, 2.1, 2.9),
		/** The field's grass and the silver grass as they look from far off. */
		farGrass: times(
			mixed(
				blade(blend(0.9, 0.4, stubble)),
				dead,
				blend(0.08 + 0.2 * dry, 0.8, stubble),
			),
			0.8,
		),
		farSilver: mixed(
			times(mixed(blade(0.9), dead, 0.1 + 0.2 * dry), 0.82),
			times(plume, 0.9),
			0.08 * plumes,
		),
	};
}

/** The uniforms (./looks.ts) that carry the season to the meadow. */
export type Season = {
	uSeason: { value: number };
	uGrassHeight: { value: number };
	uGrassDry: { value: number };
	uGrassYoung: { value: number };
	uStubble: { value: number };
	uGrassGreen: { value: Vector3 };
	uGrassStraw: { value: Vector3 };
	uDeadBlade: { value: Vector4 };
	uReedCard: { value: number };
	uPlume: { value: Vector4 };
	uBloom: { value: Vector3 };
	uFarGrass: { value: Vector3 };
	uFarSilver: { value: Vector3 };
};

export function setSeason(to: Season, season: number) {
	const grown = grassOf(season);
	const look = meadowOf(season);
	to.uSeason.value = ((season % 4) + 4) % 4;
	to.uGrassHeight.value = grown.height;
	to.uGrassDry.value = grown.dry;
	to.uGrassYoung.value = grown.young;
	to.uStubble.value = grown.stubble;
	to.uGrassGreen.value.set(...look.green);
	to.uGrassStraw.value.set(...look.straw);
	to.uDeadBlade.value.set(...look.dead, look.deadShare);
	to.uReedCard.value = look.reed;
	to.uPlume.value.set(...look.plume, look.plumes);
	to.uBloom.value.set(look.dandelions, look.foxtails, look.fleabane);
	to.uFarGrass.value.set(...look.farGrass);
	to.uFarSilver.value.set(...look.farSilver);
}
