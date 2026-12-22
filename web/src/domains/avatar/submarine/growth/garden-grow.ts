import { floorAt } from "../ground";
import { mixSeed, random } from "../noise";
import { vary } from "../parts";
import type { Rgb } from "../optics/kinds";
import { between } from "../sight-kit";
import type { Garden, GrowthShape, Site, Tile } from "./kinds";
import { outcropHeight, type OutcropShape } from "./outcrop";
import { growthProportions } from "./forms";
import {
	bambooIvory,
	barrelColours,
	BESIDE,
	boxOf,
	corals,
	fans,
	glassWhite,
	headOf,
	lilies,
	pick,
	plateColours,
	Planting,
	rockSkin,
	shellGrey,
	sizeOf,
	sponges,
	sponging,
	tallBox,
	tipped,
	urchinColour,
	type Boulder,
	onBoulder,
} from "./tile-kit";
import { HEAPED, layStone, SMALL } from "./lay-stone";
import { headingNear } from "./way";

/**
 * What one garden is made of. All of it is worked out at once, the first time a tile it reaches is
 * asked for, and each tile takes what stands on it.
 */

/** Colonies to a square metre of an outcrop's face, seen from above. */
const COVER = 1.1;
/** Metres an outcrop is sunk into the sand, to hide its ragged rim. */
const SUNK = 0.3;
/** Kelp stalks to a square metre of its forest, and no stalk this near the way. */
const STALKS = 0.12;
const KELP_OFF = BESIDE + 0.3;
/** Cold-water coral's white and pale orange. */
const coldCorals: readonly Rgb[] = [
	[0.78, 0.76, 0.7],
	[0.76, 0.74, 0.69],
	[0.76, 0.58, 0.46],
];

type Outcrop = {
	shape: OutcropShape;
	x: number;
	y: number;
	z: number;
	/** Wide, high and deep. */
	size: readonly [number, number, number];
	yaw: number;
};

/** The planting of one garden: what every kind of garden does. */
class Plot {
	readonly plant: Planting;
	readonly next: () => number;
	readonly outcrops: Outcrop[] = [];
	private readonly taken: (readonly [number, number, number])[] = [];
	constructor(
		readonly site: Site,
		readonly garden: Garden,
	) {
		this.next = random(mixSeed(garden.seed, 1));
		this.plant = new Planting(site, this.next);
	}

	count(low: number, high: number) {
		return low + Math.floor(this.next() * (high - low + 1));
	}

	floor(x: number, z: number) {
		return floorAt(this.site.dive.floor, x, z);
	}

	/** The top of whatever lies at (x, z): the floor, or an outcrop standing on it. */
	ground(x: number, z: number) {
		let top = this.floor(x, z);
		for (const { shape, x: ox, y, z: oz, size, yaw } of this.outcrops) {
			const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
			const lx = ((x - ox) * c - (z - oz) * s) / size[0];
			const lz = ((x - ox) * s + (z - oz) * c) / size[2];
			if (Math.abs(lx) > 0.5 || Math.abs(lz) > 0.5) continue;
			const h = outcropHeight(shape, lx, lz);
			if (h > 0) top = Math.max(top, y + h * size[1]);
		}
		return top;
	}

	/** A place in the garden, thicker toward its middle. */
	place(share = 1): [number, number] {
		const a = this.next() * Math.PI * 2;
		const r = this.garden.radius * share * this.next() ** 0.7;
		return [
			this.garden.centre[0] + Math.cos(a) * r,
			this.garden.centre[1] + Math.sin(a) * r,
		];
	}

	free(x: number, z: number, margin = 0.2) {
		return !this.site.footprint.covers(x, z, margin);
	}

	/**
	 * Stands an outcrop `wide` across and `high` somewhere within `share` of the garden, clear of
	 * the way, of the sight and of too much of the other outcrops.
	 */
	outcrop(shape: OutcropShape, wide: number, high: number, share = 0.8) {
		const size = [wide, high, wide * growthProportions[shape][1]] as const;
		for (let attempt = 0; attempt < 24; attempt++) {
			const [x, z] = this.place(share);
			if (this.site.way.near(x, z).off - wide / 2 < BESIDE) continue;
			if (!this.free(x, z, wide * 0.4)) continue;
			if (
				this.outcrops.some(
					(o) => Math.hypot(o.x - x, o.z - z) < (o.size[0] + wide) * 0.42,
				)
			)
				continue;
			const y = this.floor(x, z) - SUNK;
			const yaw = this.next() * Math.PI * 2;
			const depth = this.garden.depth;
			this.plant.put(shape, [x, y, z], size, {
				turn: [yaw, 0, 0],
				colour: vary(
					depth <= 200 ? [0.52, 0.5, 0.43] : [0.42, 0.4, 0.37],
					this.next,
				),
				...rockSkin(depth),
			});
			const made = { shape, x, y, z, size, yaw };
			this.outcrops.push(made);
			return made;
		}
		return undefined;
	}

	/** A place on an outcrop's face where it stands between `low` and `high` of its height. */
	face(
		{ shape, x, z, size, yaw }: Outcrop,
		low: number,
		high: number,
	): [number, number] | undefined {
		for (let attempt = 0; attempt < 24; attempt++) {
			const lx = this.next() - 0.5;
			const lz = this.next() - 0.5;
			const h = outcropHeight(shape, lx, lz);
			if (h <= low || h > high) continue;
			const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
			const [sx, sz] = [lx * size[0], lz * size[2]];
			return [x + sx * c + sz * s, z - sx * s + sz * c];
		}
		return undefined;
	}

	/** Whether a colony `wide` across has room at (x, z); if so it is taken. */
	room(x: number, z: number, wide: number) {
		if (
			this.taken.some(
				([tx, tz, tw]) => Math.hypot(tx - x, tz - z) < (tw + wide) * 0.28,
			)
		)
			return false;
		this.taken.push([x, z, wide]);
		return true;
	}

	/** Which way the face falls away at (x, z), as far as a thing `lean` leans out with it. */
	up(x: number, z: number, lean: number) {
		const e = 0.3;
		const gx = (this.ground(x + e, z) - this.ground(x - e, z)) / (2 * e);
		const gz = (this.ground(x, z + e) - this.ground(x, z - e)) / (2 * e);
		const k = lean / Math.max(1, Math.hypot(gx, gz));
		return [-gx * k, 1, -gz * k] as const;
	}

	/** A colony or creature with its foot on whatever is at (x, z). */
	stand(
		shape: GrowthShape | "fan" | "tube" | "glass" | "lily" | "urchin",
		[x, z]: readonly [number, number],
		size: readonly [number, number, number],
		colour: Rgb,
		{
			lean = 0.3,
			yaw = this.next() * Math.PI * 2,
			sway = 0,
			swayTop = 0,
			tip = [0, 0] as readonly [number, number],
		} = {},
	) {
		if (!this.free(x, z, size[0] * 0.3)) return false;
		const [gx, , gz] = this.up(x, z, lean);
		return this.plant.put(shape, [x, this.ground(x, z) - 0.05, z], size, {
			turn: tipped(yaw, [gx + tip[0], 1, gz + tip[1]]),
			colour: vary(colour, this.next),
			sway,
			swayTop,
		});
	}

	/** A sea fan set square to the way, so that it is seen full on as the craft comes to it. */
	fan(at: readonly [number, number], scale: number) {
		const heading = headingNear(this.site.dive, at[0], at[1]);
		const yaw =
			heading === undefined
				? this.next() * Math.PI * 2
				: Math.atan2(Math.cos(heading), Math.sin(heading)) +
					(this.next() - 0.5) * 0.6;
		return this.stand("fan", at, [scale, scale, scale], pick(fans, this.next), {
			yaw,
			lean: 0.2,
			sway: 0.01,
			swayTop: 0.12,
		});
	}

	tufted(
		form: "turf" | "ribbon" | "whips" | "pen",
		[x, z]: readonly [number, number],
		size: number,
		yaw?: number,
	) {
		if (this.free(x, z))
			this.plant.tuft(form, [x, this.ground(x, z) - 0.03, z], size, yaw);
	}

	/** Glass sponges from one hold, or one alone. */
	glass([x, z]: readonly [number, number]) {
		for (const { shape, dx, dz, size, lean } of sponging(this.next))
			this.stand(
				shape,
				[x + dx, z + dz],
				size,
				shape === "glass" ? glassWhite : pick(sponges, this.next),
				{ tip: lean },
			);
	}

	/** Small stones about the garden. */
	rubble(many: number, colour: Rgb, share = 1.1) {
		for (let i = 0; i < many; i++) {
			const [x, z] = this.place(share);
			if (!this.free(x, z)) continue;
			const w = between(this.next, 0.15, 0.6);
			// The smallest are drawn on the floor itself.
			if (w >= SMALL) layStone(this.plant, "pebble", x, z, w, colour);
		}
	}
}

function coral(plot: Plot) {
	const { next } = plot;
	const many = plot.count(3, 6);
	for (let i = 0; i < many; i++)
		if (i % 3 === 1)
			plot.outcrop("stack", between(next, 1.5, 3), between(next, 1, 2.2));
		else
			plot.outcrop("mound", between(next, 3, 7), between(next, 0.6, 1.8), 0.9);
	for (const outcrop of plot.outcrops) {
		const main = [pick(corals, next), pick(corals, next)];
		const colour = () => pick(next() < 0.85 ? main : corals, next);
		const [wide, , deep] = outcrop.size;
		const colonies = Math.min(
			44,
			Math.max(8, COVER * Math.PI * (wide / 2) * (deep / 2)),
		);
		const k = colonies / 24;
		/** Some colonies of one kind on one height of the face. */
		const grow = (
			low: number,
			high: number,
			some: number,
			/** One of them, `across` wide or for a tall kind high. */
			draw: (across: number) => { shape: GrowthShape; colour: Rgb },
			size: () => number,
			sized: typeof boxOf = boxOf,
			lean = 0.3,
		) => {
			for (let n = Math.round(some * k + next() * 0.5); n > 0; n--)
				for (let attempt = 0; attempt < 3; attempt++) {
					const at = plot.face(outcrop, low, high);
					const across = size();
					const { shape, colour } = draw(across);
					const box = sized(shape, across);
					if (!at || !plot.room(at[0], at[1], box[0])) continue;
					plot.stand(shape, at, box, colour, { lean });
					break;
				}
		};
		const any =
			(...shapes: readonly GrowthShape[]) =>
			() => ({ shape: pick(shapes, next), colour: colour() });
		const head = (across: number) => headOf(next, across);
		// One old colony, far the largest.
		const crown = plot.face(outcrop, 0.45, 1);
		if (crown) {
			const across = Math.min(wide * 0.6, between(next, 1.4, 2.4));
			const old = next() < 0.5 ? head(across) : any("table")();
			const box = boxOf(old.shape, across);
			plot.room(crown[0], crown[1], box[0]);
			plot.stand(old.shape, crown, box, old.colour, { lean: 0.15 });
		}
		grow(0.55, 1, Math.min(3, 1 + next() * 2), any("table"), () =>
			Math.min(wide * 0.55, sizeOf(next, 1.2, 3)),
		);
		grow(0.4, 1, 7, any("thicketA", "thicketB", "thicketC", "sprigs"), () =>
			sizeOf(next, 0.4, 1.4),
		);
		grow(0.18, 0.7, 4, head, () => sizeOf(next, 0.3, 1.6));
		grow(
			0.18,
			0.75,
			3.5,
			() => ({ shape: "plates", colour: pick(plateColours, next) }),
			() => sizeOf(next, 0.5, 1.5),
		);
		grow(0.25, 0.8, 1.5, any("pillar"), () => sizeOf(next, 0.4, 1.1), tallBox);
		grow(0.02, 0.35, 2, any("polyp"), () => sizeOf(next, 0.2, 0.5), boxOf, 0.5);
		grow(
			0.02,
			0.35,
			1.5,
			() => ({ shape: "barrel", colour: pick(barrelColours, next) }),
			() => sizeOf(next, 0.5, 1.4),
			tallBox,
		);
		for (let n = Math.round(2 * k); n > 0; n--) {
			const at = plot.face(outcrop, 0.02, 0.4);
			if (!at) continue;
			const h = sizeOf(next, 0.5, 1.3);
			plot.stand("tube", at, [h * 0.45, h, h * 0.45], pick(sponges, next));
		}
		for (let n = Math.round(2 * k); n > 0; n--) {
			const at = plot.face(outcrop, 0.02, 0.45);
			if (at) plot.fan(at, sizeOf(next, 0.8, 2));
		}
		for (let n = plot.count(8, 14); n > 0; n--) {
			const at = plot.face(outcrop, 0, 0.7);
			if (at) plot.tufted("turf", at, between(next, 0.1, 0.25));
		}
	}
	for (let n = plot.count(5, 10); n > 0; n--) {
		const wide = between(next, 0.15, 0.4);
		const { shape, colour } =
			next() < 0.4
				? headOf(next, wide)
				: { shape: "sprigs" as const, colour: pick(corals, next) };
		plot.stand(shape, plot.place(1), boxOf(shape, wide), colour);
	}
	plot.rubble(plot.count(15, 30), [0.58, 0.55, 0.47]);
}

function kelp(plot: Plot) {
	const { next, garden, site } = plot;
	const wanted = Math.min(
		215,
		Math.max(75, Math.PI * garden.radius ** 2 * STALKS),
	);
	const clumps: (readonly [number, number])[] = [];
	let stalks = 0;
	// Three to five stalks from one hold, the holds apart from one another.
	for (let tries = 0; stalks < wanted && tries < 400; tries++) {
		const [x, z] = plot.place(1);
		if (clumps.some(([cx, cz]) => Math.hypot(cx - x, cz - z) < 1.8)) continue;
		clumps.push([x, z]);
		const tall = between(next, 0, 1);
		for (let n = plot.count(3, 5); n > 0; n--) {
			const px = x + (next() - 0.5) * 0.7;
			const pz = z + (next() - 0.5) * 0.7;
			if (site.way.near(px, pz).off < KELP_OFF || !plot.free(px, pz, 0.4))
				continue;
			const y = plot.floor(px, pz);
			if (-y < 7 || -y > 36) continue;
			// Up to the surface and along it where that is near enough; else most of the way.
			const share =
				-y <= 25 ? 1 + 0.2 * next() : 0.6 + 0.15 * tall + 0.05 * next();
			plot.plant.tuft("kelp", [px, y - 0.05, pz], -y * share);
			stalks++;
		}
	}
	const rocks: Boulder[] = [];
	for (let n = plot.count(5, 9); n > 0; n--) {
		const [x, z] = plot.place(1);
		const w = between(next, 0.9, 2.4);
		if (site.way.near(x, z).off - w / 2 < BESIDE || !plot.free(x, z, w / 2))
			continue;
		const rock = layStone(
			plot.plant,
			w > HEAPED ? "heap" : "boulder",
			x,
			z,
			w,
			[0.5, 0.48, 0.4],
		);
		if (rock) rocks.push(rock);
	}
	for (const rock of rocks) {
		const on = onBoulder(rock, (next() - 0.5) * 0.3, (next() - 0.5) * 0.3);
		const box = boxOf("barnacles", between(next, 0.3, 0.5));
		plot.plant.put("barnacles", [on[0], on[1] - 0.04, on[2]], box, {
			turn: [next() * 6, 0, 0],
			colour: vary(shellGrey, next),
		});
		if (next() < 0.8) {
			const d = between(next, 0.35, 0.6);
			const x = rock.at[0] + (next() - 0.5) * 2 + rock.size[0] * 0.6;
			const z = rock.at[2] + (next() - 0.5) * 2;
			plot.stand("urchin", [x, z], [d, d, d], urchinColour);
		}
	}
	for (let n = plot.count(40, 80); n > 0; n--)
		plot.tufted("ribbon", plot.place(1), sizeOf(next, 0.8, 2));
	for (let n = plot.count(4, 8); n > 0; n--) {
		const d = between(next, 0.35, 0.65);
		plot.stand("urchin", plot.place(0.9), [d, d, d], urchinColour);
	}
	plot.rubble(plot.count(25, 40), [0.5, 0.48, 0.4], 1);
}

/** A place on one of the outcrops, or on the floor about them. */
function about(plot: Plot, high: number): [number, number] {
	const { next, outcrops } = plot;
	const on = next() < 0.6 && outcrops.length ? pick(outcrops, next) : undefined;
	return (on && plot.face(on, 0.02, high)) ?? plot.place(1);
}

function grove(plot: Plot) {
	const { next, garden } = plot;
	const many = plot.count(2, 4);
	for (let i = 0; i < many; i++)
		if (i % 2)
			plot.outcrop("stack", between(next, 1.5, 3), between(next, 0.9, 1.8));
		else plot.outcrop("mound", between(next, 3, 6), between(next, 0.5, 1.4));
	const plates = garden.depth <= 100 ? plot.count(6, 12) : 0;
	const main = pick(plateColours, next);
	for (let n = plates; n > 0; n--)
		plot.stand(
			"plates",
			about(plot, 1),
			boxOf("plates", sizeOf(next, 0.6, 1.7)),
			next() < 0.7 ? main : pick(plateColours, next),
		);
	for (let n = plot.count(8, 14) + (plates ? 0 : 5); n > 0; n--)
		plot.fan(about(plot, 0.9), sizeOf(next, 1.2, 2.8));
	for (let n = 30; n > 0; n--)
		plot.tufted("whips", about(plot, 1), sizeOf(next, 0.6, 1.8));
	for (let n = plot.count(3, 6); n > 0; n--)
		plot.stand(
			"barrel",
			about(plot, 0.5),
			tallBox("barrel", sizeOf(next, 0.5, 1.6)),
			pick(barrelColours, next),
		);
	for (let n = plot.count(2, 5); n > 0; n--) {
		const h = sizeOf(next, 0.6, 1.5);
		plot.stand(
			"tube",
			about(plot, 0.6),
			[h * 0.45, h, h * 0.45],
			pick(sponges, next),
		);
	}
	for (let n = plot.count(2, 4); n > 0; n--) {
		const h = sizeOf(next, 0.8, 1.6);
		plot.stand("lily", about(plot, 1), [h, h, h], pick(lilies, next), {
			sway: 0.01,
			swayTop: 0.15,
		});
	}
	plot.rubble(plot.count(20, 30), [0.5, 0.48, 0.42]);
}

function cold(plot: Plot) {
	const { next } = plot;
	for (let n = plot.count(1, 2); n > 0; n--)
		plot.outcrop("mound", between(next, 4, 7), between(next, 0.5, 1.1), 0.5);
	for (let n = plot.count(20, 35); n > 0; n--) {
		const shape = pick(["thicketA", "thicketB", "thicketC"] as const, next);
		const box = boxOf(shape, sizeOf(next, 0.4, 1.2));
		for (let attempt = 0; attempt < 3; attempt++) {
			const at = about(plot, 1);
			if (!plot.room(at[0], at[1], box[0])) continue;
			plot.stand(shape, at, box, pick(coldCorals, next));
			break;
		}
	}
	for (let n = plot.count(3, 5); n > 0; n--) plot.glass(about(plot, 0.4));
	for (let n = plot.count(3, 6); n > 0; n--) {
		const h = sizeOf(next, 0.8, 1.7);
		plot.stand("lily", about(plot, 1), [h, h, h], pick(lilies, next), {
			sway: 0.01,
			swayTop: 0.15,
		});
	}
	plot.rubble(plot.count(40, 60), [0.62, 0.59, 0.52]);
}

function sponge(plot: Plot) {
	const { next, garden } = plot;
	for (let n = plot.count(1, 3); n > 0; n--)
		plot.outcrop("stack", between(next, 2, 3.5), between(next, 1, 2.2), 0.6);
	for (let n = plot.count(8, 14); n > 0; n--)
		plot.stand(
			"bamboo",
			about(plot, 1),
			tallBox("bamboo", sizeOf(next, 0.6, 2)),
			bambooIvory,
			{ lean: 0.15, sway: 0.005, swayTop: 0.08 },
		);
	for (let n = plot.count(4, 6); n > 0; n--) plot.glass(about(plot, 0.8));
	for (let n = plot.count(4, 8); n > 0; n--)
		plot.stand(
			"polyp",
			about(plot, 0.6),
			boxOf("polyp", sizeOf(next, 0.2, 0.5)),
			pick(sponges, next),
			{ lean: 0.6, swayTop: 0.1 },
		);
	// Sea pens in the mud to one side, all facing the one way.
	const a = next() * Math.PI * 2;
	const facing = next() * Math.PI;
	for (let n = plot.count(10, 20); n > 0; n--) {
		const [x, z] = plot.place(0.6);
		plot.tufted(
			"pen",
			[
				x + Math.cos(a) * garden.radius * 0.6,
				z + Math.sin(a) * garden.radius * 0.6,
			],
			sizeOf(next, 0.3, 0.9),
			facing + (next() - 0.5) * 0.3,
		);
	}
	plot.rubble(plot.count(12, 20), [0.4, 0.38, 0.35]);
}

const kinds = { coral, kelp, grove, cold, sponge };

const grown = new WeakMap<Site, Map<string, Tile>>();

export function growGarden(site: Site, garden: Garden): Tile {
	let made = grown.get(site);
	if (!made) {
		made = new Map();
		grown.set(site, made);
	}
	let tile = made.get(garden.key);
	if (!tile) {
		const plot = new Plot(site, garden);
		kinds[garden.kind](plot);
		tile = { parts: plot.plant.parts.list, tufts: plot.plant.tufts };
		made.set(garden.key, tile);
	}
	return tile;
}
