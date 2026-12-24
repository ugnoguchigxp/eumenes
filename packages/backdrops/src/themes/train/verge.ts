import { createRandom } from "../../parts/backdrop-gl";
import { noise2 } from "../../parts/value-noise";
import {
	DITCH,
	fieldsOf,
	ROAD,
	ROADS,
	ROW,
	COLUMN,
	type Ground,
} from "./farmland";
import { WATER, type Land } from "./land";
import { EYE } from "./parts";
import { mix } from "./route";

/**
 * What grows by the line, near enough to be told from the ground's own colour: grass in unbroken bands along the
 * fields' ridges and roads, never in a plot, and ferns, dwarf bamboo and shrubs on the floor of the woods.
 * Everything is one leaf-covered card or several (./verge-cards.ts); further off the ground alone shows it.
 */
/** Metres back from the line between which it grows. */
export const VERGE = [35, 70] as const;
/** On the slope of a tunnel's hill it comes into view from here on, over the rock (./cuttings.ts). */
const SLOPE = 18;
/** How far below the eye the window's lower edge falls for each metre back. */
const FALL = 0.298;
/** One card: x, y, z and which way it stands; how wide and high; its picture, how far it leans, its shade. */
export const CARD = 9;

/** The pictures, in the order ./verge-cards.ts lays them. */
export const Leaf = {
	meadow: 0,
	roadside: 1,
	silver: 2,
	weeds: 3,
	fern: 4,
	sasa: 5,
	shrub: 6,
} as const;

/** Metres from one clump on a ridge to the next, and over how many of them the land is asked once. */
const CLOSE = 0.42;
const PIECE = 3.2;
/** Between two plants on the floor of a wood. */
const APART = 1.35;

type Card = [
	x: number,
	y: number,
	z: number,
	turn: number,
	wide: number,
	high: number,
	leaf: number,
	lean: number,
	shade: number,
];

/** The cards of [from, to), x counted from `from`. */
export function verge(land: Land, from: number, to: number): Float32Array {
	const out: number[] = [];
	const put = (...card: Card) => out.push(...card);
	const random = createRandom(mix(land.seed + 131, Math.round(from)));
	ridges(land, from, to, random, put);
	floors(land, from, to, random, put);
	return Float32Array.from(out);
}

function ridges(
	land: Land,
	from: number,
	to: number,
	random: () => number,
	put: (...card: Card) => void,
) {
	const fields = fieldsOf(land.seed);
	const [near, far] = VERGE;
	const corners = [from, to].flatMap((x) =>
		[-near, -far].map((z) => fields.inward([x, z])),
	);
	const span = (i: 0 | 1) => {
		const all = corners.map((corner) => corner[i]);
		return [Math.min(...all), Math.max(...all)] as const;
	};
	const [us, vs] = [span(0), span(1)];
	const inside = ([x, z]: Ground) =>
		x >= from && x < to && z <= -near && z > -far;
	const open = ([x, z]: Ground) => {
		const column = land.column(x);
		const h = land.height(x, z, column);
		if (Math.abs(h) > 1) return null;
		const { farm, village, town } = land.cover(x, z, h, column);
		return farm > 0.4 && village < 0.3 && town < 0.3 ? h : null;
	};
	const clump = (at: Ground, y: number, road: boolean) => {
		const [x, z] = fields.outward(at);
		if (!inside([x, z])) return;
		const pick = random();
		const leaf = road
			? pick < 0.3
				? Leaf.weeds
				: pick < 0.97
					? Leaf.roadside
					: Leaf.silver
			: pick < 0.16
				? Leaf.weeds
				: pick < 0.95
					? Leaf.meadow
					: Leaf.silver;
		const size = 0.8 + 0.45 * random();
		const turn = random() * Math.PI;
		const shade = 0.86 + 0.28 * random();
		for (const across of [0, Math.PI / 2])
			put(
				x - from,
				y - 0.04,
				z,
				turn + across,
				1.15 * size,
				size,
				leaf,
				0,
				shade,
			);
	};
	/** Along a line of the grid from `a` to `b`: two rows of clumps, either side of a road or on a ridge. */
	const along = (
		a: number,
		b: number,
		place: (s: number, off: number) => Ground,
		road: boolean,
		free: (s: number) => boolean,
	) => {
		const off = road ? ROAD + 0.3 : 0.26;
		for (let s = Math.floor(a / PIECE) * PIECE; s < b; s += PIECE) {
			const middle = fields.outward(place(s + PIECE / 2, 0));
			if (middle[1] > -near + PIECE || middle[1] < -far - PIECE) continue;
			const y = open(middle);
			if (y === null) continue;
			for (let t = s; t < s + PIECE; t += CLOSE)
				for (const side of [-1, 1]) {
					const at = t + (random() - 0.5) * 0.3;
					if (at >= a && at < b && free(at))
						clump(place(at, side * (off + (random() - 0.5) * 0.24)), y, road);
				}
		}
	};
	const firstRow = Math.floor(vs[0] / ROW) - 1;
	const lastRow = Math.ceil(vs[1] / ROW) + 1;
	const firstColumn = Math.floor(us[0] / COLUMN) - 1;
	const lastColumn = Math.ceil(us[1] / COLUMN) + 1;
	/** Clear of the roads that cross there, and of the ditch beside one. */
	const crossing = COLUMN * ROADS.columns;
	const clearAcross = (u: number) => {
		const off = u - Math.round(u / crossing) * crossing;
		return (
			Math.abs(off) > ROAD + 0.2 && Math.abs(off - DITCH.off) > DITCH.half + 0.3
		);
	};
	for (let row = firstRow; row <= lastRow; row++) {
		const v = fields.rowLine(row);
		along(
			us[0],
			us[1],
			(u, off) => [u, v + off],
			fields.roadAlong(row),
			clearAcross,
		);
		const [low, high] = [v, fields.rowLine(row + 1)];
		for (let column = firstColumn; column <= lastColumn; column++) {
			const u = fields.columnLine(column, row);
			const [a, b] = [
				low + (fields.roadAlong(row) ? ROAD + 0.2 : 0),
				high - (fields.roadAlong(row + 1) ? ROAD + 0.2 : 0),
			];
			along(
				a,
				b,
				(at, off) => [u + off, at],
				fields.roadAcross(column),
				() => true,
			);
		}
	}
}

/** Fern, dwarf bamboo and shrubs under the trees, in patches: so many leaves each, how long, how wide, how far out they lean. */
const plants = {
	fern: {
		leaf: Leaf.fern,
		many: 6,
		long: [0.75, 1.15],
		wide: 0.42,
		lean: [0.55, 1.05],
	},
	sasa: {
		leaf: Leaf.sasa,
		many: 5,
		long: [0.7, 1.15],
		wide: 0.62,
		lean: [0.1, 0.55],
	},
	shrub: {
		leaf: Leaf.shrub,
		many: 5,
		long: [0.9, 1.5],
		wide: 0.6,
		lean: [0.1, 0.65],
	},
} as const;

function floors(
	land: Land,
	from: number,
	to: number,
	random: () => number,
	put: (...card: Card) => void,
) {
	const seed = land.seed >>> 0;
	for (let x = from + APART / 2; x < to; x += APART) {
		const column = land.column(x);
		if (column.look.forest < 0.2) continue;
		for (let d = SLOPE; d < VERGE[1]; d += APART) {
			const [px, pz] = [x + (random() - 0.5) * APART, -d - random() * APART];
			// They stand in patches, each mostly of one kind.
			if (noise2(px / 6.5, pz / 6.5, seed + 71) < 0.46) continue;
			if (px < from || px >= to || -pz >= VERGE[1]) continue;
			const y = land.height(px, pz, column);
			if (y < WATER + 0.5 || y < EYE - FALL * -pz - 0.8) continue;
			const { forest, town, village } = land.cover(px, pz, y, column);
			if (forest < 0.4 || town > 0.2 || village > 0.2) continue;
			const pick = 0.62 * noise2(px / 9, pz / 9, seed + 72) + 0.38 * random();
			const { leaf, many, long, wide, lean } =
				plants[pick < 0.42 ? "fern" : pick < 0.6 ? "sasa" : "shrub"];
			const turn = random() * Math.PI * 2;
			const shade = 0.8 + 0.4 * random();
			for (let i = 0; i < many; i++) {
				const size = long[0] + (long[1] - long[0]) * random();
				put(
					px - from,
					y - 0.06,
					pz,
					turn + ((i + 0.5 * random()) / many) * Math.PI * 2,
					size * wide,
					size,
					leaf,
					lean[0] + (lean[1] - lean[0]) * random(),
					shade,
				);
			}
		}
	}
}
