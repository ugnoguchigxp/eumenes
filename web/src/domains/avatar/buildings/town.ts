import type { Plan } from "./build";
import {
	cuts,
	eras,
	palettes,
	spacing,
	type Cut,
	type District,
	type Era,
	type Style,
} from "./kinds";
import { between, pick } from "./writer";

/**
 * A town laid out before any building is made, the way a town grows: a district, then the streets
 * and the blocks between them, then the plots in each block, then a building on each plot. It lies
 * along x, its first street in front of it, and goes back along -z.
 */
export type Lot = {
	/** Along the first street, in metres. */
	x0: number;
	x1: number;
	/** Towards the first street (the larger z) and away. */
	front: number;
	back: number;
	district: District;
	style: Style;
	/** How many blocks back from the first street, 0 the first. */
	band: number;
	/** Facing the block's back street, not the first one. */
	rear: boolean;
	seed: number;
	/** How built-up the land is at the plot. */
	u: number;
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

/** Cuts [from, to) into blocks: streets at the main roads and between blocks of the district's size. */
function blocks(
	from: number,
	to: number,
	mains: number[],
	cut: Cut,
	scale: number,
	random: () => number,
) {
	const out: [number, number][] = [];
	let x = from;
	for (const end of [...mains, to]) {
		while (end - x > cut.block[0] * scale * 0.6) {
			const length = between(cut.block, random) * scale;
			const stop =
				end - x - length < cut.block[0] * scale * 0.6 ? end : x + length;
			const street =
				stop === end
					? 0
					: random() < cut.alley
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

/** What a stretch of town is laid out from. */
export type Stretch = {
	/** Metres along x. */
	from: number;
	to: number;
	/** Metres from z = 0 to the first plots, the least and the most, and to the furthest. */
	front: readonly [number, number];
	back: number;
	district: District;
	/** How built-up it is at a place along x, 0 to 1. */
	urban: (x: number) => number;
	random: () => number;
};
/** The plots of a stretch of town, all of one district. */
export function layBlocks(stretch: Stretch): Lot[] {
	const { from, to, district, urban, random } = stretch;
	const cut = cuts[district];
	// One main road or none, running back from the first street through every band.
	const mains =
		random() < 0.6 ? [from + (to - from) * (0.25 + random() * 0.5)] : [];
	const lots: Lot[] = [];
	let front = -between(stretch.front, random);
	for (let band = 0; front > -stretch.back; band++) {
		// Far back, blocks and plots are bigger: no one sees them one by one.
		const scale = front < -170 ? 1.5 : 1;
		const depth = between(cut.blockDepth, random) * scale;
		for (const [x0, x1] of blocks(from + 3, to, mains, cut, scale, random)) {
			const style = styleOf(district, random);
			const strip = Math.min(depth, between(cut.lotDepth, random) * scale);
			const strips: [number, number, boolean][] = [
				[front, front - strip, false],
			];
			if (depth - strip > cut.lotDepth[0] * 0.8)
				strips.push([front - strip, front - depth, true]);
			for (const [near, far, rear] of strips) {
				let x = x0;
				while (x < x1 - 1) {
					let width = between(cut.lot, random) * scale;
					if (x1 - (x + width) < cut.lot[0] * scale * 0.6) width = x1 - x;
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
						u: urban(middle),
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

/**
 * How tall a plot's building may be: by district, taller where the town is denser, and the
 * further back the taller, so the skyline rises behind the near streets.
 */
function floorsFor(lot: Lot, random: () => number) {
	const floors = floorsBy(lot, random);
	// Along the first street most buildings are low, so the eye sees over them; now and then a tall one
	// stands right there and fills the view.
	return lot.band === 0 && random() > 0.2
		? Math.max(3, Math.round(floors * 0.6))
		: floors;
}
function floorsBy(lot: Lot, random: () => number) {
	const dense = 0.6 + 0.6 * lot.u;
	const back = Math.min(1, -lot.front / 250);
	switch (lot.district) {
		case "office":
			if (random() < 0.62 - back * 0.25)
				return Math.round(between([4, 9], random) * (0.85 + 0.2 * lot.u));
			return Math.round(
				(between([7, 15], random) + back * between([0, 14], random)) * dense,
			);
		case "shopping":
			return Math.round(between([3, 7], random) * (0.85 + 0.2 * lot.u));
		case "dense":
			return Math.round(
				between([4, 9], random) + back * between([0, 6], random),
			);
		case "suburb":
			return Math.round(between([3, 6], random));
		default:
			return 3;
	}
}

/**
 * What is built on a plot, or nothing where it is too small. `near`: with its small things in
 * geometry; `front`: where the plot begins, if not where it was laid out to; x is counted from
 * `from`. The random numbers go on into the building itself (./build.ts).
 */
export function planOf(
	lot: Lot,
	options: {
		random: () => number;
		near: boolean;
		front?: number;
		from?: number;
	},
): Plan | null {
	const { random, near, front = lot.front, from = 0 } = options;
	const { gap, setback } = spacing[lot.district];
	const left = between(gap, random) / 2;
	const right = between(gap, random) / 2;
	const back = between(setback, random);
	const w = lot.x1 - lot.x0 - left - right;
	const depth = front - lot.back - back;
	if (w < 3 || depth < 4) return null;
	// A plot in front stands back from the street before it; one behind, from its back street.
	const d = Math.min(
		depth,
		lot.district === "dense" || lot.district === "suburb" ? 14 : depth,
	);
	const z = lot.rear ? lot.back + back + d / 2 : front - back - d / 2;
	return {
		x: lot.x0 + left + w / 2 - from,
		z,
		w,
		d,
		floors: floorsFor(lot, random),
		style: lot.style,
		district: lot.district,
		shop:
			!lot.rear &&
			(lot.district === "shopping" ||
				(lot.district !== "suburb" &&
					lot.district !== "country" &&
					lot.band === 0 &&
					random() < 0.4)),
		near,
		rear: lot.rear,
	};
}
