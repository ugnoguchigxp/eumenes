import {
	cuts,
	eras,
	grounds,
	palettes,
	type Cut,
	type District,
	type Era,
	type Ground,
	type Style,
} from "./kinds";
import { between, pick } from "./writer";

/**
 * A town laid out before any building is made, the way a town grows: a district, then the streets
 * and the blocks between them, then the plots in each block, then a building on each plot
 * (./plans.ts). It lies along x, its first street in front of it, and goes back along -z.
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
	/** Plots of one row stand wall to wall, one after another along x. */
	row: number;
	/** The main road runs along this side of it: -1 at x0, 1 at x1, 0 at neither. */
	corner: -1 | 0 | 1;
	/** The whole block is one place's own. */
	ground?: Ground;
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
	const out: { x0: number; x1: number; first: boolean; last: boolean }[] = [];
	let x = from;
	for (const [i, end] of [...mains, to].entries()) {
		let first = i > 0;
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
			const last = stop === end && i < mains.length;
			out.push({ x0: x, x1: stop - street, first, last });
			first = false;
			x = stop;
		}
		// The main road itself.
		x = end + between([12, 16], random);
	}
	return out;
}

/** Whether whole blocks may be one place's: not in the first row, too near to be seen whole, nor far off. */
const open = (front: number) => front <= -35 && front > -170;
/**
 * Of a suburb's rows of blocks this share is deep enough for estates, and of the blocks in one so
 * many are: one block in eight of all.
 */
const DEEP = { rows: 0.3, estates: 0.42, depth: [46, 64] } as const;
/** What takes this block for itself, if anything. */
function groundOf(
	district: District,
	front: number,
	wide: number,
	deep: boolean,
	random: () => number,
): Ground | undefined {
	const roll = random();
	if (!open(front) || wide < 32) return;
	if (deep && wide > 44 && random() < DEEP.estates) return "estate";
	let sum = 0;
	for (const [ground, share] of grounds[district]) {
		sum += share;
		if (roll < sum) return ground;
	}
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
	let row = 0;
	let front = -between(stretch.front, random);
	for (let band = 0; front > -stretch.back; band++) {
		// Far back, blocks and plots are bigger: no one sees them one by one.
		const scale = front < -170 ? 1.5 : 1;
		const deep = district === "suburb" && open(front) && random() < DEEP.rows;
		const depth = between(deep ? DEEP.depth : cut.blockDepth, random) * scale;
		for (const { x0, x1, first, last } of blocks(
			from + 3,
			to,
			mains,
			cut,
			scale,
			random,
		)) {
			const style = styleOf(district, random);
			const ground = groundOf(district, front, x1 - x0, deep, random);
			if (ground) {
				lots.push({
					x0,
					x1,
					front,
					back: front - depth,
					district,
					style,
					band,
					rear: false,
					row: ++row,
					corner: first ? -1 : last ? 1 : 0,
					ground,
					seed: Math.floor(random() * 2 ** 31),
					u: urban((x0 + x1) / 2),
				});
				continue;
			}
			const strip = Math.min(depth, between(cut.lotDepth, random) * scale);
			const strips: [number, number, boolean][] = [
				[front, front - strip, false],
			];
			// Behind the first strip one more, or in a deep block as many as there is room for.
			const end = front - depth;
			for (let at = front - strip; at - end > cut.lotDepth[0] * 0.8;) {
				const far = at - end > cut.lotDepth[1] * scale * 2 ? at - strip : end;
				strips.push([at, far, true]);
				at = far;
			}
			for (const [near, far, rear] of strips) {
				let x = x0;
				row++;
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
						row,
						corner: first && x === x0 ? -1 : last && x + width >= x1 ? 1 : 0,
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
