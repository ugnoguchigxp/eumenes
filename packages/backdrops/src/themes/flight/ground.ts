import { cloudWind } from "../../parts/clouds/volume";
import {
	everywhere,
	mountainKinds,
	rangeHeight,
	type Layout,
	type MountainName,
	type Stock,
} from "../../parts/mountains";
import {
	cinderAt,
	craterOf,
	ventsNear,
	type Crater,
} from "../../parts/volcano";
import { TILE, noise, type Octave } from "../../parts/noise";
import { smooth } from "../../parts/vector";
import type { FlightCountry } from "./environment";
import { iceAt } from "./ice";
import {
	ROCK_CELL,
	createDuneLand,
	type DuneHeights,
	type DuneLand,
} from "../../parts/dunes";
import { bottomOf, isleHeight, isleStock, islesOver, seabed } from "./isles";
import { OASIS_CELL, oasisAt, withOasis, type Oasis } from "./oasis";

/**
 * The ground the flight crosses, as heights in metres. The same formulas run twice: here, for the
 * flight to keep clear of the ground ahead, and in the vertex shader (heights.ts), which draws it.
 * Only the large shapes are worked out here; the fine ones are allowed for by the clearance.
 * Places are kept as a tile and a position in it (../../parts/noise.ts).
 */
/**
 * The mountains (../../parts/mountains): those in stock, worn by rivers when the flight is first shown, and
 * how each country sets them down. The sea of clouds has all kinds, a volcano among them; the
 * fjords steep mountains cut by ice, with glaciers and open water between; the land of volcanoes
 * those alone, of four shapes, and now and then what is left of a dead one.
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
		["gullied", 31],
		["breached", 17],
		["caldera", 203],
		["neck", 12],
	] as const
).map(([name, seed]) => ({ kind: mountainKinds[name], seed, cells: 1024 }));
export type MountainCountry = "clouds" | "glacier" | "volcano";
export const isMountainous = (land: FlightCountry): land is MountainCountry =>
	land === "clouds" || land === "glacier" || land === "volcano";
/** How often each of the stock stands: the mountains of a kind share its turns. */
const often = (turns: Partial<Record<MountainName, number>>) =>
	stock.map(({ kind }) => {
		const own = Object.entries(turns).find(
			([name]) => mountainKinds[name as MountainName] === kind,
		)?.[1];
		if (own === undefined) return 0;
		return own / stock.filter((other) => other.kind === kind).length;
	});
const turns: Record<MountainCountry, Partial<Record<MountainName, number>>> = {
	clouds: { range: 3, wall: 2, horn: 3, volcano: 2 },
	glacier: { arete: 9, horn: 1 },
	volcano: { volcano: 14, gullied: 16, breached: 18, caldera: 13, neck: 3 },
};
const standingIn = (land: MountainCountry) =>
	often(turns[land]).flatMap((turn, index) => (turn > 0 ? [index] : []));
/** Which of the stock stand in the country: it need not wait for the others. */
export const needed: Record<MountainCountry, readonly number[]> = {
	clouds: standingIn("clouds"),
	glacier: standingIn("glacier"),
	volcano: standingIn("volcano"),
};
/** From the middling to the great: broader ones are taller, so none is stretched into a needle. */
const size = [0.85, 1.25] as const;
export const plans: Record<MountainCountry, Layout> = {
	clouds: everywhere({
		seed: 5,
		cell: 6200,
		often: often(turns.clouds),
		size,
		tall: [0.75, 1.25],
	}),
	glacier: everywhere({
		seed: 11,
		cell: 5600,
		often: often(turns.glacier),
		size,
		tall: [0.8, 1.15],
	}),
	// (Smaller and close together, so that hardly a minute goes by without a crater in sight.)
	volcano: everywhere({
		seed: 23,
		cell: 4000,
		often: often(turns.volcano),
		size: [0.55, 0.85],
		tall: [0.6, 0.95],
		meet: 90,
	}),
};
const massifHeights: Float32Array[] = [];
/** Those of the stock that are volcanoes; and for each of the stock, which of those it is, or -1. */
const volcanoes = stock.flatMap(({ kind }, index) =>
	kind.built === "cone" ? [index] : [],
);
export const volcanoOf = stock.map((_, index) => volcanoes.indexOf(index));
const craters: (Crater | undefined)[] = [];
/** Takes one stock mountain's heights, once made. */
export function setMassif(index: number, height: Float32Array) {
	massifHeights[index] = height;
	if (volcanoes.includes(index)) craters[index] = craterOf(height);
}
/** The volcanoes, once they are made: their heights, what their lava's ways come from, and their craters. */
export const volcanoesMade = () =>
	volcanoes.map((index) => ({
		height: massifHeights[index]!,
		seed: stock[index]!.seed,
		crater: craters[index]!,
	}));
/** The craters within `reach` cells of absolute metres `x`, `z`, the nearest first, as they stand in the land. */
export const cratersNear = (x: number, z: number, reach: number) =>
	ventsNear(plans.volcano, craters, x, z, reach).map((vent) => ({
		...vent,
		y: vent.y + footAt("volcano", vent.x, vent.z),
	}));
const isleHeights: Float32Array[] = [];
/** Takes the heights of one of the islands' mountains (./isles.ts), once made. */
export function setIsle(index: number, height: Float32Array) {
	isleHeights[index] = height;
}
/** Whether the country's ground is known: the mountains and the dunes take a moment to be made. */
export const groundReady = (land: FlightCountry) => {
	if (land === "desert") return sands !== undefined;
	return isMountainous(land)
		? needed[land].every((i) => massifHeights[i] !== undefined)
		: isleStock.every((_, i) => isleHeights[i] !== undefined);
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
		rangeHeight(plans[land], massifHeights, tx * TILE + x, tz * TILE + z) +
		rollAt(land, x, z, tx, tz)
	);
}
/** How high the land the mountains stand on lies. */
function rollAt(
	land: MountainCountry,
	x: number,
	z: number,
	tx: number,
	tz: number,
) {
	const { sunk, plain } = footing[land];
	return plain.reduce((sum, o) => sum + o.a * noise(x, z, tx, tz, o.m), -sunk);
}
/** The same at absolute metres. */
function footAt(land: MountainCountry, x: number, z: number) {
	const tx = Math.floor(x / TILE);
	const tz = Math.floor(z / TILE);
	return rollAt(land, x - tx * TILE, z - tz * TILE, tx, tz);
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
	// (Dry: the water lies far below.)
	volcano: {
		sunk: 60,
		water: -5000,
		plain: [
			{ m: 2, a: 60 },
			{ m: 7, a: 22 },
		],
	},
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
 * The sea of clouds lies over high mountains: the deck is a volume of cloud (../../parts/clouds), drawn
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
 * another quarter. The wind's own waves on it are the water's (../../parts/waters), higher where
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
 * A sand sea: dunes laid across the wind, with rock standing out of them here and there (../../parts/dunes)
 * and, seldom, an oasis in a hollow (./oasis.ts).
 */
let sands: DuneLand | undefined;
const oasesFound = new Map<string, Oasis | undefined>();
/** Takes the desert's heights, once made. */
export function setDesert(heights: DuneHeights) {
	sands = createDuneLand(heights);
	oasesFound.clear();
}
/** The desert without its oases, once it is made. */
export function desertLand() {
	if (!sands) throw new Error("The desert is not made yet");
	return sands;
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
/** The oasis in one wide cell of the desert (./oasis.ts), if it holds one. */
export const desertOasis = (i: number, j: number) =>
	found(oasesFound, i, j, () => {
		const { sandAt, rockAt } = desertLand();
		return oasisAt(i, j, sandAt, (x, z) => {
			const ci = Math.floor(x / ROCK_CELL);
			const cj = Math.floor(z / ROCK_CELL);
			for (let b = -1; b <= 1; b++)
				for (let a = -1; a <= 1; a++) {
					const rock = rockAt(ci + a, cj + b);
					if (rock && Math.hypot(rock.x - x, rock.z - z) < 950) return true;
				}
			return false;
		});
	});
/** The desert's ground at absolute metres. */
export function desertAt(x: number, z: number) {
	const h = desertLand().heightAt(x, z);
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
	if (land === "volcano") {
		const h = mountainAt(land, x, z, tx, tz);
		return h + cinderAt(x, z, tx, tz, h - rollAt(land, x, z, tx, tz));
	}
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
	// (And the lava standing in the craters.)
	volcano: 50,
};
