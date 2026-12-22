import { floorAt } from "../ground";
import { mixSeed, noise2, random } from "../noise";
import { vary } from "../parts";
import type { Rgb } from "../optics/kinds";
import { between, type HeadShape } from "../sight-kit";
import { onLava } from "./garden";
import { meadowAt } from "./habitat";
import type { Tuft } from "./kinds";
import {
	bambooIvory,
	barrelColours,
	boxOf,
	fans,
	glassWhite,
	headOf,
	lilies,
	musselBlue,
	onBoulder,
	pick,
	Planting,
	shellGrey,
	sizeOf,
	slugPink,
	sponges,
	sponging,
	starfish,
	tallBox,
	tipped,
	urchinColour,
	type Boulder,
} from "./tile-kit";
import type { readTile } from "./tile-ground";
import type { Stones } from "./tile-stones";
import { headingNear } from "./way";

/** What lives singly or in small knots on the open floor of one tile, by its depth and ground. */

/** Sea grass to a square metre at the heart of its meadow, and turf to one of stony ground. */
const GRASS = 7.2;
const MOST_GRASS = 2700;
/** Metres from one clump of grass to the next; where the meadow's measure is full, and where too thin to plant. */
const CLUMP = 1.1;
const HEART = 0.7;
const SPARSE = 0.08;
/** Metres off the way beyond which the grass is hardly seen close to. */
const SEEN = 20;
const TURF = 1.2;
const MOST_TURF = 250;
/** The slope from which sand gives way to stones, and the most a face counts over its square. */
const STONY = 0.45;
const STEEPEST = 4;
/** Of the deep's numbers, the share that lives on new lava. */
const ON_LAVA = 0.15;

type Band = "shallow" | "middle" | "deep";
/** A place on the map; on a boulder, also the height of its face there and where on it that is. */
type Spot = readonly [
	x: number,
	z: number,
	on?: number,
	hold?: readonly [rock: Boulder, lx: number, lz: number],
];
/** The place at (lx, lz) of a boulder's own square, on its face. */
const held = (rock: Boulder, lx: number, lz: number): Spot => {
	const [x, y, z] = onBoulder(rock, lx, lz);
	return [x, z, y, [rock, lx, lz]];
};
/** A place beside another: on a boulder the two keep close, and the second is read off its face. */
const beside = ([x, z, , hold]: Spot, dx: number, dz: number): Spot => {
	if (!hold) return [x + dx, z + dz];
	const [rock, lx, lz] = hold;
	return held(
		rock,
		lx + (dx * 0.3) / rock.size[0],
		lz + (dz * 0.3) / rock.size[2],
	);
};
const bandOf = (depth: number): Band | undefined =>
	depth < 5
		? undefined
		: depth <= 40
			? "shallow"
			: depth <= 200
				? "middle"
				: "deep";

export type Open = {
	plant: Planting;
	ground: ReturnType<typeof readTile>;
	stones: Stones;
	west: number;
	north: number;
	size: number;
	/** Whether nothing else has the ground within `margin` of (x, z). */
	open: (x: number, z: number, margin: number) => boolean;
	/** Whether the light there is enough for sea grass: not under a forest. */
	grassy: (x: number, z: number) => boolean;
};

/** What the planting of a tile reads from it, and the ways of setting things down on it. */
function survey(it: Open) {
	const { plant, ground, stones, west, north, size, open } = it;
	const { site, next } = plant;
	const { floor } = site.dive;
	// The way the water sets, the same all the voyage: what clusters lies in the lee of it.
	const set = random(mixSeed(floor.to.seed, 77))() * Math.PI * 2;
	const lee: [number, number] = [Math.cos(set), Math.sin(set)];

	const somewhere = (): [number, number] => [
		west + next() * size,
		north + next() * size,
	];
	/** A place of a band, on sand or on stony ground; none where the draw misses. */
	const at = (band: Band, stony?: boolean): [number, number] | undefined => {
		const [x, z] = somewhere();
		const { y, slope } = ground.at(x, z);
		if (bandOf(-y) !== band) return undefined;
		if (stony !== undefined && slope >= STONY !== stony) return undefined;
		return [x, z];
	};
	/** Whether one more of the deep's creatures lives here: few on new lava. */
	const lives = (x: number, z: number) =>
		!onLava(floor, x, z) || next() < ON_LAVA;

	/** What a thing at (x, z) stands on: the floor, or the boulder whose top is at `on`. */
	const under = (x: number, z: number, on?: number) =>
		Math.max(floorAt(floor, x, z), on ?? Number.NEGATIVE_INFINITY);

	type Options = Parameters<Planting["put"]>[3];
	/** Stands a part with its foot on the floor, leaning out from a steep face. */
	const stand = (
		shape: Parameters<Planting["put"]>[0],
		[x, z, on]: Spot,
		box: readonly [number, number, number],
		colour: Rgb,
		{
			lean = 0.4,
			yaw = next() * Math.PI * 2,
			tip = [0, 0],
			...options
		}: Options & {
			lean?: number;
			yaw?: number;
			tip?: readonly [number, number];
		} = {},
	) => {
		if (!open(x, z, box[0] * 0.3)) return;
		const { gx, gz } = ground.at(x, z);
		plant.put(shape, [x, under(x, z, on) - 0.05, z], box, {
			turn: tipped(yaw, [-gx * lean + tip[0], 1, -gz * lean + tip[1]]),
			colour: vary(colour, next),
			...options,
		});
	};
	const tuft = (
		form: "turf" | "ribbon" | "whips" | "pen" | "brittle",
		x: number,
		z: number,
		height: number,
		yaw?: number,
		on?: number,
	) => {
		if (open(x, z, 0.3))
			plant.tuft(form, [x, under(x, z, on) - 0.03, z], height, yaw);
	};

	/** The boulders of a band, and somewhere hard in it: by a boulder, on stony ground or among stones. */
	const bouldersIn = (band: Band) =>
		stones.boulders.filter(
			({ at: [x, , z] }) => bandOf(-ground.at(x, z).y) === band,
		);
	const hard = (band: Band): Spot | undefined => {
		const rocks = bouldersIn(band);
		if (rocks.length && next() < 0.8) {
			const rock = pick(rocks, next);
			// On top of it, or at its foot in the lee.
			if (next() < 0.6)
				return held(rock, (next() - 0.5) * 0.55, (next() - 0.5) * 0.55);
			const {
				at: [x, , z],
				size: [w],
			} = rock;
			const off = w / 2 + next() * 0.8;
			const side = (next() - 0.5) * w;
			return [
				x + lee[0] * off - lee[1] * side,
				z + lee[1] * off + lee[0] * side,
			];
		}
		const stony = at(band, true);
		if (stony) return stony;
		if (!stones.fields.length) return undefined;
		const [mx, mz] = pick(stones.fields, next);
		const [x, z] = [mx + (next() - 0.5) * 7, mz + (next() - 0.5) * 7];
		return bandOf(-ground.at(x, z).y) === band ? [x, z] : undefined;
	};
	/** Scatters over the steep faces of a band, `density` of them to a square metre of face. */
	const faces = (
		band: Band,
		density: number,
		put: (spot: [number, number]) => void,
	) => {
		for (let i = Math.round(density * size * size * STEEPEST); i > 0; i--) {
			const [x, z] = somewhere();
			const { y, slope } = ground.at(x, z);
			if (slope < STONY || bandOf(-y) !== band) continue;
			if (next() * STEEPEST < Math.hypot(1, slope)) put([x, z]);
		}
	};
	/** A creature or colony on the top of a boulder. */
	const atop = (
		rock: Boulder,
		shape: "barnacles" | "mussels" | HeadShape,
		box: readonly [number, number, number],
		colour: Rgb,
	) => {
		// All over a heap; on a single boulder not down its sides.
		const wide = rock.shape.startsWith("heap") ? 0.56 : 0.3;
		const top = onBoulder(rock, (next() - 0.5) * wide, (next() - 0.5) * wide);
		plant.put(shape, [top[0], top[1] - 0.04, top[2]], box, {
			turn: [next() * 6, 0, 0],
			colour: vary(colour, next),
		});
	};
	/** A sea fan set square to the way, or across the set of the water far from it. */
	const fan = ([x, z, on]: Spot) => {
		const heading = headingNear(site.dive, x, z) ?? set;
		const s = sizeOf(next, 1.2, 2.8);
		stand("fan", [x, z, on], [s, s, s], pick(fans, next), {
			yaw:
				Math.atan2(Math.cos(heading), Math.sin(heading)) + (next() - 0.5) * 0.5,
			lean: 0.8,
			sway: 0.01,
			swayTop: 0.12,
		});
	};
	const lily = (spot: Spot) => {
		const h = sizeOf(next, 0.8, 1.6);
		stand("lily", spot, [h, h, h], pick(lilies, next), {
			sway: 0.01,
			swayTop: 0.15,
		});
	};
	const glass = (spot: Spot) => {
		for (const { shape, dx, dz, size: box, lean: tip } of sponging(next))
			stand(
				shape,
				beside(spot, dx, dz),
				box,
				shape === "glass" ? glassWhite : pick(sponges, next),
				{ lean: 0.2, tip },
			);
	};
	return {
		...it,
		next,
		site,
		set,
		lee,
		at,
		lives,
		stand,
		tuft,
		bouldersIn,
		hard,
		faces,
		atop,
		fan,
		lily,
		glass,
	};
}

type Survey = ReturnType<typeof survey>;

/** The sunlit floor: what holds to its stones, what lies on its sand, and the grass. */
function shallows(tile: Survey) {
	const {
		ground,
		size,
		open,
		next,
		set,
		at,
		stand,
		tuft,
		bouldersIn,
		hard,
		faces,
		atop,
	} = tile;
	// The grown boulders: barnacles and mussels in knots on them, turf about their feet.
	const rocks = bouldersIn("shallow");
	for (const rock of rocks.slice(0, 16)) {
		const [x, , z] = rock.at;
		if (!open(x, z, 0.2)) continue;
		// The more, the more stone there is: a heap bears what each of its boulders would.
		const more = Math.max(1, rock.size[0] / 1.2);
		for (let n = Math.round((2 + next() * 2) * more); n > 0; n--) {
			const mussels = next() < 0.35;
			const shape = mussels ? "mussels" : "barnacles";
			atop(
				rock,
				shape,
				boxOf(shape, between(next, 0.3, 0.55)),
				mussels ? musselBlue : shellGrey,
			);
		}
		for (let n = Math.round((4 + next() * 5) * more); n > 0; n--) {
			const off = rock.size[0] / 2 + next() * 0.5;
			const a = set + (next() - 0.5) * 2.4;
			tuft(
				"turf",
				x + Math.cos(a) * off,
				z + Math.sin(a) * off,
				between(next, 0.1, 0.25),
			);
		}
	}
	// Turf thick on the stony ground itself.
	for (let i = Math.round(TURF * size * size), made = 0; i > 0; i--) {
		const spot = made < MOST_TURF && at("shallow", true);
		if (!spot) continue;
		tuft("turf", spot[0], spot[1], between(next, 0.1, 0.25));
		made++;
	}
	// Thirty holds of weed, a few fronds to each.
	for (let n = 30; n > 0; n--) {
		const spot = hard("shallow");
		if (!spot) continue;
		for (let k = 2 + Math.floor(next() * 3); k > 0; k--) {
			const [x, z, on] = beside(
				spot,
				(next() - 0.5) * 1.2,
				(next() - 0.5) * 1.2,
			);
			tuft("ribbon", x, z, sizeOf(next, 0.8, 2), undefined, on);
		}
	}
	faces("shallow", 0.05, ([x, z]) =>
		tuft("ribbon", x, z, sizeOf(next, 0.6, 1.6)),
	);
	faces("shallow", 0.012, (spot) => {
		const wide = sizeOf(next, 0.25, 0.8);
		const { shape, colour } = headOf(next, wide);
		stand(shape, spot, boxOf(shape, wide), colour, { lean: 0.6 });
	});
	for (let n = Math.floor(next() * 7); n > 0; n--) {
		const wide = between(next, 0.2, 0.5);
		const { shape, colour } = headOf(next, wide);
		const box = boxOf(shape, wide);
		const rock = rocks.length && next() < 0.7 ? pick(rocks, next) : undefined;
		if (rock) {
			const [x, y, z] = rock.at;
			if (y > -30 && open(x, z, 0.2)) atop(rock, shape, box, colour);
		} else {
			const spot = hard("shallow");
			if (spot && ground.at(spot[0], spot[1]).y > -30)
				stand(shape, spot, box, colour);
		}
	}
	for (let n = 3; n > 0; n--) {
		const spot = at("shallow", false);
		const d = between(next, 0.3, 0.6);
		if (spot) stand("star", spot, [d, d, d], pick(starfish, next), { lean: 1 });
	}
	for (let n = 4; n > 0; n--) {
		const spot = next() < 0.7 ? hard("shallow") : at("shallow", false);
		const d = between(next, 0.35, 0.7);
		if (spot) stand("urchin", spot, [d, d, d], urchinColour, { lean: 1 });
	}
	grass(tile);
}

/** The dusk: pens on the sand, fans, whips, sponges and lilies on what is hard. */
function dusk(tile: Survey) {
	const { next, set, lee, at, stand, tuft, hard, faces, fan, lily } = tile;
	// Sea pens in rows across the set of the water, all facing into it.
	for (let made = 0; made < 24;) {
		const row = 3 + Math.floor(next() * 5);
		made += row;
		const from = at("middle", false);
		if (!from) continue;
		let along = -row / 2;
		for (let k = 0; k < row; k++) {
			along += between(next, 0.4, 1.7);
			tuft(
				"pen",
				from[0] - lee[1] * along + (next() - 0.5) * 1.4,
				from[1] + lee[0] * along + (next() - 0.5) * 1.4,
				sizeOf(next, 0.3, 0.9),
				-set + (next() - 0.5) * 0.3,
			);
		}
	}
	for (let n = 11; n > 0; n--) {
		const spot = hard("middle");
		if (spot) fan(spot);
	}
	/** A few whips from one place. */
	const whips = (spot: Spot, many: number) => {
		for (let k = 0; k < many; k++) {
			const [x, z, on] = beside(
				spot,
				(next() - 0.5) * 1.2,
				(next() - 0.5) * 1.2,
			);
			tuft("whips", x, z, sizeOf(next, 0.6, 1.8), undefined, on);
		}
	};
	for (let made = 0; made < 28;) {
		const spot = hard("middle");
		const knot = 2 + Math.floor(next() * 4);
		made += knot;
		if (spot) whips(spot, knot);
	}
	for (let n = 7; n > 0; n--) {
		const spot = hard("middle");
		if (!spot) continue;
		stand(
			"barrel",
			spot,
			tallBox("barrel", sizeOf(next, 0.5, 1.6)),
			pick(barrelColours, next),
			{ lean: 0.2 },
		);
		if (next() < 0.5) {
			const h = sizeOf(next, 0.5, 1.2);
			stand(
				"tube",
				beside(spot, (next() - 0.5) * 1.5, (next() - 0.5) * 1.5),
				[h * 0.45, h, h * 0.45],
				pick(sponges, next),
			);
		}
	}
	for (let n = 6; n > 0; n--) {
		const spot = hard("middle");
		if (spot) lily(spot);
	}
	// A steep face of rock is grown over all the way up.
	faces("middle", 0.025, fan);
	faces("middle", 0.02, (spot) => whips(spot, 2 + Math.floor(next() * 3)));
	faces("middle", 0.012, (spot) =>
		stand(
			"barrel",
			spot,
			tallBox("barrel", sizeOf(next, 0.4, 1.2)),
			pick(barrelColours, next),
			{ lean: 0.6 },
		),
	);
	faces("middle", 0.012, (spot) => {
		const h = sizeOf(next, 0.4, 1.1);
		stand("tube", spot, [h * 0.45, h, h * 0.45], pick(sponges, next), {
			lean: 0.6,
		});
	});
}

/** The deep floor: what lives on the ooze, and what on rock. */
function abyss(tile: Survey) {
	const { next, set, at, lives, stand, tuft, hard, faces, lily, glass } = tile;
	/** One creature of the soft floor, `many` of them to a tile. */
	const soft = (many: number, put: (spot: [number, number]) => void) => {
		for (let n = many; n > 0; n--) {
			const spot = at("deep", false);
			if (spot && lives(...spot)) put(spot);
		}
	};
	soft(7, ([x, z]) => tuft("pen", x, z, sizeOf(next, 0.3, 0.9), -set));
	soft(3, glass);
	soft(10, (spot) =>
		stand(
			"plates",
			spot,
			boxOf("plates", between(next, 0.15, 0.3)),
			[0.56, 0.5, 0.42],
		),
	);
	soft(5, (spot) =>
		stand("slug", spot, boxOf("slug", between(next, 0.2, 0.4)), slugPink, {
			lean: 1,
		}),
	);
	soft(4, (spot) =>
		stand(
			"polyp",
			spot,
			boxOf("polyp", between(next, 0.2, 0.4)),
			pick(sponges, next),
			{ swayTop: 0.1 },
		),
	);
	// Brittle stars lie many together.
	for (let made = 0; made < 36;) {
		const knot = 10 + Math.floor(next() * 6);
		made += knot;
		const middle = at("deep", false);
		if (!middle || !lives(...middle)) continue;
		const wide = between(next, 1.2, 3);
		for (let k = 0; k < knot; k++) {
			const a = next() * Math.PI * 2;
			const r = wide * next() ** 0.8;
			tuft(
				"brittle",
				middle[0] + Math.cos(a) * r,
				middle[1] + Math.sin(a) * r,
				between(next, 0.2, 0.3),
			);
		}
	}
	/** One that needs rock under it: on a ridge, a ledge or a stone. */
	const rocky = (many: number, put: (spot: Spot) => void) => {
		for (let n = many; n > 0; n--) {
			const spot = hard("deep");
			if (spot && lives(spot[0], spot[1])) put(spot);
		}
	};
	const bamboo = (spot: Spot) =>
		stand(
			"bamboo",
			spot,
			tallBox("bamboo", sizeOf(next, 0.6, 2)),
			bambooIvory,
			{ lean: 0.2, sway: 0.005, swayTop: 0.08 },
		);
	const anemone = (spot: Spot) =>
		stand(
			"polyp",
			spot,
			boxOf("polyp", between(next, 0.2, 0.5)),
			pick(sponges, next),
			{ lean: 0.8, swayTop: 0.1 },
		);
	rocky(6, bamboo);
	rocky(5, glass);
	rocky(4, lily);
	rocky(3, anemone);
	for (const [density, put] of [
		[0.02, bamboo],
		[0.006, glass],
		[0.01, lily],
		[0.01, anemone],
	] as const)
		faces("deep", density, (spot) => {
			if (lives(spot[0], spot[1])) put(spot);
		});
}

export function people(it: Open) {
	const { ground } = it;
	const bands = new Set(
		[
			ground.shallowest,
			(ground.shallowest + ground.deepest) / 2,
			ground.deepest,
		]
			.map(bandOf)
			.filter((band) => band !== undefined),
	);
	if (ground.shallowest < 40 && ground.deepest > 5) bands.add("shallow");
	const tile = survey(it);
	if (bands.has("shallow")) shallows(tile);
	if (bands.has("middle")) dusk(tile);
	if (bands.has("deep")) abyss(tile);
}

/** Sea grass over the sand, in clumps: close together at the heart of a meadow, apart at its edges. */
function grass({ plant, ground, west, north, size, open, grassy }: Survey) {
	const { site, next } = plant;
	const { seed } = site.dive.floor.to;
	const tufts: Tuft[] = plant.tufts;
	const cells = Math.round(size / CLUMP);
	const cell = size / cells;
	const clumps: {
		cx: number;
		cz: number;
		on: ReturnType<typeof ground.at>;
		full: number;
		many: number;
	}[] = [];
	let wanted = 0;
	for (let j = 0; j < cells; j++)
		for (let i = 0; i < cells; i++) {
			const cx = west + (i + 0.5 + (next() - 0.5) * 0.9) * cell;
			const cz = north + (j + 0.5 + (next() - 0.5) * 0.9) * cell;
			const on = ground.at(cx, cz);
			if (on.slope >= STONY || -on.y < 5 || -on.y > 40) continue;
			const meadow = meadowAt(cx, cz, seed, -on.y, 1);
			if (meadow < SPARSE) continue;
			const full = Math.min(1, meadow / HEART);
			// Out of the short view from the way it is sown thinner.
			const far = (site.way.near(cx, cz).off - SEEN) / 8;
			const thin = 1 - 0.65 * Math.min(1, Math.max(0, far));
			const many = Math.floor(
				GRASS * cell * cell * full ** 1.5 * thin + next(),
			);
			if (!many || !grassy(cx, cz)) continue;
			clumps.push({ cx, cz, on, full, many });
			wanted += many;
		}
	// Where a tile cannot hold them all, it has both fewer clumps and fewer in each, so that
	// the meadow neither thins out to a sprinkle nor breaks up into far-apart tufts.
	const share = Math.sqrt(Math.min(1, MOST_GRASS / wanted));
	for (const { cx, cz, on, full, many } of clumps) {
		if (next() >= share) continue;
		const radius = between(next, 0.35, 0.75) * (0.5 + 0.5 * full);
		const clear = open(cx, cz, radius + 0.2);
		// Neighbours stand alike: height and hue change over metres, not from one to the next.
		const rise = noise2(cx / 8, cz / 8, seed + 62);
		const height = 0.25 + 0.45 * Math.min(1, Math.max(0, rise * 1.6 - 0.3));
		const tint = noise2(cx / 11, cz / 11, seed + 63) > 0.72 ? 1 : 0;
		for (let k = Math.floor(many * share + next()); k > 0; k--) {
			const a = next() * Math.PI * 2;
			const out = next() ** 0.7;
			const dx = Math.cos(a) * radius * out;
			const dz = Math.sin(a) * radius * out;
			if (!clear && !open(cx + dx, cz + dz, 0.3)) continue;
			const h =
				height *
				(0.75 + 0.25 * full) *
				(1 - 0.2 * out * out) *
				between(next, 0.9, 1.1);
			tufts.push({
				form: "blades",
				at: [cx + dx, on.y + on.gx * dx + on.gz * dz - 0.04, cz + dz],
				size: Math.min(0.7, Math.max(0.25, h)),
				yaw: next() * Math.PI * 2,
				look: Math.floor(next() * 4),
				tint,
			});
		}
	}
}
