import { trainRangeAt, trainRanges, trainRangesRaised } from "./ranges";
import {
	landscapeAt,
	mix,
	noise,
	reliefAt,
	shoresAt,
	type Route,
} from "./route";
import { terracesOf } from "./terraces";
import { smooth } from "../../parts/vector";

/**
 * The land the line crosses, as values that change smoothly along it, and one height for every
 * point, from which the plain, the hills, the mountains and the sea floor are all drawn. Every far
 * and near piece of ground asks the same `height`, so they meet.
 *
 * x runs along the line (metres from its start), z away from the window (negative), y up.
 */

/** The surface of the sea and of rivers. */
export const WATER = -0.5;
/**
 * Between these heights the plain gives way to a hill's foot: the plain is uneven by a metre or
 * so, and nearly all ground above it is steep. Town, fields and villages lie on the plain alone, but for
 * the few hills whose foot is cut into rice terraces (./terraces.ts).
 */
export const FOOT = [1, 3] as const;
/**
 * Metres back from the line between which the foot of a tunnel's hill is cut away, so that it stands clear of
 * the line: a face of rock hides the drop (./cuttings.ts).
 */
export const CUT = { near: 14, far: 17 } as const;
/** Metres either side of a river within which the mountains draw back from it. */
const RIVER_VALLEY = 600;

function hash2(seed: number, x: number, z: number) {
	return mix(mix(seed, x), z) / 4294967296;
}
/** Smooth value noise over the ground, 0 to 1. */
export function noise2(seed: number, x: number, z: number) {
	const ix = Math.floor(x);
	const iz = Math.floor(z);
	const fx = x - ix;
	const fz = z - iz;
	const u = fx * fx * (3 - 2 * fx);
	const v = fz * fz * (3 - 2 * fz);
	const a = hash2(seed, ix, iz);
	const b = hash2(seed, ix + 1, iz);
	const c = hash2(seed, ix, iz + 1);
	const d = hash2(seed, ix + 1, iz + 1);
	return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Several octaves of noise, about 0 to 1. */
function fbm(seed: number, x: number, z: number, octaves: number) {
	let sum = 0;
	let amp = 0.5;
	let total = 0;
	for (let i = 0; i < octaves; i++) {
		sum += amp * noise2(seed + i, x, z);
		total += amp;
		x = x * 2.03 + 17.1;
		z = z * 2.03 - 9.7;
		amp *= 0.5;
	}
	return sum / total;
}
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export type Landscape = {
	urban: number;
	relief: number;
	/** 1 where the sea comes close to the line, 0 where there is none. */
	sea: number;
	forest: number;
	farm: number;
	/** How much of it is factories. */
	works: number;
};

/** What the mountains have in a point's height: their own, and how much of it stands there (0 to 1). */
export type Raised = { range: number; share: number };

export function createLand(route: Route) {
	const seed = route.seed;
	/** 1 by the sea, 0 inland: only in the sea's own stretches of the line (see route.ts). */
	function sea(x: number) {
		return landscapeAt(seed, x, route.landscape).sea;
	}
	function along(x: number): Landscape {
		const urban = route.urbanity(x);
		const relief = reliefAt(seed, x, route.landscape);
		const wild = noise(seed + 26, x / 500);
		return {
			urban,
			relief,
			sea: sea(x),
			forest: clamp(0.2 + 0.9 * relief - 1.3 * urban + 0.5 * (wild - 0.5)),
			farm: clamp((1 - 1.2 * relief) * (1 - 1.6 * urban) * 1.9),
			works: route.works(x),
		};
	}
	/** Metres from the line to the sea's edge; Infinity where no sea is near. */
	function shore(x: number) {
		const near = sea(x);
		if (near < 0.04) return Number.POSITIVE_INFINITY;
		// Coves and capes: the edge comes and goes.
		const cove = 0.65 + 0.7 * noise(seed + 25, x / 380);
		return (45 + (1 - near) ** 2 * 2800) * cove;
	}
	/** What every point across the line at x shares; worked out once for a row of ground. */
	function column(x: number) {
		const look = along(x);
		const valley = 90 + (1 - look.relief) * 1300;
		return {
			x,
			look,
			flat: look.urban > 0.25 ? Math.max(valley, 380) : valley,
			edge: shore(x),
			rivers: route.between(x - 30, x + 30).filter((e) => e.kind === "river"),
			valleys: route
				.between(x - RIVER_VALLEY, x + RIVER_VALLEY)
				.filter((e) => e.kind === "river"),
			tunnels: route
				.between(x - 120, x + 120)
				.filter((e) => e.kind === "tunnel"),
		};
	}
	type Column = ReturnType<typeof column>;
	/** How far from the line the mountains begin: past the plain, and at sea well off the shore. */
	const clearOf = ({ look, flat, edge }: Column) =>
		Number.isFinite(edge)
			? flat + (Math.min(flat, edge + 350) - flat) * smooth(0.4, 0.8, look.sea)
			: flat;
	const ranges = trainRanges(seed, along, (x) => clearOf(column(x)));
	/** How much of the mountains' height stands at (x, z), 0 to 1: they leave the rivers a valley. */
	function shareAt(x: number, d: number, at: Column) {
		const clear = clearOf(at);
		let share = smooth(clear, clear + 250, d);
		for (const event of at.valleys) {
			const away =
				Math.abs(x - (event.start + event.end) / 2) -
				(event.end - event.start) / 2;
			share *=
				1 -
				(1 - smooth(20, RIVER_VALLEY - 150, away)) *
					(1 - smooth(1500, 3000, d));
		}
		return share;
	}
	/** The ground's height at (x, z); `raised`, if given, is told the mountains' part in it. */
	function height(
		x: number,
		z: number,
		at: Column = column(x),
		raised?: Raised,
	) {
		const { look, flat } = at;
		const d = -z;
		// The plain is not quite flat away from the town.
		const uneven = smooth(flat * 0.8, flat + 100, d);
		let h =
			uneven > 0 ? 3 * (fbm(seed + 60, x / 220, z / 220, 3) - 0.5) * uneven : 0;
		// The sea: past its edge the ground drops below the water.
		const edge = at.edge;
		if (Number.isFinite(edge)) {
			// Where the sea first comes into view its edge is far off and the drop is gentle, so no
			// cliff stands across the land as the train passes the place.
			const out =
				smooth(edge - 30, edge + 20, d) * smooth(0.04, 0.25, look.sea);
			const seabed = -4 - Math.min(d - edge, 500) * 0.03;
			h += (seabed - h) * out;
		}
		// The mountains stand on the plain, or on the sea floor as islands.
		let share = shareAt(x, d, at);
		const range = share > 0 ? trainRangeAt(ranges, x, z) : 0;
		h += share * range;
		// The hill a tunnel runs through comes right down to the line, and falls away past its mouths.
		for (const event of at.tunnels) {
			const inside = Math.min(x - event.start, event.end - x);
			const shoulder = smooth(-110, 30, inside);
			const top =
				(28 + 60 * look.relief) *
				smooth(6, 45, d) *
				shoulder *
				(0.06 + 0.94 * smooth(CUT.near, CUT.far, d));
			const hill = top + 6 * (fbm(seed + 80, x / 420, z / 420, 4) - 0.5);
			if (hill <= h) continue;
			h = hill;
			share = 0;
		}
		// Rivers cross under the line and run off between the hills.
		for (const event of at.rivers) {
			const wander =
				40 *
				(noise2(seed + 90, event.start / 50, d / 300) - 0.5) *
				smooth(40, 400, d);
			const middle = (event.start + event.end) / 2 + wander;
			const half = (event.end - event.start) / 2 - 6;
			const away = Math.abs(x - middle) - half;
			const channel = 1 - smooth(0, 12, away);
			const cut = channel * (1 - smooth(1500, 3000, d));
			// (Out at sea the floor lies deeper than a river's already.)
			h += Math.min(0, WATER - 2 - h) * cut;
			share *= 1 - cut;
		}
		if (raised) {
			raised.range = range;
			raised.share = share;
		}
		return h;
	}
	/** The rice terraces on the mountains' feet: among the mountains, clear of rivers and tunnels. */
	const terraces = terracesOf({
		raised: trainRangesRaised,
		profile(x) {
			const at = column(x);
			const { kind, town } = landscapeAt(seed, x, route.landscape);
			if (kind !== "mountains" || town > 0.1 || at.look.relief < 0.6)
				return null;
			if (at.rivers.length || at.tunnels.length) return null;
			return (back) => height(x, -back, at);
		},
	});
	/** Where a village stands among the fields: its houses, yards and the trees round them. */
	function settled(x: number, z: number) {
		const hamlet = smooth(0.6, 0.7, fbm(seed + 50, x / 240, z / 240, 3));
		// Lone farmsteads scattered over the fields between the hamlets.
		const homestead = smooth(0.8, 0.86, noise2(seed + 52, x / 60, z / 60));
		return Math.max(hamlet, homestead);
	}
	/**
	 * What covers the ground at (x, z) of height h: town, woods, fields, village, rice terraces. The ground's
	 * colours and the trees on it both ask this, so trees stand in the woods and not in a paddy.
	 */
	function cover(x: number, z: number, h: number, at: Column = column(x)) {
		const { look } = at;
		const d = -z;
		const level = 1 - smooth(...FOOT, h);
		let forest = Math.min(
			1,
			look.forest + Math.max(0, h - 8) / 80 + (d > at.flat ? 0.25 : 0),
		);
		// Houses scattered at the edge of a town stand in yards and gardens, not in the fields.
		const edge = d < at.flat ? level * smooth(0.1, 0.25, look.urban) : 0;
		let farm = look.farm * level * (h > WATER + 0.3 ? 1 : 0) * (1 - edge);
		let village = Math.max(farm > 0.2 && d > 30 ? settled(x, z) : 0, edge);
		const town = level * look.urban * (d < at.flat + 600 ? 1 : 0.4);
		let steps = 0;
		const own = terraces.at(x, d);
		if (own) {
			steps = own.steps;
			forest *= 1 - Math.max(own.steps, own.valley);
			farm = Math.max(farm, own.valley * level);
			village += (own.yards * level - village) * own.valley;
		}
		return { town, forest, farm, village, steps };
	}
	return {
		seed,
		along,
		column,
		/** How far the flat ground by the line reaches before hills rise: a town spreads, a valley closes in. */
		floor: (x: number) => column(x).flat,
		shore,
		height,
		ranges,
		settled,
		terraces: terraces.of,
		/** Whether a place lies in the fields before rice terraces: there only the farms of ./countryside.ts stand. */
		inValley: (x: number, z: number) => (terraces.at(x, -z)?.valley ?? 0) > 0.5,
		cover,
		sea,
		/** The stretches by the sea in [from, to), and what lies on the line there. */
		shores: (from: number, to: number) =>
			shoresAt(seed, from, to, route.landscape),
		events: route.between,
	};
}
export type Land = ReturnType<typeof createLand>;
