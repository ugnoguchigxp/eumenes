import { landscapeAt, mix, noise, reliefAt, type Route } from "./route";

/**
 * The land the line crosses, as values that change smoothly along it, and one height for every
 * point, from which the plain, the hills, the mountains and the sea floor are all drawn. Every far
 * and near piece of ground asks the same `height`, so they meet.
 *
 * x runs along the line (metres from its start), z away from the window (negative), y up.
 */

/** The surface of the sea and of rivers. */
export const WATER = -0.5;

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
/** Sharp crests and soft valleys: noise folded at its middle, each octave weighted by the last. */
function ridged(seed: number, x: number, z: number, octaves: number) {
	let sum = 0;
	let amp = 0.5;
	let weight = 1;
	let total = 0;
	for (let i = 0; i < octaves; i++) {
		let n = 1 - Math.abs(2 * noise2(seed + 40 + i, x, z) - 1);
		n *= n * weight;
		weight = Math.min(1, n * 1.6);
		sum += amp * n;
		total += amp;
		x = x * 2.1 + 3.3;
		z = z * 2.1 + 7.9;
		amp *= 0.5;
	}
	return sum / total;
}
function smooth(a: number, b: number, x: number) {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
}
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export type Landscape = {
	urban: number;
	relief: number;
	/** 1 where the sea comes close to the line, 0 where there is none. */
	sea: number;
	forest: number;
	farm: number;
};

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
			tunnels: route
				.between(x - 120, x + 120)
				.filter((e) => e.kind === "tunnel"),
		};
	}
	type Column = ReturnType<typeof column>;
	/** The ground's height at (x, z). */
	function height(x: number, z: number, at: Column = column(x)) {
		const { look, flat } = at;
		const d = -z;
		// The plain is not quite flat away from the town.
		let h =
			3 *
			(fbm(seed + 60, x / 220, z / 220, 3) - 0.5) *
			smooth(flat * 0.8, flat + 100, d);
		// Hills and mountains: crests from folded noise, bent by noise so they wander.
		const wx = x / 1150 + 0.6 * fbm(seed + 70, x / 1500, z / 1500, 2);
		const wz = z / 1150 + 0.6 * fbm(seed + 71, x / 1500, z / 1500, 2);
		const crest =
			0.62 * ridged(seed, wx, wz, 5) +
			0.38 * fbm(seed + 80, x / 420, z / 420, 4);
		const amp = (35 + 560 * look.relief ** 1.4) * (1 + d / 4000);
		const rise = smooth(flat, flat + 220 + 900 * (1 - look.relief), d);
		// Far off there are always mountains of some size: the plain ends somewhere.
		const far = smooth(2500, 7000, d) * 260 * crest;
		h += Math.max(amp * rise * crest, far);
		// The sea: past its edge the ground drops below the water, but a high crest stays a cape or an island.
		const edge = at.edge;
		if (Number.isFinite(edge)) {
			// Where the sea first comes into view its edge is far off and the drop is gentle, so no
			// cliff stands across the land as the train passes the place.
			const out =
				smooth(edge - 30, edge + 20, d) * smooth(0.04, 0.25, look.sea);
			const island =
				smooth(0.58, 0.72, crest) * smooth(edge + 150, edge + 400, d);
			const seabed = -4 - Math.min(d - edge, 500) * 0.03;
			h += (seabed - h) * out * (1 - island);
		}
		// The hill a tunnel runs through comes right down to the line, and falls away past its mouths.
		for (const event of at.tunnels) {
			const inside = Math.min(x - event.start, event.end - x);
			const shoulder = smooth(-110, 30, inside);
			const top = (28 + 60 * look.relief) * smooth(6, 45, d) * shoulder;
			h = Math.max(h, top + 6 * (crest - 0.5));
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
			h += (WATER - 2 - h) * channel * (1 - smooth(1500, 3000, d));
		}
		return h;
	}
	/** Where a village stands among the fields: its houses, yards and the trees round them. */
	function settled(x: number, z: number) {
		const hamlet = smooth(0.6, 0.7, fbm(seed + 50, x / 240, z / 240, 3));
		// Lone farmsteads scattered over the fields between the hamlets.
		const homestead = smooth(0.8, 0.86, noise2(seed + 52, x / 60, z / 60));
		return Math.max(hamlet, homestead);
	}
	/**
	 * What covers the ground at (x, z) of height h: town, woods, fields, village. The ground's
	 * colours and the trees on it both ask this, so trees stand in the woods and not in a paddy.
	 */
	function cover(x: number, z: number, h: number, at: Column = column(x)) {
		const { look } = at;
		const d = -z;
		const level = Math.max(0, Math.min(1, 1 - (h - 2) / 30));
		const forest = Math.min(
			1,
			look.forest + Math.max(0, h - 8) / 80 + (d > at.flat ? 0.25 : 0),
		);
		// Houses scattered at the edge of a town stand in yards and gardens, not in the fields.
		const edge = d < at.flat ? smooth(0.1, 0.25, look.urban) : 0;
		const farm = look.farm * level * (h > WATER + 0.3 ? 1 : 0) * (1 - edge);
		const village = Math.max(farm > 0.2 && d > 30 ? settled(x, z) : 0, edge);
		const town = d < at.flat + 600 ? look.urban : look.urban * 0.4;
		return { town, forest, farm, village };
	}
	return {
		seed,
		along,
		column,
		/** How far the flat ground by the line reaches before hills rise: a town spreads, a valley closes in. */
		floor: (x: number) => column(x).flat,
		shore,
		height,
		settled,
		cover,
		sea,
	};
}
export type Land = ReturnType<typeof createLand>;
