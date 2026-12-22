import { floorAt } from "../ground";
import { vary } from "../parts";
import type { Rgb } from "../optics/kinds";
import { between, iron, rust, stone, wood } from "../sight-kit";
import { gravelAt } from "./gravel";
import { layStone, PEBBLE, SMALL } from "./lay-stone";
import {
	boxOf,
	rockSkin,
	shellGrey,
	type Boulder,
	type Planting,
} from "./tile-kit";

/** What lies on the floor of one tile that does not live: boulders, fields of stones, and remains. */

/** Of the boulders, those that are grown over thickly; the rest lie bare. */
const GROWN = 0.3;

export type Stones = {
	boulders: Boulder[];
	/** The middles of the fields of stones. */
	fields: (readonly [number, number])[];
};

/**
 * Strews the stones of the square of `size` metres whose lowest corner is (west, north), where the
 * ground is `open`: nothing else has it within so many metres.
 */
export function strew(
	plant: Planting,
	west: number,
	north: number,
	size: number,
	open: (x: number, z: number, margin: number) => boolean,
): Stones {
	const { site, next } = plant;
	const { floor } = site.dive;
	const stones: Stones = { boulders: [], fields: [] };
	const somewhere = (): [number, number] => [
		west + next() * size,
		north + next() * size,
	];
	/** One stone, some `r` to either side of its middle; the smallest are drawn on the floor itself. */
	const one = (x: number, z: number, r: number, tone: Rgb, shade: number) => {
		const w = r * between(next, 1.3, 2);
		if (w < SMALL || !open(x, z, w * 0.4)) return;
		const kind = w < PEBBLE ? "pebble" : "boulder";
		const laid = layStone(plant, kind, x, z, w, tone, shade);
		if (laid && kind === "boulder" && next() < GROWN)
			stones.boulders.push(laid);
	};
	const heap = (x: number, z: number, w: number, tone: Rgb, grown: number) => {
		if (!open(x, z, w * 0.4)) return;
		const laid = layStone(plant, "heap", x, z, w, tone);
		if (laid && next() < grown) stones.boulders.push(laid);
	};
	const shallow = floorAt(floor, west + size / 2, north + size / 2) > -200;
	// Boulders that have come down together, and a few that have rolled on.
	for (let i = Math.floor(next() * 3.6); i > 0; i--) {
		const [x, z] = somewhere();
		const large = between(next, 0.8, 2.2);
		const tone = vary(shallow ? [0.56, 0.54, 0.46] : [0.5, 0.48, 0.45], next);
		heap(x, z, large * 3, tone, GROWN * 2);
		for (let k = 2 + Math.floor(next() * 4); k > 0; k--) {
			const away = large * between(next, 1.6, 2.8);
			const a = next() * Math.PI * 2;
			one(
				x + Math.cos(a) * away,
				z + Math.sin(a) * away,
				large * (0.16 + 0.3 * next() ** 2),
				tone,
				0.05,
			);
		}
	}
	// Fields of stones, washed or rolled together: thick in their middle, a few far out.
	for (let f = 3 + Math.floor(next() * 3); f > 0; f--) {
		// Where the floor itself lies thickest with small ones.
		const [mx, mz] = Array.from({ length: 5 }, somewhere).reduce((a, b) =>
			gravelAt(...b, floor.to.seed) > gravelAt(...a, floor.to.seed) ? b : a,
		);
		stones.fields.push([mx, mz]);
		const wide = between(next, 2.5, 7);
		const tone = vary(
			shallow ? [0.56, 0.53, 0.45] : [0.36, 0.335, 0.31],
			next,
			0.12,
		);
		for (let k = 14 + Math.floor(next() * 26); k > 0; k--) {
			const a = next() * Math.PI * 2;
			const away = wide * next() ** 0.8 * (next() < 0.15 ? 2 : 1);
			// Many small ones to each larger one.
			const r = 0.14 + 0.85 * next() ** 3.4;
			one(mx + Math.cos(a) * away, mz + Math.sin(a) * away, r, tone, 0.08);
		}
	}
	// Knots of rock standing out of the floor, most of them grown over.
	for (let knot = 2 + Math.floor(next() * 2); knot > 0; knot--) {
		const [x, z] = somewhere();
		const tone = vary(shallow ? [0.52, 0.5, 0.43] : [0.42, 0.4, 0.37], next);
		heap(x, z, between(next, 1.9, 3.4), tone, 0.75);
	}
	if (next() < 0.5) remains(plant, ...somewhere());
	return stones;
}

/** Now and then something of people: a column, an anchor, a barrel or a plate of iron, long grown over. */
function remains(plant: Planting, x: number, z: number) {
	const { site, next, parts } = plant;
	const y = floorAt(site.dive.floor, x, z);
	if (site.footprint.covers(x, z, 5) || plant.ceiling(x, z, 3) < y + 3) return;
	const grown = rockSkin(-y);
	const yaw = next() * Math.PI * 2;
	/** A point `a` along and `b` across the thing's own length. */
	const by = (a: number, up: number, b: number): [number, number, number] => [
		x + a * Math.cos(yaw) + b * Math.sin(yaw),
		y + up,
		z - a * Math.sin(yaw) + b * Math.cos(yaw),
	];
	const lying = [yaw, 0, Math.PI / 2] as const;
	const crusted = (at: readonly [number, number, number]) =>
		plant.put("barnacles", at, boxOf("barnacles", between(next, 0.25, 0.45)), {
			turn: [next() * 6, 0, 0],
			colour: vary(shellGrey, next),
		});
	const what = Math.floor(next() * 4);
	if (what === 0) {
		// A fluted shaft fallen, its cap beside it.
		const long = between(next, 3, 5);
		parts.put("fluted", by(long / 2, 0.35, 0), [1, long, 1], {
			turn: lying,
			colour: vary(stone, next),
			...grown,
		});
		parts.put(
			"capital",
			by(long / 2 + 1, -0.1, between(next, -1, 1)),
			[1, 1, 1],
			{
				turn: [next() * 6, between(next, -0.5, 0.5), between(next, -0.5, 0.5)],
				colour: vary(stone, next),
				...grown,
			},
		);
		for (let k = 0; k < 3; k++)
			crusted(by((next() - 0.5) * long * 0.8, 0.75, (next() - 0.5) * 0.2));
	} else if (what === 1) {
		const colour = vary(iron, next);
		const options = { colour, rust: 1, ...grown };
		parts.put("box", by(1.2, 0, 0), [0.3, 2.6, 0.3], {
			...options,
			turn: [yaw, 0, 1.45],
		});
		parts.rod(by(-1.2, 0.2, -1), by(-1.2, 0.2, 1), 0.25, options);
		parts.put("box", by(0.7, -0.05, 0), [0.6, 0.18, 1.4], {
			...options,
			turn: [yaw + 0.3, 0.2, 0],
		});
		crusted(by(0, 0.3, 0));
	} else if (what === 2) {
		parts.put("cylinder", by(0.55, 0.32, 0), [0.8, 1.1, 0.8], {
			turn: lying,
			colour: vary(wood, next),
			rot: 0.8,
			...grown,
		});
		for (const a of [0.34, -0.06, -0.42])
			parts.put("ring", by(a, 0.32, 0), [0.86, 0.9, 0.86], {
				turn: lying,
				colour: vary(rust, next),
				rust: 1,
			});
		crusted(by(0.2, 0.7, 0));
		crusted(by(-0.7, 0, 0.5));
	} else {
		parts.put("box", by(0, 0.02, 0), [2.5, 0.14, 1.6], {
			turn: [yaw, between(next, -0.25, 0.25), between(next, -0.15, 0.15)],
			colour: vary(rust, next),
			rust: 1,
			...grown,
		});
		for (let k = 0; k < 4; k++)
			crusted(by((next() - 0.5) * 2, 0.08, (next() - 0.5) * 1.2));
	}
}
