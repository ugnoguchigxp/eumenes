import type { Works } from "../works/shape";
import { equipment } from "./plant-units";
import { between, type Writer } from "./writer";

/**
 * A stretch of factories, laid out before anything is made: rows along x, one behind the other along
 * -z. What stands in front is lower than the eye of who looks over it, and the high plant stands at
 * the back, so that all of it is seen.
 */
/** What a stretch works at. In turn along a line, each has its own plant. */
export const trades = ["steel", "chemical", "storage", "workshops"] as const;
export type Trade = (typeof trades)[number];
export type UnitKind = keyof typeof equipment;

/** One piece of plant and the ground it stands on: `x` and `z` its middle. */
export type Unit = {
	kind: UnitKind;
	trade: Trade;
	x: number;
	z: number;
	w: number;
	d: number;
	seed: number;
	/** Of a length of the bridge of pipes: at which ends, left or right, no other joins it. */
	ends?: { left: boolean; right: boolean };
};
/** Where a unit is made: into the town's lists, into what is turned on a lathe, and its steam's mouths. */
export type Yard = {
	out: Writer;
	works: Works;
	/** Four numbers each: x, y, z and the mouth's radius. */
	vents: number[];
};

type Choice = readonly [
	kind: UnitKind,
	weight: number,
	wide: readonly [number, number],
];
type Row = {
	/** Metres back from the line: from where to where, and the least and the most of its depth. */
	from: readonly [number, number];
	depth: readonly [number, number];
	gap: readonly [number, number];
	choices: Record<Trade, readonly Choice[]>;
};

/** The first row: sheds lower than the eye, an office to every four plots and every fifth empty. */
const first: readonly Choice[] = [
	["shed", 0.35, [16, 30]],
	["sawtooth", 0.2, [18, 34]],
	["office", 0.25, [14, 22]],
	["vacant", 0.2, [12, 24]],
];
const second: readonly Choice[] = [
	["dock", 0.34, [24, 42]],
	["stock", 0.28, [18, 30]],
	["substation", 0.16, [16, 24]],
	["shed", 0.22, [18, 32]],
];
const rows: readonly Row[] = [
	{
		from: [16, 19],
		depth: [13, 16],
		gap: [2, 7],
		choices: {
			steel: first,
			chemical: first,
			storage: first,
			workshops: [
				["shed", 0.27, [12, 20]],
				["sawtooth", 0.28, [14, 26]],
				["office", 0.25, [12, 18]],
				["vacant", 0.2, [10, 18]],
			],
		},
	},
	{
		from: [38, 41],
		depth: [15, 18],
		gap: [3, 9],
		choices: {
			steel: second,
			chemical: second,
			storage: second,
			workshops: second,
		},
	},
	{
		from: [72, 78],
		depth: [32, 40],
		gap: [5, 14],
		choices: {
			steel: [
				["mill", 0.34, [54, 84]],
				["heaps", 0.2, [34, 50]],
				["tanks", 0.18, [30, 44]],
				["conveyor", 0.28, [44, 60]],
			],
			chemical: [
				["spheres", 0.36, [36, 56]],
				["tanks", 0.42, [34, 60]],
				["frame", 0.22, [22, 32]],
			],
			storage: [
				["silos", 0.4, [30, 44]],
				["conveyor", 0.2, [44, 58]],
				["warehouse", 0.4, [46, 74]],
			],
			workshops: [
				["warehouse", 0.34, [36, 56]],
				["silos", 0.2, [20, 32]],
				["tanks", 0.2, [24, 36]],
				["sawtooth", 0.26, [40, 64]],
			],
		},
	},
	{
		from: [128, 138],
		depth: [44, 52],
		gap: [6, 18],
		choices: {
			steel: [
				["mill", 0.42, [70, 100]],
				["gasholder", 0.24, [38, 46]],
				["conveyor", 0.34, [50, 70]],
			],
			chemical: [
				["tanks", 0.34, [44, 72]],
				["frame", 0.34, [28, 44]],
				["spheres", 0.32, [40, 60]],
			],
			storage: [
				["crane", 0.44, [54, 70]],
				["silos", 0.3, [34, 52]],
				["warehouse", 0.26, [60, 90]],
			],
			workshops: [
				["silos", 0.28, [28, 40]],
				["conveyor", 0.24, [46, 60]],
				["gasholder", 0.14, [32, 40]],
				["warehouse", 0.34, [50, 76]],
			],
		},
	},
	{
		from: [206, 216],
		depth: [50, 64],
		gap: [8, 26],
		choices: {
			steel: [
				["furnace", 0.42, [64, 80]],
				["chimneys", 0.36, [28, 46]],
				["mill", 0.08, [70, 100]],
				["cooling", 0.14, [48, 58]],
			],
			chemical: [
				["columns", 0.44, [36, 60]],
				["frame", 0.22, [36, 56]],
				["chimneys", 0.18, [26, 40]],
				["cooling", 0.16, [48, 60]],
			],
			storage: [
				["silos", 0.34, [40, 60]],
				["crane", 0.3, [60, 74]],
				["chimneys", 0.18, [22, 32]],
				["warehouse", 0.18, [70, 100]],
			],
			workshops: [
				["chimneys", 0.34, [22, 34]],
				["columns", 0.2, [28, 40]],
				["silos", 0.24, [32, 46]],
				["warehouse", 0.22, [60, 90]],
			],
		},
	},
];
/** Metres back to the bridge of pipes that joins the plant of these two trades, and how long each length of it is. */
const PIPES = 64;
export const LENGTH = 24;
const piped: readonly Trade[] = ["steel", "chemical"];

/** The kind next along a row, of those there is room for: not the one before it again, where there is any other. */
function choose(
	choices: readonly Choice[],
	before: UnitKind | null,
	room: number,
	random: () => number,
): Choice | undefined {
	const fits = choices.filter(([, , wide]) => wide[0] <= room);
	const others = fits.filter(([kind]) => kind !== before);
	const open = others.length ? others : fits;
	let roll = random() * open.reduce((sum, [, weight]) => sum + weight, 0);
	for (const choice of open) {
		roll -= choice[1];
		if (roll <= 0) return choice;
	}
	return open.at(-1);
}

/** The plant of [from, to) along x. */
export function layPlant(stretch: {
	from: number;
	to: number;
	trade: Trade;
	random: () => number;
}): Unit[] {
	const { from, to, trade, random } = stretch;
	const units: Unit[] = [];
	const put = (
		kind: UnitKind,
		x: number,
		z: number,
		w: number,
		d: number,
	): void => {
		units.push({
			kind,
			trade,
			x,
			z,
			w,
			d,
			seed: Math.floor(random() * 2 ** 31),
		});
	};
	for (const row of rows) {
		const front = between(row.from, random);
		const depth = between(row.depth, random);
		let before: UnitKind | null = null;
		let x = from + 2 + random() * 6;
		while (x < to - 10) {
			const room = to - 2 - x;
			const choice = choose(row.choices[trade], before, room, random);
			if (!choice) break;
			const [kind, , wide] = choice;
			const w = Math.min(between(wide, random), room);
			put(kind, x + w / 2, -front - depth / 2, w, depth);
			before = kind;
			x += w + between(row.gap, random);
		}
	}
	if (piped.includes(trade))
		for (let x = from; x + LENGTH <= to; x += LENGTH)
			put("pipes", x + LENGTH / 2, -PIPES, LENGTH, 7);
	return units;
}

/** Makes one unit where it was laid out. */
export function raise(yard: Yard, unit: Unit, random: () => number) {
	equipment[unit.kind](yard, unit, random);
}
