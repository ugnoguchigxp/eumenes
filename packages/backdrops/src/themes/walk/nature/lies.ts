import type { StreamPoint } from "../../../parts/streams/shape";
import { hash2, noise2 } from "../../../parts/value-noise";
import { clamp, mix, smooth } from "../../../parts/vector";
import { HANGING, type DressName, type SceneName } from "./kinds";
import type { Near, Route, Visit, WayPoint } from "./route";
import { digging, run, stair, type Brook } from "./brook";
import { bare, lumps, rolling, type Carve, type Lie, type Soil } from "./soil";

/** How the ground lies in one scene, and what else has a say in it (./sets/ puts the rest upon it). */
export type Plan = {
	visit: Visit;
	/** The way at its middle: `along` it and `down` (metres towards the side the land falls to) places are counted from there. */
	mid: WayPoint;
	place(along: number, down: number): { x: number; z: number };
	within(x: number, z: number): { along: number; down: number };
	lie: Lie;
	carve?: Carve;
	/** A brook, down its way. */
	stream?: StreamPoint[];
	/** Standing water round `x`, `z`, its level, and how far within its edge a place is (metres; less than 0 outside it). */
	pond?: {
		x: number;
		z: number;
		level: number;
		inside(x: number, z: number): number;
		reach: number;
	};
	/** Where the way goes over boards or a bridge and not over the ground: metres along it. */
	decks: [number, number][];
	/** The ground goes on over the way there, `half` metres to either side, as it is without it. */
	lid?: { from: number; to: number; half: number };
};

/** Half the earth path, and the pass's paved road. */
export const PATH_HALF = 0.85;
export const ROAD_HALF = 1.8;
export const halfOf = (scene: SceneName) =>
	scene === "pass" ? ROAD_HALF : PATH_HALF;

type Make = Omit<Plan, "visit" | "mid" | "place" | "within">;
type About = {
	visit: Visit;
	mid: WayPoint;
	seed: number;
	place: Plan["place"];
	within: Plan["within"];
	/** Metres along the way from its middle, and towards the side the land falls to. */
	off(at: Near): { l: number; t: number; out: number };
};

/** A brook, or a fall, that lies in a meadow: the woods stand back from it. */
export const inTheOpen = ({ scene, dress, unique }: Visit) =>
	(scene === "stream" && dress === "boulders") ||
	(scene === "waterfall" && dress === "wide" && unique !== "fallToWalkBehind");
/** What grows `out` metres from the way there, and by a brook or a fall in the woods. */
function clothe(
	soil: Soil,
	open: boolean,
	out: number,
	x: number,
	z: number,
	seed: number,
) {
	soil.woods = open
		? 0.86 * smooth(19, 31, out + 9 * (noise2(x / 17, z / 17, seed + 48) - 0.5))
		: 0.9;
	soil.grass = open ? 1 : 0;
	if (open)
		soil.bloom[2] = 0.4 * smooth(0.52, 0.68, noise2(x / 8, z / 8, seed + 49));
}

/** Where a brook has its pool: metres down from the way. */
export const POOL = -9.5;
/** A brook under a bridge; with a pool in it, wide and still, a little way up from there. */
function streamGround({ visit, mid, seed, place, within, off }: About): Make {
	const { dress, unique } = visit;
	const pool = unique === "bluePool";
	const open = inTheOpen(visit);
	const drop = { maples: 3.3, mossy: 1.7, boulders: 2.4 }[dress as "maples"];
	const phase = hash2(visit.index, 5, seed) * 6;
	const brook: Brook = {
		drop,
		half: (down) =>
			1.9 +
			(pool ? 3.9 * Math.exp(-(((down - POOL) / 4.2) ** 2)) : 0) +
			0.45 * Math.sin(down * 0.31 + phase),
		middle: (down) =>
			2.1 * (Math.sin(down * 0.13 + phase) - Math.sin(phase)) +
			0.8 * (Math.sin(down * 0.31 + phase * 2) - Math.sin(phase * 2)),
		level: stair(pool ? 0.012 : 0.055, [
			[-34, 1.7],
			[pool ? -16 : -19, pool ? 3 : 2.5],
			[pool ? -3.4 : -7, 0.5],
			[9, 0.7],
			[24, 1.2],
		]),
		from: -62,
		to: 74,
		bank: 0.62,
		wide: 22,
	};
	const level = mid.y - drop;
	const dig = digging(brook, level, within, seed);
	const long = { maples: 5.2, mossy: 5.6, boulders: 6 }[dress as "maples"];
	return {
		lie(soil, at, x, z) {
			const { t, out } = off(at);
			soil.h =
				at.y -
				0.05 +
				(t < 0
					? (0.9 * smooth(0.6, 5, out) + 0.12 * Math.max(0, out - 5)) *
						(0.5 + 0.8 * noise2(x / 5, z / 5, seed))
					: -0.05 * Math.max(0, out - 2) +
						0.3 * smooth(0.4, 2, out) * noise2(x / 4, z / 4, seed));
			clothe(soil, open, out, x, z, seed);
		},
		carve: dig,
		stream: run(brook, level, place),
		decks: [dress === "maples" ? [0, 0] : [mid.s - long, mid.s + long]],
	};
}

/** A cliff with water coming down it, a pool at its foot, and the brook out of that under the way. */
function fallGround(about: About): Make {
	const { visit, mid, seed, place, within, off } = about;
	const { dress, unique } = visit;
	if (unique === "fallToWalkBehind") return behindFallGround(about);
	const great = unique === "greatFall";
	const open = inTheOpen(visit);
	const high = great
		? 21
		: { wide: 8.5, slender: 13.5, steps: 10 }[dress as "wide"];
	const back = great ? 21 : 15;
	const round = great ? 7.5 : 5.2;
	const wide = great
		? 2.6
		: { wide: 3.1, slender: 0.85, steps: 1.8 }[dress as "wide"];
	const drop = 1.0;
	const steps: [number, number][] = great
		? [
				[-back, 12.5],
				[-back - 4.5, 7.8],
			]
		: dress === "steps"
			? [
					[-back, 3.6],
					[-back - 2.6, 3.1],
					[-back - 5.4, 2.8],
				]
			: [[-back, high - 0.4]];
	const middle = -back + round;
	const brook: Brook = {
		drop,
		half: (down) =>
			down < -back + 0.4
				? wide
				: Math.max(
						1.35,
						Math.sqrt(Math.max(0, round * round - (down - middle) ** 2)),
						mix(wide, 1.35, smooth(-back, -back + 2, down)),
					),
		middle: (down) =>
			1.7 * Math.sin(Math.max(0, down + 5) * 0.12) * smooth(-5, 8, down),
		level: stair(0.03, [...steps, [7, 0.8], [18, 1.4]]),
		from: -back - 30,
		to: 70,
		bank: 0.45,
		wide: 11,
	};
	const level = mid.y - drop;
	const dig = digging(brook, level, within, seed);
	return {
		lie(soil, at, x, z) {
			const { along, down } = within(x, z);
			const { t, out } = off(at);
			// The rock stands round the pool on three sides.
			const from = Math.hypot(along * 0.8, down - middle);
			const behind = smooth(1.5, -4.5, down - middle + 0.22 * Math.abs(along));
			const step = round + 0.9 + 0.7 * lumps(x, z, 5, seed + 3);
			const lifted =
				behind *
				smooth(step, step + 2.6, from) *
				(high + 1.4 + 0.28 * Math.max(0, -down - back));
			soil.h =
				at.y -
				0.05 +
				(t < 0
					? 0.5 * smooth(0.6, 4, out) * noise2(x / 5, z / 5, seed)
					: -0.09 * Math.max(0, out - 2)) +
				lifted * smooth(3, 7, out);
			clothe(soil, open, out, x, z, seed);
			soil.clear = Math.max(
				soil.clear,
				(1 - smooth(round + 1.5, round + 3.2, from)) * smooth(2, -2, down + 1),
			);
		},
		carve: dig,
		stream: run(brook, level, place),
		decks: [[mid.s - 2.9, mid.s + 2.9]],
	};
}
/** The rock hangs over the way, and the water comes down before one's face. */
export const BEHIND = { roof: 5.2, lip: 3.1, long: 11 } as const;
function behindFallGround({ mid, seed, place, within, off }: About): Make {
	const brook: Brook = {
		drop: 3.2,
		half: (down) => (down < BEHIND.lip + 0.6 ? 2.7 : down < 11 ? 4.2 : 1.8),
		middle: (down) => 1.4 * Math.sin(Math.max(0, down - 4) * 0.1),
		level: stair(0.04, [
			[BEHIND.lip + 0.45, BEHIND.roof + 3.2 + 2.1],
			[14, 1.1],
			[26, 1.6],
		]),
		from: -34,
		to: 74,
		bank: 0.5,
		wide: 12,
	};
	// (Counted from the way: the brook's own level at 0 is over the rock.)
	const level = mid.y + BEHIND.roof + 2.1 + 0.0;
	const dig = digging(brook, level, within, seed);
	return {
		lie(soil, at, x, z) {
			const { l, t, out } = off(at);
			const near =
				1 - smooth(BEHIND.long * 0.6, BEHIND.long * 1.5, Math.abs(l));
			const wall = smooth(1.1, 3, out) * (BEHIND.roof + 3.4) * near;
			soil.h =
				at.y -
				0.05 +
				(t < 0
					? Math.max(
							wall,
							0.9 * smooth(0.6, 5, out) * (0.5 + noise2(x / 5, z / 5, seed)),
						) +
						0.25 * Math.max(0, out - 4)
					: -3 * near * smooth(0.5, 4, out) - 0.12 * Math.max(0, out - 2));
			soil.woods = 0.9;
			soil.clear = Math.max(soil.clear, near * (1 - smooth(5, 8, out)));
			soil.grass = 0;
		},
		carve(soil, x, z) {
			// (Over the way it runs on the rock, not in the ground.)
			const { down } = within(x, z);
			if (down > BEHIND.lip || down < -3.2) dig(soil, x, z);
		},
		stream: run(brook, level, place),
		decks: [[0, 0]],
	};
}

/** How far the sides of a cutting have risen, `l` metres from its middle: 0 at its ends. */
export const swelling = (l: number, long: number) =>
	Math.sin(Math.PI * clamp(l / long + 0.5)) ** 0.8;
function cuttingGround({ visit, off, seed }: About): Make {
	const tall = visit.unique === "columns" ? 7.4 : 6;
	return {
		lie(soil, at, x, z) {
			const { l, t, out } = off(at);
			// Sheer by the way, and to the outside a hill like any other.
			const sheer = swelling(l, visit.long + 6);
			// (Behind the rock face, which stands further off at the ends: ./sets/rock.ts.)
			const back = 1.6 * (1 - sheer) + (visit.unique === "columns" ? 0.5 : 0);
			const swell = mix(
				sheer,
				0.5 - 0.5 * Math.cos(2 * Math.PI * clamp(l / (visit.long + 34) + 0.5)),
				smooth(3, 11, out),
			);
			soil.h =
				at.y -
				0.05 +
				(tall + (t < 0 ? 0.7 : -0.5) + 1.2 * lumps(x, z, 9, seed)) *
					swell *
					smooth(1.9 + back, 3.3 + back, out) +
				(t < 0 ? 0.16 : 0.03) * Math.max(0, out - 4);
			soil.woods = mix(0.95, 0.8, swell);
			soil.clear = swell > 0.3 ? 1 - smooth(3, 4.5, out) : 0;
			soil.grass = 0;
		},
		decks: [],
	};
}

function cliffGround({ off, seed }: About): Make {
	return {
		lie(soil, at, x, z) {
			const { t, out } = off(at);
			const lump = noise2(x / 4.5, z / 4.5, seed + 30);
			soil.h =
				at.y -
				0.05 +
				(t < 0
					? 0.13 * out + 1.4 * smooth(2, 9, out) * lump
					: 0.35 * smooth(0, 2, out) * lump);
			soil.woods = 0.75 * smooth(13, 24, t < 0 ? out : 0);
		},
		decks: [],
	};
}

function shoreGround({ off, seed }: About): Make {
	return {
		lie(soil, at, x, z) {
			const { t, out } = off(at);
			const lump = noise2(x / 5, z / 5, seed + 31);
			soil.h =
				at.y -
				0.05 +
				(t > 0
					? -0.19 * Math.max(0, out - 0.4) +
						0.3 * smooth(0.6, 3, out) * (lump - 0.4)
					: 0.7 * smooth(0.5, 4, out) * lump + 0.34 * Math.max(0, out - 3.4));
			soil.sand =
				t > 0
					? smooth(0.2, 1.2, out + 0.7 * lump)
					: 0.5 * (1 - smooth(0.2, 1, out + lump));
			soil.grass = 1 - smooth(0.2, 0.5, soil.sand);
			soil.woods = t < 0 ? 0.8 * smooth(14, 24, out) : 0;
		},
		decks: [],
	};
}

const petals = { white: 0, violet: 1, yellow: 2 } as const;
function flowersGround({ visit, off, seed, within }: About): Make {
	const first = petals[visit.dress as "white"] ?? 0;
	const ring = visit.unique === "stoneRing";
	const lone = visit.unique === "loneTree";
	return {
		lie(soil, at, x, z) {
			const { t, out } = off(at);
			soil.h =
				at.y -
				0.05 +
				(t > 0 ? -0.1 : 0.11) * out +
				1.25 * rolling(x, z, 26, seed + 33) * smooth(1, 9, out);
			soil.woods =
				0.8 * smooth(26, 36, out) * (visit.view === "highland" ? 0.2 : 1);
			// In drifts: one kind most of all, the others here and there among it.
			for (const k of [0, 1, 2] as const) {
				const drift =
					0.6 * noise2(x / 13, z / 13, seed + 60 + k) +
					0.4 * noise2(x / 4.6, z / 4.6, seed + 63 + k);
				soil.bloom[k] = smooth(
					k === first ? 0.3 : 0.56,
					k === first ? 0.55 : 0.68,
					drift,
				);
			}
			if (!ring && !lone) return;
			const { along, down } = within(x, z);
			const from = Math.hypot(along - 8, down - (ring ? 13 : -17));
			if (ring) {
				const level = at.y - 1.1;
				soil.h = mix(level, soil.h, smooth(7.4, 13, from));
				const mown = smooth(6.4, 8, from);
				for (const k of [0, 1, 2] as const) soil.bloom[k] *= mix(0.12, 1, mown);
			} else {
				soil.h += 1.7 * (1 - smooth(1, 15, from));
				for (const k of [0, 1, 2] as const) soil.bloom[k] *= smooth(2, 5, from);
			}
		},
		decks: [],
	};
}

function silverGround({ visit, off, seed }: About): Make {
	const slope = visit.dress === "slope";
	return {
		lie(soil, at, x, z) {
			const { t, out } = off(at);
			soil.h =
				at.y -
				0.05 +
				(t < 0 ? (slope ? 0.3 : 0.07) : slope ? -0.2 : -0.05) *
					Math.max(0, out - 1.2) +
				0.9 * rolling(x, z, 24, seed + 34) * smooth(1, 8, out) +
				0.22 * smooth(0.1, 0.8, out);
			soil.silver = smooth(
				0.24,
				0.42,
				0.55 * noise2(x / 15, z / 15, seed + 66) +
					0.45 * noise2(x / 5, z / 5, seed + 67) +
					(visit.dress === "pines" ? 0 : 0.08),
			);
			soil.woods = 0.75 * smooth(28, 38, out);
			soil.grass = 1;
		},
		decks: [],
	};
}

/** The still water by the way: metres from the way's middle to its middle, on the side the land falls to, and half its width. */
export const POND = { off: 20, wide: 15.4 } as const;
/** A pond that the way goes round one side of, along its shore. */
function pondGround({ visit, mid, off, seed, place, within }: About): Make {
	const level = mid.y - 0.62;
	const long = visit.long * 0.31;
	const inside = (x: number, z: number) => {
		const { along, down } = within(x, z);
		const over = down - POND.off;
		const r = Math.hypot(along / long, over / POND.wide);
		// (Its near shore is the more even one: it comes no nearer to the way than a few steps.)
		const uneven = mix(0.8, 2.6, smooth(-9, 4, over)) * smooth(0.2, 0.8, r);
		return (
			(1 - r) * POND.wide +
			uneven * lumps(x, z, 11, seed + 35) +
			0.9 * lumps(x, z, 4, seed + 36)
		);
	};
	const rocks = visit.unique === "morningMist";
	return {
		lie(soil, at, x, z) {
			const { t, out } = off(at);
			soil.h =
				at.y -
				0.05 +
				0.16 * smooth(0.2, 1, out) * noise2(x / 3, z / 3, seed) +
				0.03 * Math.max(0, out - 6);
			soil.woods = 0.9 * (t < 0 ? smooth(9, 17, out) : smooth(42, 50, out));
			soil.silver =
				0.35 *
				smooth(0.5, 0.62, noise2(x / 9, z / 9, seed + 68)) *
				smooth(2, 5, out);
			soil.bloom[0] = 0.4 * smooth(0.55, 0.7, noise2(x / 7, z / 7, seed + 69));
		},
		carve(soil, x, z) {
			const { along, down } = within(x, z);
			const over = down - POND.off;
			if (Math.abs(along) > long + 12 || Math.abs(over) > POND.wide + 10)
				return;
			const deep = inside(x, z);
			if (deep > -5) {
				const shore =
					level +
					0.12 -
					0.42 * smooth(-0.3, 1.2, deep) -
					0.055 * clamp(deep, 0, 12) +
					0.05 * Math.max(0, -deep);
				soil.h = mix(shore, soil.h, smooth(-0.6, over < 0 ? -2.6 : -5, deep));
			}
			if (rocks) {
				// (Rocks stand on a shoal in the middle.)
				const from = Math.hypot(along + 3, (over + 1) * 1.25);
				soil.h = Math.max(
					soil.h,
					level +
						0.5 * smooth(4.4, 1.2, from + 0.8 * lumps(x, z, 3, seed + 37)) -
						0.55,
				);
			}
			soil.bank = Math.min(
				soil.bank,
				soil.h < level + 0.05 ? -deep : Math.max(0.6, -deep),
			);
			if (deep > -1.4) soil.clear = 1;
			if (soil.h < level + 0.06) {
				soil.grass = 0;
				soil.silver = 0;
				soil.bloom = [0, 0, 0];
				soil.woods = 0;
			}
		},
		pond: {
			...place(0, POND.off),
			level,
			inside,
			reach: Math.max(long, POND.wide) + 4,
		},
		decks: [],
	};
}

/** Where a gorge's middle crosses, along the way, `down` metres from it. */
export const gorgeMiddle = (down: number) => 3 * Math.sin(down / 26);
/** Digs a gorge across the way, `half` metres to either side of the middle at its top and `deep`. */
const gorge =
	(within: Plan["within"], bottom: number, half: number, seed: number): Carve =>
	(soil, x, z) => {
		const { along, down } = within(x, z);
		if (Math.abs(along) > half * 2 || Math.abs(down) > 95) return;
		const own =
			half * (1 + 0.004 * down) + 1.6 * lumps(x, z, 8, seed + 38) - 0.3;
		const deep = own - Math.abs(along - gorgeMiddle(down));
		if (deep < -3) return;
		const floor = bottom + 2.4 * noise2(x / 6, z / 6, seed + 39) - 0.06 * down;
		const cut = Math.min(soil.h, mix(soil.h, floor, smooth(-0.6, 4.4, deep)));
		soil.h = mix(soil.h, cut, 1 - smooth(70, 95, Math.abs(down)));
		if (deep > 0) {
			soil.grass = 0;
			soil.woods *= smooth(half * 0.5, half * 0.9, deep) * 0.8;
			soil.clear = Math.max(
				soil.clear,
				smooth(0, 2, deep) * (1 - smooth(half * 0.6, half * 0.85, deep)),
			);
		}
	};

function rockPathGround({ visit, mid, off, seed, within }: About): Make {
	const hanging = visit.unique === "hangingBridge";
	return {
		lie(soil, at, x, z) {
			const { l, t, out } = off(at);
			const share = smooth(
				visit.long / 2 + 3,
				visit.long / 2 - 14,
				Math.abs(l),
			);
			const lump = noise2(x / 5, z / 5, seed + 40);
			const own = (up: number) => at.y - 0.05 + up;
			soil.h =
				t < 0
					? own(
							mix(
								1.1 * smooth(0.6, 5, out) * (0.5 + lump) +
									0.3 * Math.max(0, out - 4),
								8.6 * smooth(2.9 - 1.3 * share, 4.5 - 1.3 * share, out) +
									0.75 * Math.max(0, out - 3.2) +
									1.2 * lump * smooth(2, 5, out),
								share,
							),
						)
					: own(
							-mix(
								0.35 * Math.max(0, out - 2),
								13 * smooth(0.45, 1.8, out) + 0.7 * Math.max(0, out - 1.8),
								share,
							),
						);
			soil.woods = mix(0.85, smooth(3.5, 8, out) * 0.9, share);
			soil.clear = share > 0.3 ? 1 - smooth(2.6, 4.2, out) : 0;
			soil.grass = 0;
		},
		carve: hanging ? gorge(within, mid.y - 24, 12.5, seed) : undefined,
		decks: hanging ? [[mid.s - HANGING.reach, mid.s + HANGING.reach]] : [],
	};
}

function ridgeGround({ visit, off, seed }: About): Make {
	const trees = visit.unique === "seaOfClouds" ? 0.2 : 0.7;
	return {
		lie(soil, at, x, z) {
			const { out } = off(at);
			const lump = noise2(x / 6, z / 6, seed + 41);
			soil.h =
				at.y -
				0.05 +
				0.45 * smooth(0.3, 1.6, out) * (lump - 0.35) -
				0.34 * Math.max(0, out - 1.8) * (0.8 + 0.5 * lump);
			soil.woods =
				trees *
				smooth(24, 38, out) *
				smooth(0.45, 0.6, noise2(x / 21, z / 21, seed + 42));
			soil.sand =
				0.6 *
				smooth(0.6, 0.76, noise2(x / 8, z / 8, seed + 43)) *
				(1 - smooth(8, 20, out));
			soil.bloom[1] = 0.45 * smooth(0.6, 0.72, noise2(x / 6, z / 6, seed + 44));
			soil.grass = 1 - smooth(0.25, 0.5, soil.sand);
		},
		decks: [],
	};
}

/** Metres either side of the pass's middle that its bridge and its tunnel reach. */
export const SPAN = 21;
export const BORE = 13;
function passGround({ visit, mid, off, seed, within }: About): Make {
	const { dress, unique } = visit;
	const tunnel = unique === "stoneTunnel";
	const arches = unique === "brickArches";
	const bridged = dress === "bridge" && !tunnel && !arches;
	const avenue = dress === "avenue";
	return {
		lie(soil, at, x, z) {
			const { l, t, out } = off(at);
			const lump = noise2(x / 6, z / 6, seed + 45);
			soil.h =
				at.y -
				0.05 +
				(t < 0
					? 0.5 * smooth(0.6, 2.4, out) * lump +
						(avenue ? 0.1 : 0.62) *
							Math.max(0, out - 1.5) *
							(1 - 0.4 * smooth(8, 26, out))
					: -(avenue ? 0.08 : 0.5) *
						Math.max(0, out - 1.6) *
						(1 - 0.3 * smooth(10, 30, out)));
			if (tunnel) {
				// A spur of the hill, that the way goes under; dug away before its mouths.
				const over = 1 - smooth(BORE - 3, BORE + 7, Math.abs(l));
				const hill = 8.6 + 0.12 * -t + 1.4 * lump;
				soil.h = Math.max(
					soil.h,
					at.y + hill * over * smooth(1.1, 1.3, out) * (1 - smooth(24, 40, t)),
				);
			}
			if (arches)
				soil.h = mix(
					at.y - 0.05 + 0.12 * lump,
					soil.h,
					smooth(7, 15, Math.abs(l)),
				);
			soil.woods = 0.92 * smooth(avenue ? 9 : 5, avenue ? 14 : 9, out);
			soil.clear = arches ? 1 - smooth(5, 7, Math.abs(l)) : 0;
			soil.grass = 1 - smooth(4, 8, out);
		},
		carve: bridged ? gorge(within, mid.y - 27, SPAN - 1.5, seed) : undefined,
		decks: bridged ? [[mid.s - SPAN, mid.s + SPAN]] : [],
		lid: tunnel
			? { from: mid.s - BORE, to: mid.s + BORE, half: 3.9 }
			: undefined,
	};
}

/** Two ways through the woods: a bank on the upper side, the ground going down on the other. */
/**
 * How thick the woods stand: old broad trees far apart, with glades between; cedars close and dark; birches thin and
 * light, on grass.
 */
function thickness(dress: DressName, x: number, z: number, seed: number) {
	if (dress === "cedars") return 1;
	const glade = noise2(x / 23, z / 23, seed + 47);
	return dress === "birches"
		? mix(0.26, 0.42, smooth(0.3, 0.6, glade))
		: mix(0.16, 0.66, smooth(0.32, 0.5, glade));
}
function woodsGround({ visit, off, seed, within }: About): Make {
	const { dress, unique } = visit;
	return {
		lie(soil, at, x, z) {
			const { l, t, out } = off(at);
			const lump = noise2(x / 4.5, z / 4.5, seed + 30);
			soil.h =
				at.y -
				0.05 +
				(t < 0
					? 1.5 * smooth(0.3, 3.4, out) * (0.6 + 0.8 * lump) +
						0.08 * Math.max(0, out - 5)
					: 0.5 * smooth(0.2, 1.6, out) * lump - 1.6 * smooth(3, 12, out));
			soil.woods = thickness(dress, x, z, seed);
			soil.grass = 1 - smooth(0.45, 0.6, soil.woods);
			if (dress === "birches")
				soil.bloom[0] =
					0.5 * smooth(0.5, 0.66, noise2(x / 7, z / 7, seed + 46));
			if (unique === "giantTree") {
				const { along, down } = within(x, z);
				const from = Math.hypot(along, down + 7);
				soil.h += 0.7 * (1 - smooth(2, 7, from)) * smooth(0.6, 2, out);
				soil.clear = Math.max(soil.clear, 1 - smooth(6.5, 8.5, from));
			}
			if (unique === "fallenTrunk")
				// It lies from bank to bank, high enough to go under.
				soil.h = mix(
					soil.h,
					at.y + 2.35 * smooth(0.7, 3.2, out),
					1 - smooth(2.5, 9, Math.abs(l)),
				);
			if (unique === "fallenTrunk")
				soil.clear = Math.max(
					soil.clear,
					(1 - smooth(2, 4, Math.abs(l))) * (1 - smooth(9, 11, out)),
				);
		},
		decks: [],
	};
}

const grounds: Record<SceneName, (about: About) => Make> = {
	woods: woodsGround,
	stream: streamGround,
	waterfall: fallGround,
	cutting: cuttingGround,
	cliff: cliffGround,
	shore: shoreGround,
	flowers: flowersGround,
	silverGrass: silverGround,
	pond: pondGround,
	rockPath: rockPathGround,
	ridge: ridgeGround,
	pass: passGround,
};

/** A deck from `a` to `b`, gone on with at both ends until the ground bears the way again, and does for a few steps. */
function ashore(
	route: Route,
	{ lie, carve }: Pick<Plan, "lie" | "carve">,
	[a, b]: [number, number],
): [number, number] {
	const bears = (s: number) => {
		const { x, y, z, heading } = route.at(s);
		return [-PATH_HALF, 0, PATH_HALF].every((u) => {
			const at = [
				x - Math.sin(heading) * u,
				z + Math.cos(heading) * u,
			] as const;
			const near = { s, u, away: Math.abs(u), y, heading };
			const soil = bare();
			lie(soil, near, ...at);
			carve?.(soil, ...at, near);
			return soil.h > y - 0.15;
		});
	};
	const [step, steps, most] = [0.25, 6, 12];
	const end = (from: number, way: 1 | -1) => {
		let d = 0;
		for (let held = 0; held < steps && d < most; d += step)
			held = bears(from + way * d) ? held + 1 : 0;
		return from + way * Math.max(0, d - steps * step);
	};
	return [end(a, -1), end(b, 1)];
}

/** Works out how the ground lies in the scene `visit`. */
export function planOf(route: Route, visit: Visit): Plan {
	const mid = route.at((visit.from + visit.to) / 2);
	const { side } = visit;
	const [c, s] = [Math.cos(mid.heading), Math.sin(mid.heading)];
	const place: Plan["place"] = (along, down) => ({
		x: mid.x + c * along - s * down * side,
		z: mid.z + s * along + c * down * side,
	});
	const within: Plan["within"] = (x, z) => {
		const [dx, dz] = [x - mid.x, z - mid.z];
		return { along: dx * c + dz * s, down: (dz * c - dx * s) * side };
	};
	const half = halfOf(visit.scene);
	const made = grounds[visit.scene]({
		visit,
		mid,
		seed: Math.floor(hash2(visit.index, route.seed % 9973, 17) * 9000),
		place,
		within,
		off: (at) => ({
			l: at.s - mid.s,
			t: at.u * side,
			out: Math.max(0, at.away - half - 0.25),
		}),
	});
	return {
		...made,
		decks: made.decks
			.filter(([a, b]) => b > a)
			.map((deck) =>
				visit.scene === "waterfall" ? ashore(route, made, deck) : deck,
			),
		visit,
		mid,
		place,
		within,
	};
}
