import { createRandom } from "../backdrop-gl";
import { between, pick } from "./parts";
import { mix, reliefAt, type LineEvent, type Route } from "./route";

/**
 * The town is laid out before any building is made, the way a town grows: a district, then the
 * streets and the blocks between them, then the plots in each block, then a building on each
 * plot. The layout is drawn for the whole line, in stretches of `CELL` metres, so a building may
 * stand across a chunk's edge and the town has no seam every chunk.
 */
export type District =
	| "office"
	| "shopping"
	| "dense"
	| "redevelop"
	| "suburb"
	| "works"
	| "country";
export type Era = "old" | "mid" | "new";
/** What the buildings of one block share: when they were built and what they are clad in. */
export type Style = { era: Era; walls: number[][]; storey: number };
export type Lot = {
	/** Along the line, in metres from the line's start. */
	x0: number;
	x1: number;
	/** Towards the window (the larger z) and away; both below zero. */
	front: number;
	back: number;
	district: District;
	style: Style;
	/** How many blocks back from the line, 0 the first. */
	band: number;
	/** Facing the block's back street, not the line. */
	rear: boolean;
	seed: number;
	/** How built-up the land is at the plot. */
	u: number;
};

export const CELL = 480;
/** The furthest block from the line. */
const FAR = -330;

type Plan = {
	block: [number, number];
	lot: [number, number];
	lotDepth: [number, number];
	blockDepth: [number, number];
	/** Share of the streets between blocks that are narrow alleys. */
	alley: number;
};
const plans: Record<District, Plan> = {
	office: {
		block: [50, 110],
		lot: [16, 36],
		lotDepth: [18, 28],
		blockDepth: [34, 56],
		alley: 0.15,
	},
	shopping: {
		block: [28, 60],
		lot: [5, 11],
		lotDepth: [11, 18],
		blockDepth: [24, 38],
		alley: 0.45,
	},
	dense: {
		block: [26, 52],
		lot: [6, 12],
		lotDepth: [9, 14],
		blockDepth: [20, 32],
		alley: 0.4,
	},
	redevelop: {
		block: [110, 180],
		lot: [110, 180],
		lotDepth: [60, 80],
		blockDepth: [60, 80],
		alley: 0,
	},
	suburb: {
		block: [40, 80],
		lot: [9, 15],
		lotDepth: [12, 17],
		blockDepth: [26, 38],
		alley: 0.2,
	},
	works: {
		block: [80, 150],
		lot: [28, 60],
		lotDepth: [30, 46],
		blockDepth: [40, 64],
		alley: 0.1,
	},
	country: {
		block: [60, 140],
		lot: [10, 16],
		lotDepth: [12, 18],
		blockDepth: [30, 56],
		alley: 0,
	},
};

/** Wall colours by era: tile and concrete, then grey panels, then pale stone and metal. */
const palettes: Record<Era, number[][]> = {
	old: [
		[0.66, 0.62, 0.54],
		[0.6, 0.56, 0.5],
		[0.58, 0.48, 0.43],
		[0.62, 0.62, 0.6],
		[0.7, 0.66, 0.58],
		[0.52, 0.5, 0.48],
	],
	mid: [
		[0.62, 0.63, 0.62],
		[0.54, 0.57, 0.6],
		[0.68, 0.66, 0.62],
		[0.44, 0.46, 0.5],
		[0.6, 0.54, 0.5],
	],
	new: [
		[0.76, 0.75, 0.72],
		[0.68, 0.7, 0.72],
		[0.5, 0.53, 0.56],
		[0.72, 0.68, 0.62],
		[0.4, 0.42, 0.45],
	],
};
const eras: Record<District, [number, number]> = {
	// Shares of old and of mid; the rest is new.
	office: [0.32, 0.43],
	shopping: [0.55, 0.35],
	dense: [0.5, 0.35],
	redevelop: [0, 0],
	suburb: [0.45, 0.45],
	works: [0.5, 0.5],
	country: [0.6, 0.4],
};

function styleOf(district: District, random: () => number): Style {
	const [old, mid] = eras[district];
	const roll = random();
	const era: Era = roll < old ? "old" : roll < old + mid ? "mid" : "new";
	const palette = palettes[era];
	const walls = [pick(palette, random), pick(palette, random)];
	const storey = { old: 3.1, mid: 3.5, new: 3.9 }[era] + random() * 0.3;
	return { era, walls, storey };
}

function districtOf(
	route: Route,
	from: number,
	random: () => number,
): District {
	const u = route.urbanity(from + CELL / 2);
	const station = route
		.between(from, from + CELL)
		.some((event) => event.kind === "station");
	const roll = random();
	if (u < 0.18) return "country";
	if (u < 0.38) return roll < 0.85 ? "suburb" : "works";
	if (u < 0.6) {
		if (station) return "shopping";
		return roll < 0.55
			? "dense"
			: roll < 0.75
				? "shopping"
				: roll < 0.88
					? "works"
					: "office";
	}
	if (station) return roll < 0.65 ? "shopping" : "office";
	const flatCore =
		reliefAt(route.seed, from + CELL / 2, route.landscape) < 0.22 &&
		route.urbanity(from) >= 0.55 &&
		route.urbanity(from + CELL) >= 0.55;
	if (roll < 0.28) return "office";
	if (roll < 0.6) return "dense";
	if (roll < 0.92) return "shopping";
	return flatCore ? "redevelop" : "dense";
}

/** Cuts [from, to) into blocks: streets at the main roads and between blocks of the plan's size. */
function blocks(
	from: number,
	to: number,
	mains: number[],
	plan: Plan,
	scale: number,
	random: () => number,
) {
	const out: [number, number][] = [];
	let x = from;
	for (const end of [...mains, to]) {
		while (end - x > plan.block[0] * scale * 0.6) {
			const length = between(plan.block, random) * scale;
			const stop =
				end - x - length < plan.block[0] * scale * 0.6 ? end : x + length;
			const street =
				stop === end
					? 0
					: random() < plan.alley
						? between([2.5, 4], random)
						: between([5, 8], random);
			out.push([x, stop - street]);
			x = stop;
		}
		// The main road itself.
		x = end + between([12, 16], random);
	}
	return out;
}

function layCell(route: Route, cell: number): Lot[] {
	const from = cell * CELL;
	const to = from + CELL;
	const random = createRandom(mix(route.seed + 101, cell));
	const district = districtOf(route, from, random);
	const plan = plans[district];
	// One main road or none, running back from the line through every band.
	const mains = random() < 0.6 ? [from + CELL * (0.25 + random() * 0.5)] : [];
	const lots: Lot[] = [];
	// Along the viaduct runs a street, wider now so the nearest walls breathe a little.
	let front = -(16 + random() * 9);
	for (let band = 0; front > FAR; band++) {
		// Far back, blocks and plots are bigger: no one sees them one by one.
		const scale = front < -170 ? 1.5 : 1;
		const depth = between(plan.blockDepth, random) * scale;
		for (const [x0, x1] of blocks(from + 3, to, mains, plan, scale, random)) {
			const style = styleOf(district, random);
			const strip = Math.min(depth, between(plan.lotDepth, random) * scale);
			const strips: [number, number, boolean][] = [
				[front, front - strip, false],
			];
			if (depth - strip > plan.lotDepth[0] * 0.8)
				strips.push([front - strip, front - depth, true]);
			for (const [near, far, rear] of strips) {
				let x = x0;
				while (x < x1 - 1) {
					let width = between(plan.lot, random) * scale;
					if (x1 - (x + width) < plan.lot[0] * scale * 0.6) width = x1 - x;
					const middle = x + width / 2;
					lots.push({
						x0: x,
						x1: x + width,
						front: near,
						back: far,
						district,
						style,
						band,
						rear,
						seed: Math.floor(random() * 2 ** 31),
						u: route.urbanity(middle),
					});
					x += width;
				}
			}
		}
		front -=
			depth +
			(random() < 0.2 ? between([12, 16], random) : between([5, 9], random));
	}
	return lots;
}

/** The plots whose middle lies in [from, to), laid out once per cell and kept for a while. */
export function createLayout(route: Route) {
	const cells = new Map<number, Lot[]>();
	function cellLots(cell: number) {
		let lots = cells.get(cell);
		if (!lots) {
			lots = layCell(route, cell);
			cells.set(cell, lots);
			if (cells.size > 12) cells.delete(cells.keys().next().value!);
		}
		return lots;
	}
	return {
		lots(from: number, to: number) {
			const out: Lot[] = [];
			for (let cell = Math.floor(from / CELL); cell * CELL < to; cell++)
				for (const lot of cellLots(cell)) {
					const middle = (lot.x0 + lot.x1) / 2;
					if (middle >= from && middle < to) out.push(lot);
				}
			return out;
		},
		district(x: number) {
			return cellLots(Math.floor(x / CELL))[0]?.district ?? "country";
		},
	};
}
export type Layout = ReturnType<typeof createLayout>;

/** Whether [a, b] reaches an event of this kind, with some room either side. */
export function within(
	events: LineEvent[],
	kind: LineEvent["kind"],
	a: number,
	room: number,
	b = a,
) {
	return events.some(
		(e) => e.kind === kind && b > e.start - room && a < e.end + room,
	);
}
