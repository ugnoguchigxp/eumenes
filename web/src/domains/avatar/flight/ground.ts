import { cloudWind } from "../clouds/volume";
import {
	everywhere,
	mountainKinds,
	rangeHeight,
	siteIn,
	type Layout,
	type MountainName,
	type Stock,
} from "../mountains";
import type { FlightCountry } from "./environment";
import { iceAt } from "./ice";
import {
	ROCK_CELL,
	rocksOver,
	sandHeight,
	withRock,
	type DesertHeights,
} from "./dunes";
import { bottomOf, isleHeight, isleStock, islesOver, seabed } from "./isles";
import { OASIS_CELL, oasisAt, withOasis, type Oasis } from "./oasis";

/**
 * The ground the flight crosses, as heights in metres. The same formulas run twice: here, for the
 * flight to keep clear of the ground ahead, and in the vertex shader (heights.ts), which draws it.
 * Only the large shapes are worked out here; the fine ones are allowed for by the clearance.
 *
 * Places are kept as a tile and a position in it, so the numbers stay small however far the flight
 * goes: each noise has a whole number of cells to a tile, and its cells are counted from the tile's.
 */
export const TILE = 4096;

/** The same 32 bits for the same cell, here and in GLSL (unsigned arithmetic). */
export function hash(x: number, y: number) {
	let h = (Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841)) >>> 0;
	h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
	h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
	return (h ^ (h >>> 15)) >>> 0;
}

function grad(ix: number, iy: number): [number, number] {
	const h = hash(ix, iy);
	return [(h & 0xffff) / 32767.5 - 1, (h >>> 16) / 32767.5 - 1];
}

/**
 * Gradient noise with `m` cells to a tile, at `x`, `z` metres into the tile `tx`, `tz`: its value,
 * then its slope per metre in x and z (the same sums as `noised` in GLSL).
 */
export function noised(
	x: number,
	z: number,
	tx: number,
	tz: number,
	m: number,
): [number, number, number] {
	const cell = TILE / m;
	const px = x / cell;
	const pz = z / cell;
	const fx0 = Math.floor(px);
	const fz0 = Math.floor(pz);
	const fx = px - fx0;
	const fz = pz - fz0;
	const ix = fx0 + tx * m;
	const iz = fz0 + tz * m;
	const ga = grad(ix, iz);
	const gb = grad(ix + 1, iz);
	const gc = grad(ix, iz + 1);
	const gd = grad(ix + 1, iz + 1);
	const va = ga[0] * fx + ga[1] * fz;
	const vb = gb[0] * (fx - 1) + gb[1] * fz;
	const vc = gc[0] * fx + gc[1] * (fz - 1);
	const vd = gd[0] * (fx - 1) + gd[1] * (fz - 1);
	const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
	const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
	const dux = 30 * fx * fx * (fx * (fx - 2) + 1);
	const duz = 30 * fz * fz * (fz * (fz - 2) + 1);
	const k = va - vb - vc + vd;
	const v = va + ux * (vb - va) + uz * (vc - va) + ux * uz * k;
	const d = [0, 1].map(
		(i) =>
			ga[i]! +
			ux * (gb[i]! - ga[i]!) +
			uz * (gc[i]! - ga[i]!) +
			ux * uz * (ga[i]! - gb[i]! - gc[i]! + gd[i]!),
	);
	const dx = d[0]! + dux * (uz * k + vb - va);
	const dz = d[1]! + duz * (ux * k + vc - va);
	return [v, dx / cell, dz / cell];
}

/** Gradient noise with `m` cells to a tile, at `x`, `z` metres into the tile `tx`, `tz`. */
export function noise(x: number, z: number, tx: number, tz: number, m: number) {
	return noised(x, z, tx, tz, m)[0];
}

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** One layer of noise: cells to a tile and metres of height. */
export type Octave = { m: number; a: number };

/**
 * The mountains (../mountains): those in stock, worn by rivers when the flight is first shown, and
 * how each country sets them down. The sea of clouds has all kinds, a volcano among them; the
 * fjords steep mountains cut by ice, with glaciers and open water between.
 */
export const stock: readonly Stock[] = (
	[
		["range", 41],
		["range", 53],
		["range", 67],
		["wall", 54],
		["wall", 88],
		["horn", 66],
		["volcano", 92],
		["arete", 118],
		["arete", 131],
		["arete", 144],
	] as const
).map(([name, seed]) => ({ kind: mountainKinds[name], seed, cells: 1024 }));
export type MountainCountry = "clouds" | "glacier";
export const isMountainous = (land: FlightCountry): land is MountainCountry =>
	land === "clouds" || land === "glacier";
/** How often each of the stock stands: the mountains of a kind share its turns. */
const often = (turns: Partial<Record<MountainName, number>>) =>
	stock.map(({ kind }) => {
		const own = Object.entries(turns).find(
			([name]) => mountainKinds[name as MountainName] === kind,
		);
		const alike = stock.filter((other) => other.kind === kind).length;
		return (own?.[1] ?? 0) / alike;
	});
/** From the middling to the great: broader ones are taller, so none is stretched into a needle. */
const size = [0.85, 1.25] as const;
export const plans: Record<MountainCountry, Layout> = {
	clouds: everywhere({
		seed: 5,
		cell: 6200,
		often: often({ range: 3, wall: 2, horn: 3, volcano: 2 }),
		size,
		tall: [0.75, 1.25],
	}),
	glacier: everywhere({
		seed: 11,
		cell: 5600,
		often: often({ arete: 9, horn: 1 }),
		size,
		tall: [0.8, 1.15],
	}),
};
const massifHeights: Float32Array[] = [];
/** Takes one stock mountain's heights, once made. */
export function setMassif(index: number, height: Float32Array) {
	massifHeights[index] = height;
}
const isleHeights: Float32Array[] = [];
/** Takes the heights of one of the islands' mountains (./isles.ts), once made. */
export function setIsle(index: number, height: Float32Array) {
	isleHeights[index] = height;
}
/** Whether the country's ground is known: the mountains and the dunes take a moment to be made. */
export const groundReady = (land: FlightCountry) => {
	if (land === "desert") return made !== undefined;
	const [of, heights] = isMountainous(land)
		? [stock, massifHeights]
		: [isleStock, isleHeights];
	return of.every((_, i) => heights[i] !== undefined);
};

function mountainAt(
	land: MountainCountry,
	x: number,
	z: number,
	tx: number,
	tz: number,
) {
	if (!groundReady(land)) throw new Error("The mountains are not made yet");
	return (
		rangeHeight(plans[land], massifHeights, tx * TILE + x, tz * TILE + z) -
		footing[land].sunk +
		footing[land].plain.reduce(
			(sum, o) => sum + o.a * noise(x, z, tx, tz, o.m),
			0,
		)
	);
}

/**
 * How each country's mountains stand: metres the whole land lies lower (under the sea of clouds,
 * whose top the peaks stand well above; in the fjords so far that the sea fills the wide valleys),
 * the height of the still water, and the roll of the flat
 * land between the mountains, which leaves lakes and inlets in its hollows,
 * and in the fjords here a stretch of open sea, there one of land.
 */
export const footing: Record<
	MountainCountry,
	{ sunk: number; water: number; plain: readonly Octave[] }
> = {
	clouds: {
		sunk: 330,
		water: -335,
		plain: [
			{ m: 2, a: 75 },
			{ m: 7, a: 24 },
		],
	},
	glacier: { sunk: 200, water: 60, plain: [{ m: 1, a: 300 }] },
};

/**
 * The glacier country is a fjord: the sea comes into the valleys, glaciers come down to it, and
 * icebergs broken from them float on the still water. Metres, as the mountains'.
 */
export const fjord = {
	berg: {
		m: 16,
		from: 0.4,
		to: 0.52,
		height: 32,
		rough: { m: 157, a: 5 },
		/** Water at least this deep before a berg floats. */
		deep: 8,
	},
};

function bergAt(x: number, z: number, tx: number, tz: number) {
	const n = (m: number) => noise(x, z, tx, tz, m);
	const b = fjord.berg;
	const v = n(b.m) + 0.25 * n(97) + 0.12 * n(6);
	return smooth(b.from, b.to, v) * b.height;
}

/**
 * The sea of clouds lies over high mountains: the deck is a volume of cloud (../clouds), drawn
 * over the range; only the highest peaks stand out of it. Metres above the valley floors.
 */
export const clouds = {
	/** The deck's underside and top, and how high a tower of cloud climbs from it. */
	base: 120,
	top: 640,
	towers: 900,
	/** How the clouds drift, metres a second. */
	wind: cloudWind,
};

/**
 * The open ocean's swell (its islands: ./isles.ts). The swell is whole waves to a tile (no seam between
 * tiles): `n` waves along x and z, `a` metres high, crests the sharper the higher `s`. A long
 * swell from a far storm in three near lengths, so it comes in groups, and a cross swell from
 * another quarter. The wind's own sea on it is drawn from a spectrum (./ocean.ts), higher where
 * the sea runs rough (`roughSea`).
 */
export const ocean = {
	/** The sea's top for the flight, metres: the waves' crests reach about this, and the unseen margin covers the rest. */
	surface: 1.5,
	swell: [
		{ n: [16, -7], a: 1.0, s: 1.2 },
		{ n: [18, -7], a: 0.7, s: 1.2 },
		{ n: [15, -8], a: 0.5, s: 1.2 },
		{ n: [7, 27], a: 0.5, s: 1.1 },
		{ n: [9, 30], a: 0.32, s: 1.1 },
	] as { n: [number, number]; a: number; s: number }[],
	/**
	 * How rough the sea runs, from calm (0) to a fresh gale's white water (1): in reaches some
	 * kilometres across. The wind's sea is `low` to `high` times the spectrum's there, and in
	 * the shallows over the banks it is lower still.
	 */
	roughSea: { m: [2, 5] as const, low: 0.6, high: 1.6 },
};

/** The sea's bottom, its large shapes, `x`, `z` metres into the tile: metres over the sea. */
const bottomAt = (x: number, z: number, tx: number, tz: number) =>
	bottomOf(
		seabed.octaves
			.slice(0, 3)
			.reduce((sum, o) => sum + o.a * noise(x, z, tx, tz, o.m), 0),
	);
/** Where the islands stand. */
export const isles = islesOver((x, z) => {
	const tx = Math.floor(x / TILE);
	const tz = Math.floor(z / TILE);
	return bottomAt(x - tx * TILE, z - tz * TILE, tx, tz);
});

/**
 * A sand sea: dunes laid across the wind (./dunes), with rock standing out of them here and there
 * and, seldom, an oasis in a hollow (./oasis.ts).
 */
export const desert = {
	/** The floor the sand lies on rolls gently. */
	floor: { m: 3, a: 26 } as Octave,
	/** Shifts the dunes a little, so a square of them repeated does not look the same. */
	warp: [
		{ m: 6, a: 44 },
		{ m: 7, a: 44 },
	] as const,
	/** Shifts where the fields of dunes meet, so they do not along straight lines. */
	border: [
		{ m: 2, a: 2600 },
		{ m: 3, a: 2600 },
	] as const,
};

/** The desert's heights, once made, and what was found in it with them. */
let made: (DesertHeights & { standing: Layout }) | undefined;
const oasesFound = new Map<string, Oasis | undefined>();
/** Takes the desert's heights, once made. */
export function setDesert({ dunes, rocks }: DesertHeights) {
	made = {
		dunes,
		rocks,
		standing: rocksOver(
			rocks,
			(x, z) => {
				const { floor, dunes } = sandAt(x, z);
				return floor + dunes;
			},
			(x, z) => sandAt(x, z).floor,
		),
	};
	oasesFound.clear();
}
/** Where the desert's rocks stand (./dunes/outcrops.ts), once it is made. */
export function desertRocks() {
	if (!made) throw new Error("The desert is not made yet");
	return made.standing;
}

/** The desert's floor and the great dunes' height over it, at absolute metres. */
function sandAt(x: number, z: number) {
	if (!made) throw new Error("The desert is not made yet");
	const tx = Math.floor(x / TILE);
	const tz = Math.floor(z / TILE);
	const n = ({ m, a }: Octave) =>
		a * noise(x - tx * TILE, z - tz * TILE, tx, tz, m);
	const [wx, wz] = desert.warp;
	const [bx, bz] = desert.border;
	return {
		floor: n(desert.floor),
		dunes: sandHeight(made.dunes, x + n(wx), z + n(wz), x + n(bx), z + n(bz)),
	};
}
const found = <T>(
	kept: Map<string, T | undefined>,
	i: number,
	j: number,
	find: () => T | undefined,
) => {
	const key = `${i},${j}`;
	if (!kept.has(key)) {
		if (kept.size > 4096) kept.clear();
		kept.set(key, find());
	}
	return kept.get(key);
};
/** The rock in one cell of the desert (./dunes/outcrops.ts), if it holds any. */
export const desertRock = (i: number, j: number) => siteIn(desertRocks(), i, j);
/** The oasis in one wide cell of the desert (./oasis.ts), if it holds one. */
export const desertOasis = (i: number, j: number) =>
	found(oasesFound, i, j, () =>
		oasisAt(
			i,
			j,
			(x, z) => {
				const { floor, dunes } = sandAt(x, z);
				return floor + dunes;
			},
			(x, z) => {
				const ci = Math.floor(x / ROCK_CELL);
				const cj = Math.floor(z / ROCK_CELL);
				for (let b = -1; b <= 1; b++)
					for (let a = -1; a <= 1; a++) {
						const rock = desertRock(ci + a, cj + b);
						if (rock && Math.hypot(rock.x - x, rock.z - z) < 950) return true;
					}
				return false;
			},
		),
	);
/** The desert's ground at absolute metres. */
export function desertAt(x: number, z: number) {
	const { floor, dunes } = sandAt(x, z);
	const rock = desertRock(Math.floor(x / ROCK_CELL), Math.floor(z / ROCK_CELL));
	const h = rock
		? withRock(made!.standing, made!.rocks, rock, x, z, floor, dunes)
		: floor + dunes;
	const oasis = desertOasis(
		Math.floor(x / OASIS_CELL),
		Math.floor(z / OASIS_CELL),
	);
	return oasis ? withOasis(oasis, x, z, h) : h;
}

/**
 * The large shapes of the ground at `x`, `z` metres into tile `tx`, `tz`: metres above sea level
 * (the ocean), or the valley floors (mountains); in the desert, of the ground itself.
 */
export function heightAt(
	land: FlightCountry,
	x: number,
	z: number,
	tx: number,
	tz: number,
) {
	const n = (m: number) => noise(x, z, tx, tz, m);
	if (land === "clouds")
		return Math.max(footing.clouds.water, mountainAt(land, x, z, tx, tz));
	if (land === "glacier") {
		const h = mountainAt(land, x, z, tx, tz);
		const { water } = footing.glacier;
		const ice = iceAt(n);
		if (ice > 0) return Math.max(h, water + ice);
		if (h >= water) return h;
		const deep = smooth(fjord.berg.deep, fjord.berg.deep + 12, water - h);
		return water + deep * bergAt(x, z, tx, tz);
	}
	if (land === "ocean") {
		if (!groundReady(land)) throw new Error("The islands are not made yet");
		const bottom = bottomAt(x, z, tx, tz);
		return Math.max(
			ocean.surface,
			isleHeight(isles, isleHeights, tx * TILE + x, tz * TILE + z, bottom),
		);
	}
	return desertAt(tx * TILE + x, tz * TILE + z);
}

/** What the clearance must allow for: the fine shapes `heightAt` leaves out, and the swell. */
export const unseen: Record<FlightCountry, number> = {
	clouds: 20,
	ocean: 12,
	desert: 6,
	glacier: 20,
};
