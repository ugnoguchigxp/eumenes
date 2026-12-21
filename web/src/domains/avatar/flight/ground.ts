import type { FlightCountry } from "./environment";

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
 * A mountain range: sharp ridged crests in the large layers, then rougher ones, each damped where
 * the layers above it are already steep, so slopes stay rugged and valley floors smooth, as worn
 * by ice and water. `ridge`: 2 squares the crest, 1 leaves it, 0 is plain noise; `mean` is the
 * layer's average, taken off so the finer layers neither raise nor lower the land.
 */
export type MountainOctave = Octave & { ridge: 0 | 1 | 2; mean: number };
export const mountains = {
	octaves: [
		{ m: 2, a: 2200, ridge: 0, mean: 0 },
		{ m: 5, a: 2000, ridge: 1, mean: 0.86 },
		{ m: 11, a: 800, ridge: 1, mean: 0.86 },
		{ m: 23, a: 320, ridge: 1, mean: 0.86 },
		{ m: 47, a: 120, ridge: 1, mean: 0.86 },
		{ m: 97, a: 40, ridge: 0, mean: 0 },
		{ m: 199, a: 15, ridge: 0, mean: 0 },
		{ m: 409, a: 6, ridge: 0, mean: 0 },
	] as MountainOctave[],
	/** How strongly the steepness above damps a layer. */
	damp: 0.22,
	/**
	 * Ice fills the valleys: it lies on the broad shape (the first layer) this far down, more near a
	 * crest, so it gathers in the valleys between the ranges and not on them.
	 */
	fill: 120,
	fillCrest: 600,
	/** How smoothly the ice meets the rock, metres. */
	bank: 30,
	/** How many layers the flight's own look at the ground works out. */
	seen: 5,
};

/**
 * The range's height (`h`), its broad shape (the first layer) and how near the second layer's
 * crest is (1 on it), with the first `layers` layers.
 */
function mountainHeights(
	x: number,
	z: number,
	tx: number,
	tz: number,
	layers: number,
) {
	let h = 0;
	let dx = 0;
	let dz = 0;
	let broad = 0;
	let crest = 0;
	mountains.octaves.slice(0, layers).forEach((o, i) => {
		const [n, nx, nz] = noised(x, z, tx, tz, o.m);
		let v = n;
		let gx = nx;
		let gz = nz;
		if (o.ridge > 0) {
			const s = Math.sign(n);
			v = 1 - Math.abs(n);
			gx = -s * nx;
			gz = -s * nz;
			if (i === 1) crest = v;
			if (o.ridge === 2) {
				gx *= 2 * v;
				gz *= 2 * v;
				v *= v;
			}
		}
		v -= o.mean;
		const cell = TILE / o.m;
		dx += gx * cell;
		dz += gz * cell;
		h += (o.a * v) / (1 + mountains.damp * (dx * dx + dz * dz));
		if (i === 0) broad = h;
	});
	return { h, broad, crest };
}

/** Rock and ice: the ice on the broad shape, a smooth larger of the two. */
function mountainAt(x: number, z: number, tx: number, tz: number) {
	const { h, broad, crest } = mountainHeights(x, z, tx, tz, mountains.seen);
	const ice = broad - mountains.fill - mountains.fillCrest * crest ** 4;
	return smoothMax(h, ice, mountains.bank);
}

function smoothMax(a: number, b: number, k: number) {
	const t = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k));
	return a + (b - a) * t + k * t * (1 - t);
}

/** Metres the range stands lower in each land: under the cloud sea only the highest peaks show. */
export const sunk = { clouds: 200, glacier: 0 };

/**
 * The glacier country is a fjord: the sea comes into the valleys, glaciers come down to it, and
 * icebergs broken from them float on the still water. Metres, as the mountains'.
 */
export const fjord = {
	water: 60,
	berg: {
		m: 29,
		from: 0.47,
		to: 0.53,
		height: 24,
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
 * The sea of clouds lies over high mountains: the deck is a volume of cloud (volume.ts), drawn
 * over the range; only the highest peaks stand out of it. Metres above the valley floors.
 */
export const clouds = {
	/** The deck's underside and top, and how high a tower of cloud climbs from it. */
	base: 120,
	top: 640,
	towers: 900,
	/** How the clouds drift, metres a second. */
	wind: [4.2, 1.6] as const,
};

/**
 * The open ocean's swell and its islands. The swell is whole waves to a tile (no seam between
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
	island: [
		{ m: 4, a: 1 },
		{ m: 11, a: 0.45 },
		{ m: 29, a: 0.2 },
		{ m: 71, a: 0.08 },
		{ m: 181, a: 0.035 },
		{ m: 457, a: 0.014 },
	] as Octave[],
	/** Sea level in the island noise, and metres of height for each unit above it: an island now and then. */
	shore: 0.4,
	rise: 520,
	/** Metres of depth for each unit below it: shallow banks and reefs spread wide round the islands. */
	fall: 100,
};

/**
 * A sand sea of tall dunes across the wind, each with a steep slip face and smaller dunes on its
 * back, broken by flat gravel plains and, here and there, outcrops of banded rock.
 */
export const desert = {
	wind: [0.952, 0.305] as const,
	length: 560,
	height: 70,
	/** The dunes' height swells and falls across the sand sea. */
	heightBy: { m: 9 },
	warp: [
		{ m: 11, a: 190 },
		{ m: 37, a: 55 },
	] as Octave[],
	small: {
		wind: [0.243, 0.97] as const,
		length: 85,
		height: 5,
		heightBy: { m: 27 },
		warp: { m: 97, a: 22 },
	},
	/** Where the sand sea gives way to gravel plains. */
	field: { m: 5, from: -0.3, to: 0.15 },
	base: [
		{ m: 6, a: 22 },
		{ m: 19, a: 7 },
	] as Octave[],
	/** Where the crest is, as a share of one dune's length. */
	crest: 0.8,
	/**
	 * Mesas and buttes, now and then: where the sum of these noises passes `from`, a cliff of
	 * sandstone stands up to a flat top, a scree slope at its foot; higher still on the same rock,
	 * a second, smaller tier. The finer noises bite bays and spurs into the cliff line.
	 */
	mesa: {
		at: [
			{ m: 9, a: 1 },
			{ m: 23, a: 0.45 },
			{ m: 61, a: 0.16 },
			{ m: 157, a: 0.06 },
		] as Octave[],
		from: 0.3,
		/** How far below `from` the scree begins, how sharp the cliffs are, and where the upper tier begins. */
		talus: 0.13,
		cliff: 0.012,
		upper: 0.11,
		/** Share of the height: the scree, the lower cliff, the bench above it, the upper cliff. */
		shares: [0.27, 0.38, 0.06, 0.29] as const,
		height: 230,
		heightBy: { m: 4 },
		/** Metres under the sand floor where the rock begins. */
		foot: 25,
	},
	/** How smoothly sand banks up against the rock, metres. */
	bank: 14,
};

/**
 * Patterns laid along one heading (dunes, ripples) are counted from the world's origin, not the
 * tile's: each tile shifts them by this many metres (`uPhase` in the shaders).
 */
export const lines: Record<
	FlightCountry,
	readonly { along: readonly [number, number]; length: number }[]
> = {
	clouds: [],
	ocean: [],
	desert: [
		{ along: desert.wind, length: desert.length },
		{ along: desert.small.wind, length: desert.small.length },
		{ along: desert.wind, length: 0.9 },
	],
	glacier: [],
};

/** How far tile `tx`, `tz` shifts each of the country's patterns along their headings. */
export function phasesOf(land: FlightCountry, tx: number, tz: number) {
	const phases = [0, 0, 0];
	lines[land].forEach(({ along, length }, i) => {
		const d = TILE * (tx * along[0] + tz * along[1]);
		phases[i] = d - Math.floor(d / length) * length;
	});
	return phases as [number, number, number];
}

/** The dune's rise over the windward back to the crest, then the fall of the slip face. */
export function duneProfile(f: number, crest = desert.crest) {
	if (f < crest) {
		const s = f / crest;
		return 0.6 * s + 0.4 * s * s * (3 - 2 * s);
	}
	const s = (f - crest) / (1 - crest);
	return 1 - s * s * (3 - 2 * s);
}

const fract = (x: number) => x - Math.floor(x);

/** A mesa's height over its foot, as a share of its full height, for the sum of its noises. */
export function mesaProfile(p: number) {
	const { from, talus, cliff, upper, shares } = desert.mesa;
	const scree = smooth(from - talus, from, p);
	return (
		shares[0] * scree * scree +
		shares[1] * smooth(from, from + cliff, p) +
		shares[2] * smooth(from + cliff, from + upper, p) +
		shares[3] * smooth(from + upper, from + upper + cliff, p)
	);
}

/** The desert's rock, before it meets the sand: metres, below 0 where there is none. */
function desertRock(x: number, z: number, tx: number, tz: number) {
	const { at, height, heightBy, foot } = desert.mesa;
	const p = at.reduce((sum, o) => sum + o.a * noise(x, z, tx, tz, o.m), 0);
	const tall = height * (0.75 + 0.4 * noise(x, z, tx, tz, heightBy.m));
	return tall * mesaProfile(p) - foot;
}

/**
 * The large shapes of the ground at `x`, `z` metres into tile `tx`, `tz`: metres above sea level
 * (the ocean), the valley floors (mountains) or the sand sea's floor.
 */
export function heightAt(
	land: FlightCountry,
	x: number,
	z: number,
	tx: number,
	tz: number,
) {
	const n = (m: number) => noise(x, z, tx, tz, m);
	if (land === "clouds") return mountainAt(x, z, tx, tz) - sunk.clouds;
	if (land === "glacier") {
		const h = mountainAt(x, z, tx, tz);
		if (h >= fjord.water) return h;
		const deep = smooth(fjord.berg.deep, fjord.berg.deep + 12, fjord.water - h);
		return fjord.water + deep * bergAt(x, z, tx, tz);
	}
	if (land === "ocean") {
		const e = ocean.island
			.slice(0, 3)
			.reduce((sum, o) => sum + o.a * n(o.m), 0);
		return Math.max(ocean.surface, (e - ocean.shore) * ocean.rise);
	}
	const [wx, wz] = desert.wind;
	const warp = desert.warp.reduce((sum, o) => sum + o.a * n(o.m), 0);
	const u =
		(phasesOf("desert", tx, tz)[0] + x * wx + z * wz + warp) / desert.length;
	const field = smooth(desert.field.from, desert.field.to, n(desert.field.m));
	const height =
		desert.height * (0.6 + 0.5 * n(desert.heightBy.m)) * (0.15 + 0.85 * field);
	const base = desert.base.reduce((sum, o) => sum + o.a * n(o.m), 0);
	const sand = base + height * duneProfile(fract(u)) + desert.small.height;
	return smoothMax(sand, desertRock(x, z, tx, tz), desert.bank);
}

/** What the clearance must allow for: the fine shapes `heightAt` leaves out, and the swell. */
export const unseen: Record<FlightCountry, number> = {
	clouds: 45,
	ocean: 12,
	desert: 18,
	glacier: 45,
};
