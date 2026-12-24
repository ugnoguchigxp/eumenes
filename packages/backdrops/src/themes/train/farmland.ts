import { hash2, noise2 } from "../../parts/value-noise";

/**
 * How the fields lie and which woods grow where, told alike to who builds on them and to the shader
 * that paints them (./land-shaders.ts): a row of poles stands beside its road, the grass on its ridge
 * and a cedar in the cedars' part of a slope, whichever of the two is asked.
 *
 * The fields are laid out in rows and columns on a grid of their own, a little askew of the line. A
 * road runs along every fourth row and every fifth column; the other lines are low ridges between plots.
 */
/** How deep a plot is, and how wide, in metres. */
export const ROW = 26;
export const COLUMN = 42;
/** A road along every so many of the lines. */
export const ROADS = { rows: 4, columns: 5 } as const;
/** Half the width of a road, and of a ridge at its foot. */
export const ROAD = 1.5;
export const RIDGE = 0.55;
/** A ditch of water runs along the far side of a road between columns: from its middle, and half its width. */
export const DITCH = { off: 2.5, half: 0.6 } as const;
/** A plot's share of the chances: below the first rice, below the second vegetables, else lying fallow. */
export const KINDS = [0.64, 0.86] as const;
/** Lines are shifted by this, a multiple of both counts of roads, so that they are counted from 0 up. */
const SHIFT = 1_000_000;
const rowSeed = 301;
const columnSeed = 302;
const plotSeed = 303;

export type Ground = readonly [x: number, z: number];
/** What stands where on the fields of the land made from `seed`. */
export function fieldsOf(seed: number) {
	const own = seed >>> 0;
	const askew =
		(hash2(1, 1, own + 300) < 0.5 ? -1 : 1) *
		(0.05 + 0.07 * hash2(2, 1, own + 300));
	const [c, s] = [Math.cos(askew), Math.sin(askew)];
	const roadAlong = (row: number) => (row + SHIFT) % ROADS.rows === 0;
	const roadAcross = (column: number) => (column + SHIFT) % ROADS.columns === 0;
	/** Where the line before a row begins, and the line before a column, which stands alike in three rows. */
	const rowLine = (row: number) =>
		(row + 0.3 * (hash2(row, 0, own + rowSeed) - 0.5)) * ROW;
	const columnLine = (column: number, row: number) =>
		roadAcross(column)
			? column * COLUMN
			: (column +
					0.44 * (hash2(column, Math.floor(row / 3), own + columnSeed) - 0.5)) *
				COLUMN;
	const last = (at: number, size: number, line: (n: number) => number) => {
		const n = Math.floor(at / size);
		return at < line(n) ? n - 1 : at < line(n + 1) ? n : n + 1;
	};
	return {
		/** How far the grid is turned from the line, and the turn's cosine and sine. */
		askew,
		turn: [c, s] as const,
		/** From the land into the fields' grid, and back. */
		inward: ([x, z]: Ground): Ground => [x * c + z * s, z * c - x * s],
		outward: ([u, v]: Ground): Ground => [u * c - v * s, v * c + u * s],
		rowLine,
		columnLine,
		roadAlong,
		roadAcross,
		/** The plot at a place of the grid. */
		plotAt([u, v]: Ground): [column: number, row: number] {
			const row = last(v, ROW, rowLine);
			return [last(u, COLUMN, (n) => columnLine(n, row)), row];
		},
		/** A chance of the plot's own: what it grows (`KINDS`), and with another `salt` anything else. */
		chance: (column: number, row: number, salt = 0) =>
			hash2(column, row, own + plotSeed + salt),
	};
}
export type Fields = ReturnType<typeof fieldsOf>;

/** Which trees a slope is planted with: cedar in blocks, larch in blocks of its own on high ground, else mixed woods. */
export const BLOCKS = { cedar: 0.53, larch: 0.56, high: 70 } as const;
export const cedarAt = (seed: number, x: number, z: number) =>
	noise2(x / 260, z / 260, (seed >>> 0) + 56) > BLOCKS.cedar;
export const larchAt = (seed: number, x: number, z: number) =>
	noise2(x / 240, z / 240, (seed >>> 0) + 59) > BLOCKS.larch;

const f = (n: number) => n.toFixed(4);
/** The same for the shader, after `noiseGlsl` (../../parts/value-noise.ts): `uLandSeed` and `uAskew` (the turn). */
export const farmlandGlsl = /* glsl */ `
uniform uint uLandSeed;
uniform vec2 uAskew;
bool roadAlong(int row) { return (row + ${SHIFT}) % ${ROADS.rows} == 0; }
bool roadAcross(int column) { return (column + ${SHIFT}) % ${ROADS.columns} == 0; }
float rowLine(int row) {
	return (float(row) + 0.3 * (hash2(ivec2(row, 0), uLandSeed + ${rowSeed}u) - 0.5)) * ${f(ROW)};
}
float columnLine(int column, int row) {
	if (roadAcross(column)) return float(column) * ${f(COLUMN)};
	int three = int(floor(float(row) / 3.0));
	return (float(column) + 0.44 * (hash2(ivec2(column, three), uLandSeed + ${columnSeed}u) - 0.5)) * ${f(COLUMN)};
}
struct Plot {
	/** Its column and row. */
	ivec2 id;
	/** How far off the nearest line of each sort is, below 0 on its near side; whether it is a road. */
	vec2 off;
	bvec2 road;
	/** The place on the grid. */
	vec2 at;
};
Plot plotAt(vec2 p) {
	Plot plot;
	vec2 at = vec2(p.x * uAskew.x + p.y * uAskew.y, p.y * uAskew.x - p.x * uAskew.y);
	int row = int(floor(at.y / ${f(ROW)}));
	float low = rowLine(row);
	float high = rowLine(row + 1);
	if (at.y < low) { row -= 1; high = low; low = rowLine(row); }
	else if (at.y >= high) { row += 1; low = high; high = rowLine(row + 1); }
	bool nearLow = at.y - low < high - at.y;
	plot.off.y = nearLow ? at.y - low : at.y - high;
	plot.road.y = roadAlong(nearLow ? row : row + 1);
	int column = int(floor(at.x / ${f(COLUMN)}));
	float left = columnLine(column, row);
	float right = columnLine(column + 1, row);
	if (at.x < left) { column -= 1; right = left; left = columnLine(column, row); }
	else if (at.x >= right) { column += 1; left = right; right = columnLine(column + 1, row); }
	bool nearLeft = at.x - left < right - at.x;
	plot.off.x = nearLeft ? at.x - left : at.x - right;
	plot.road.x = roadAcross(nearLeft ? column : column + 1);
	plot.id = ivec2(column, row);
	plot.at = at;
	return plot;
}
float plotChance(ivec2 id, uint salt) { return hash2(id, uLandSeed + ${plotSeed}u + salt); }
/** How far a slope is planted with cedar at p, and with larch, 0 to 1. */
vec2 blocksAt(vec2 p, float h) {
	float cedar = smoothstep(${f(BLOCKS.cedar - 0.012)}, ${f(BLOCKS.cedar + 0.012)}, noise2(p / 260.0, uLandSeed + 56u));
	float larch = step(${f(BLOCKS.high)}, h) * smoothstep(${f(BLOCKS.larch - 0.012)}, ${f(BLOCKS.larch + 0.012)}, noise2(p / 240.0, uLandSeed + 59u));
	return vec2(cedar, larch * (1.0 - cedar));
}
`;

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};
/** The harvest at `season` (0 to 4 from March): how far the rice has turned, and the share of it that is cut. */
export function harvestAt(season: number): [ripe: number, cut: number] {
	const s = ((season % 4) + 4) % 4;
	return [
		smooth(1.95, 2.3, s) * (1 - smooth(2.95, 3.25, s)),
		smooth(2.1, 2.95, s),
	];
}
