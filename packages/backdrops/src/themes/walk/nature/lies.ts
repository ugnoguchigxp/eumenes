import type { StreamPoint } from "../../../parts/streams/shape";
import { hash2, noise2 } from "../../../parts/value-noise";
import { clamp, mix, smooth } from "../../../parts/vector";
import { HANGING, type SceneName } from "./kinds";
import type { Near, Route, Visit, WayPoint } from "./route";
import { lumps, rolling, type Carve, type Lie } from "./soil";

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
	/** Standing water, its level, and how far within its edge a place is (metres; less than 0 outside it). */
	pond?: { level: number; inside(x: number, z: number): number; reach: number };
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

type Brook = {
	/** Metres its water lies under the way where they cross, and half its width there. */
	drop: number;
	half(down: number): number;
	/** Its middle's place along the way, and its level over that where it crosses, `down` metres on. */
	middle(down: number): number;
	level(down: number): number;
	from: number;
	to: number;
	/** How steeply its banks rise, and how far out they are the brook's. */
	bank: number;
	wide: number;
};

/** A stair of falls: `steps` are where each is and how high. */
const stair =
	(slope: number, steps: readonly (readonly [at: number, high: number])[]) =>
	(down: number) => {
		let level = -slope * down;
		for (const [at, high] of steps)
			level +=
				high * (1 - smooth(at - 0.35, at + 0.35, down)) - (at > 0 ? high : 0);
		return level;
	};

/** Digs a brook's bed into the ground, with shingle beside it and a bank up from there. */
function digging(
	brook: Brook,
	level: number,
	within: Plan["within"],
	seed: number,
): Carve {
	return (soil, x, z) => {
		const { along, down } = within(x, z);
		if (down < brook.from || down > brook.to) return;
		const off = Math.abs(along - brook.middle(down));
		if (off > 40) return;
		const half = brook.half(down);
		const out = off - half;
		const bed =
			level +
			brook.level(down) +
			0.22 +
			0.45 * lumps(x, z, 3.2, seed + 20) -
			(out < 0
				? 0.75 * Math.sqrt(Math.max(0, 1 - (off / half) ** 2)) + 0.12
				: 0) +
			Math.max(0, out - 0.6) * brook.bank +
			1.1 * smooth(1.5, 6, out) * (1 + rolling(x, z, 7, seed + 21));
		const share =
			smooth(brook.from, brook.from + 10, down) *
			(1 - smooth(brook.to - 14, brook.to, down));
		const carved = Math.min(
			soil.h,
			mix(bed, soil.h, smooth(brook.wide * 0.4, brook.wide, out)),
		);
		soil.h = mix(soil.h, carved, share);
		if (share < 0.5) return;
		soil.bank = Math.min(soil.bank, out);
		soil.clear = Math.max(soil.clear, 1 - smooth(1.6, 3, out));
		soil.grass *= smooth(0.8, 1.8, out);
	};
}
const run = (brook: Brook, level: number, place: Plan["place"]) => {
	const points: StreamPoint[] = [];
	for (let down = brook.from + 4; down <= brook.to - 6;) {
		points.push({
			...place(brook.middle(down), down),
			level: level + brook.level(down),
			half: brook.half(down) + 0.35,
		});
		// (Closer together where it falls.)
		const drop = brook.level(down) - brook.level(down + 1);
		down += drop > 0.4 ? 0.1 : 1;
	}
	return points;
};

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

/** A brook under a bridge; or a pool of it, wide and still, close under a bridge of boards. */
function streamGround({ visit, mid, seed, place, within, off }: About): Make {
	const { dress, unique } = visit;
	const pool = unique === "bluePool";
	const drop = pool
		? 0.42
		: { maples: 3.3, mossy: 1.7, boulders: 2.4 }[dress as "maples"];
	const phase = hash2(visit.index, 5, seed) * 6;
	const brook: Brook = {
		drop,
		half: (down) =>
			(pool ? 1.9 + 3.7 * Math.exp(-((down / 9) ** 2)) : 1.9) +
			0.45 * Math.sin(down * 0.31 + phase),
		middle: (down) =>
			2.1 * (Math.sin(down * 0.13 + phase) - Math.sin(phase)) +
			0.8 * (Math.sin(down * 0.31 + phase * 2) - Math.sin(phase * 2)),
		level: stair(pool ? 0.012 : 0.055, [
			[-34, 1.7],
			[-19, pool ? 3 : 2.5],
			[pool ? -11 : -7, pool ? 1.1 : 0.5],
			[pool ? 11 : 9, pool ? 1.2 : 0.7],
			[24, 1.2],
		]),
		from: -62,
		to: 74,
		bank: 0.62,
		wide: pool ? 15 : 22,
	};
	const level = mid.y - drop;
	const dig = digging(brook, level, within, seed);
	const long = pool
		? 5.4
		: { maples: 5.2, mossy: 5.6, boulders: 6 }[dress as "maples"];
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
			soil.woods = 0.86;
			soil.grass = 0;
		},
		carve: dig,
		stream: run(brook, level, place),
		decks: [
			dress === "maples" && !pool ? [0, 0] : [mid.s - long, mid.s + long],
		],
	};
}

/** A cliff with water coming down it, a pool at its foot, and the brook out of that under the way. */
function fallGround(about: About): Make {
	const { visit, mid, seed, place, within, off } = about;
	const { dress, unique } = visit;
	if (unique === "fallToWalkBehind") return behindFallGround(about);
	const great = unique === "greatFall";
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
			1.7 * Math.sin(Math.max(0, down + 5) * 0.12) * smooth(-5, 8, down) -
			(down > 0 ? 0 : 0),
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
			soil.woods = 0.9;
			soil.clear = Math.max(
				soil.clear,
				(1 - smooth(round + 1.5, round + 3.2, from)) * smooth(2, -2, down + 1),
			);
			soil.grass = 0;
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

function pondGround({ visit, mid, off, seed, within }: About): Make {
	const level = mid.y - 0.55;
	const long = visit.long * 0.34;
	const inside = (x: number, z: number) => {
		const { along, down } = within(x, z);
		const wide = down > 0 ? 24 : 15;
		const r = Math.hypot(along / long, down / wide);
		return (
			(1 - r) * Math.min(long, wide) +
			2.6 * lumps(x, z, 11, seed + 35) * smooth(0.2, 0.8, r) +
			0.9 * lumps(x, z, 4, seed + 36)
		);
	};
	// The boards lie wherever there is water under the way.
	const decks: [number, number][] = [[mid.s - long - 1.5, mid.s + long + 1.5]];
	const island = visit.unique === "mistyIsland";
	return {
		lie(soil, at, x, z) {
			const { out } = off(at);
			soil.h =
				at.y -
				0.05 +
				0.16 * smooth(0.2, 1, out) * noise2(x / 3, z / 3, seed) +
				0.03 * Math.max(0, out - 6);
			soil.woods = 0.9 * smooth(27, 36, out);
			soil.silver =
				0.35 *
				smooth(0.5, 0.62, noise2(x / 9, z / 9, seed + 68)) *
				smooth(2, 5, out);
			soil.bloom[0] = 0.4 * smooth(0.55, 0.7, noise2(x / 7, z / 7, seed + 69));
		},
		carve(soil, x, z) {
			const { along, down } = within(x, z);
			if (Math.abs(along) > long + 12 || Math.abs(down) > 34) return;
			const deep = inside(x, z);
			if (deep > -5) {
				const shore =
					level +
					0.12 -
					0.42 * smooth(-0.3, 1.2, deep) -
					0.055 * clamp(deep, 0, 12) +
					0.05 * Math.max(0, -deep);
				soil.h = mix(shore, soil.h, smooth(-0.6, -5, deep));
			}
			if (island) {
				const from = Math.hypot(along + 3, (down - 14.5) * 1.25);
				soil.h = Math.max(
					soil.h,
					level +
						1.5 * smooth(4.4, 1.2, from + 0.8 * lumps(x, z, 3, seed + 37)) -
						0.5,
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
		pond: { level, inside, reach: Math.max(long, 26) + 4 },
		decks,
	};
}

/** Digs a gorge across the way, `half` metres to either side of the middle at its top and `deep`. */
const gorge =
	(within: Plan["within"], bottom: number, half: number, seed: number): Carve =>
	(soil, x, z) => {
		const { along, down } = within(x, z);
		if (Math.abs(along) > half * 2 || Math.abs(down) > 95) return;
		const own =
			half * (1 + 0.004 * down) + 1.6 * lumps(x, z, 8, seed + 38) - 0.3;
		const deep = own - Math.abs(along - 3 * Math.sin(down / 26));
		if (deep < -3) return;
		const floor = bottom + 2.4 * noise2(x / 6, z / 6, seed + 39) - 0.06 * down;
		const cut = Math.min(
			soil.h,
			mix(soil.h, floor, smooth(-0.6, half * 0.62, deep)),
		);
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
function woodsGround({ visit, off, seed, within }: About): Make {
	const { unique } = visit;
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
			soil.woods = 1;
			soil.grass = 0;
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
		decks: made.decks.filter(([a, b]) => b > a),
		visit,
		mid,
		place,
		within,
	};
}
