import { fbm2, mixSeed, noise2, random } from "../../parts/value-noise";
import { rangeShare, walkRangeAt, walkRanges } from "./ranges";
import { smooth } from "../../parts/vector";

/**
 * The land the walk goes through, made up from a seed as far as it is wanted: a line of regions
 * along x (the way the walk goes on the whole), each a kind of country, and the height of the
 * ground at any point. No towns, no houses: coast, rolling hills, deep forest, open plains,
 * mountains, the steep slopes between them that the road climbs in hairpins, and now and then an
 * open highland.
 *
 * x runs the way the walk goes, z across it, y up; metres.
 */
export type RegionKind =
	"coast" | "hills" | "forest" | "plain" | "mountain" | "climb" | "highland";

export type Region = {
	kind: RegionKind;
	start: number;
	end: number;
	/** The ground's general height: at the start and at the end (the same but on a climb). */
	from: number;
	to: number;
	/** The side the sea lies on along a coast: -1 to the left (−z), 1 to the right (+z). */
	side: number;
};

/** What a kind of country is like, as numbers that blend from one region into the next. */
type Character = {
	/** 0 to 1: the sea alongside. */
	sea: number;
	/** 0 flat to 1 mountainous. */
	relief: number;
	/** 0 open to 1 wooded. */
	forest: number;
	/** How much the road wanders for its own sake, apart from the lie of the land. */
	wander: number;
	/** The road's tightest bend, in metres of radius. */
	radius: number;
	/** Walls of the valley a climb goes up. */
	walls: number;
	/** A plateau: the land falls away to valleys either side, and the far ranges stand beyond them. */
	plateau: number;
	/** Lines of trees across open land, along old field edges. */
	rows: number;
};

const characters: Record<RegionKind, Character> = {
	coast: {
		sea: 1,
		relief: 0.45,
		forest: 0.4,
		wander: 0.8,
		radius: 40,
		walls: 0,
		plateau: 0,
		rows: 0,
	},
	// Rolling grass with copses and woods on the higher ground.
	hills: {
		sea: 0,
		relief: 0.6,
		forest: 0.6,
		wander: 1,
		radius: 34,
		walls: 0,
		plateau: 0,
		rows: 0,
	},
	// Deep woods: the trees close in on both sides and over the road.
	forest: {
		sea: 0,
		relief: 0.38,
		forest: 1,
		wander: 0.9,
		radius: 32,
		walls: 0,
		plateau: 0,
		rows: 0,
	},
	// Low, flat meadows with lines of trees: the far ranges stand all round.
	plain: {
		sea: 0,
		relief: 0.06,
		forest: 0.1,
		wander: 0.55,
		radius: 110,
		walls: 0,
		plateau: 0,
		rows: 1,
	},
	mountain: {
		sea: 0,
		relief: 0.85,
		forest: 0.78,
		wander: 0.9,
		radius: 28,
		walls: 0,
		plateau: 0,
		rows: 0,
	},
	climb: {
		sea: 0,
		relief: 0.16,
		forest: 0.7,
		wander: 0.3,
		radius: 28,
		walls: 1,
		plateau: 0,
		rows: 0,
	},
	highland: {
		sea: 0,
		relief: 0.12,
		forest: 0.035,
		wander: 0.04,
		radius: 260,
		walls: 0,
		plateau: 1,
		rows: 0,
	},
};

/** How steep the slopes are that the road climbs in hairpins: rise for each metre forward. */
const SLOPE: readonly [number, number] = [0.3, 0.4];
/** How long a region of each kind goes on, in metres (a climb's comes from its slope). */
const LENGTHS: Record<Exclude<RegionKind, "climb">, [number, number]> = {
	coast: [1800, 3600],
	hills: [1000, 2000],
	forest: [1400, 2600],
	plain: [1200, 2200],
	mountain: [2200, 4200],
	highland: [1200, 2000],
};
/** The lowest the ground goes inland: water lies only along the coast. */
const LOWEST = 3;
/** Regions blend into each other over this many metres. */
const BLEND = 420;
/**
 * The land's shape (its relief, a climb's valley walls, a plateau's edges) changes from one region
 * to the next over this many metres, or a short region's length: over less it stands up as a wall
 * across the road.
 */
const SHAPE_BLEND = 1200;
const shapeKeys = ["relief", "walls", "plateau"] as const;
/** The steepest the ground's general height changes between two regions, outside a climb. */
const DRIFT = 0.035;

/** Each octave of the land's noise turned its own way, so hills and valleys never line up with x and z. */
const TURNS = [0.37, 1.41, 2.29, 0.93].map(
	(a) => [Math.cos(a), Math.sin(a)] as const,
);

/**
 * Four octaves of value noise over `scale` metres, 0 up to about 1, each turned its own way. An
 * octave too fine for ground drawn every `cell` metres (shorter than about three cells) gives way
 * to its middle value: drawn, it would only break into jagged facets.
 */
function landFbm(
	x: number,
	z: number,
	seed: number,
	scale: number,
	cell: number,
) {
	let sum = 0;
	let amplitude = 0.5;
	let size = scale;
	for (let i = 0; i < 4; i++) {
		const [c, s] = TURNS[i]!;
		const u = (x * c - z * s) / size + i * 17.3;
		const v = (x * s + z * c) / size - i * 9.1;
		const keep = cell > 0 ? smooth(2, 4, size / cell) : 1;
		sum +=
			amplitude * (keep > 0 ? 0.5 + (noise2(u, v, seed) - 0.5) * keep : 0.5);
		size /= 2.03;
		amplitude *= 0.5;
	}
	return sum / 0.9375;
}

/**
 * Crests where the noise crosses its middle, over `scale` metres, turned off the axes. The crest
 * is rounded a little, the more so for coarse ground, as a wide ridge is and not a fold.
 */
function landRidge(
	x: number,
	z: number,
	seed: number,
	scale: number,
	cell: number,
) {
	const [c, s] = TURNS[1]!;
	const u = (x * c - z * s) / scale;
	const v = (x * s + z * c) / scale;
	const crest = (n: number, size: number) => {
		const round = Math.min(0.5, 0.06 + (2.5 * cell) / size);
		return 1 - Math.sqrt(n * n + round * round) + round;
	};
	const n = noise2(u, v, seed) * 2 - 1;
	const fine = smooth(2, 4, scale / 2.1 / Math.max(cell, 1e-3));
	const m = noise2(u * 2.1 + 5.2, v * 2.1 - 3.7, seed) * 2 - 1;
	return (
		crest(n, scale) ** 2 * 0.7 +
		(fine * crest(m, scale / 2.1) ** 2 + (1 - fine) * 0.3) * 0.3
	);
}

export type Place = Character & {
	/** The ground's general height here. */
	base: number;
	side: number;
	/** The coast: the cliff's height, and how far inland from the shore the walk's line (z = 0) is. */
	cliff: number;
	shore: number;
	/** The region the point is in, and how far into it (0 to 1). */
	region: Region;
	through: number;
};

/**
 * Which country the walk keeps to: any, as the land goes (auto), or one kind all the way: the
 * coast, hills, forest, plain, or the mountains (their climbs and highlands with them).
 */
export const countries = [
	"auto",
	"coast",
	"hills",
	"forest",
	"plain",
	"mountain",
] as const;
export type Country = (typeof countries)[number];
/**
 * Or a town without end, which is no country's and never comes by itself: a megacity
 * (../../parts/megacity), an old European town (../../parts/steamtown), or one in a turning ring in
 * space (../../parts/ringtown).
 */
export const walkLands = [
	...countries,
	"cyberpunk",
	"steampunk",
	"spacestation",
] as const;
export type WalkLand = (typeof walkLands)[number];

/** What makes the regions: adds one, draws a number between two, picks among weighted options. */
type Making = {
	push(kind: RegionKind, start: number, from: number, to?: number): void;
	between(a: number, b: number): number;
	pick<T>(options: [T, number][]): T;
};

/** The next region after `last` in the one country chosen: more of it, the mountains up and down. */
function keep(
	last: Region,
	chosen: Exclude<Country, "auto">,
	{ push, between, pick }: Making,
) {
	const at = last.end;
	const height = last.to;
	const climb = (to: number) => push("climb", at, height, to);
	switch (chosen) {
		case "coast":
			return push("coast", at, 0);
		case "hills":
			return push("hills", at, between(25, 70));
		case "forest":
			return push("forest", at, between(40, 120));
		case "plain":
			return push("plain", at, between(22, 45));
		case "mountain":
			// Up from below; then among the peaks, never back down to the lowlands. Out of a
			// climb the land goes on at the height it reached.
			if (height < 220) return climb(between(260, 380));
			if (last.kind === "climb")
				return push(
					pick<RegionKind>([
						["mountain", 0.6],
						["highland", 0.4],
					]),
					at,
					height,
				);
			return pick<() => void>([
				[
					() => push("mountain", at, Math.max(240, height + between(-60, 60))),
					0.35,
				],
				[
					() => push("highland", at, Math.max(240, height + between(-20, 40))),
					0.25,
				],
				[
					() =>
						height < 620
							? climb(height + between(140, 220))
							: push("mountain", at, height),
					0.2,
				],
				[() => climb(Math.max(240, height - between(100, 180))), 0.2],
			])();
	}
}

/** How long the level takes to drift from one region's to the next: never past either one's middle. */
const reachOf = (a: Region, b: Region) =>
	Math.min(
		Math.max(600, Math.abs(a.from - b.from) / DRIFT),
		a.end - a.start,
		b.end - b.start,
	);

/** From 0 to 1 as `t` does: straight in the middle, flattening out over `ease` at both ends. */
function ramp(t: number, ease: number) {
	if (t < ease) return (t * t) / (2 * ease * (1 - ease));
	if (t > 1 - ease) return 1 - ((1 - t) * (1 - t)) / (2 * ease * (1 - ease));
	return (t - ease / 2) / (1 - ease);
}

/**
 * The land for a seed, keeping to `land`. The same seed and land make the same country, read in
 * any order.
 */
export function createWorld(seed: number, land: Country = "auto") {
	const draw = random(mixSeed(seed, 0x5a17));
	const seeds = Array.from({ length: 12 }, (_, i) => mixSeed(seed, i + 1));
	const regions: Region[] = [];
	let side = draw() < 0.5 ? -1 : 1;

	const between = (a: number, b: number) => a + (b - a) * draw();
	const pick = <T>(options: [T, number][]): T => {
		let roll = draw() * options.reduce((sum, [, w]) => sum + w, 0);
		for (const [value, weight] of options) {
			roll -= weight;
			if (roll <= 0) return value;
		}
		return options[options.length - 1]![0];
	};

	function push(kind: RegionKind, start: number, from: number, to?: number) {
		const length =
			kind === "climb"
				? Math.abs((to ?? from) - from) / between(...SLOPE)
				: between(...LENGTHS[kind]);
		if (kind === "coast") side = -side;
		regions.push({
			kind,
			start,
			end: start + length,
			from,
			to: to ?? from,
			side,
		});
	}

	/** The next region after `last`: the country goes on as land goes, up through climbs and down again. */
	function next(last: Region) {
		if (land !== "auto") return keep(last, land, { push, between, pick });
		const at = last.end;
		const height = last.to;
		const climb = (to: number) => push("climb", at, height, to);
		switch (last.kind) {
			case "coast":
				return pick<() => void>([
					[() => push("hills", at, between(25, 70)), 0.4],
					[() => push("plain", at, between(22, 40)), 0.25],
					[() => climb(between(170, 300)), 0.35],
				])();
			case "hills":
				return pick<() => void>([
					[() => push("coast", at, 0), 0.25],
					[() => climb(between(180, 300)), 0.35],
					[() => push("forest", at, between(40, 120)), 0.25],
					[() => push("plain", at, between(22, 45)), 0.15],
				])();
			case "forest":
				return pick<() => void>([
					[() => push("hills", at, between(25, 80)), 0.35],
					[() => climb(between(170, 280)), 0.4],
					[() => push("plain", at, between(22, 45)), 0.25],
				])();
			case "plain":
				return pick<() => void>([
					[() => push("hills", at, between(25, 70)), 0.35],
					[() => push("forest", at, between(40, 100)), 0.35],
					[() => push("coast", at, 0), 0.3],
				])();
			case "climb":
				if (last.to > last.from)
					return pick<() => void>([
						[() => push("mountain", at, height), 0.72],
						[() => push("highland", at, height), 0.28],
					])();
				if (height < 30)
					return draw() < 0.6 ? push("coast", at, 0) : push("plain", at, 25);
				return draw() < 0.5
					? push("hills", at, height)
					: push("forest", at, height);
			case "mountain":
				return pick<() => void>([
					[() => climb(draw() < 0.4 ? 0 : between(30, 70)), 0.45],
					[() => push("highland", at, height + between(-20, 40)), 0.2],
					[() => push("mountain", at, height + between(-60, 60)), 0.15],
					[
						() =>
							height < 620
								? climb(height + between(140, 220))
								: push("mountain", at, height),
						0.2,
					],
				])();
			case "highland":
				return pick<() => void>([
					[() => push("mountain", at, height + between(-40, 40)), 0.5],
					[() => climb(draw() < 0.4 ? 0 : between(30, 70)), 0.5],
				])();
		}
	}

	// The walk starts in the chosen country, or by chance by the sea, among hills, in the woods,
	// out on a plain or up in the mountains, each as likely.
	const opening =
		land === "auto"
			? (["coast", "hills", "forest", "plain", "mountain"] as const)[
					Math.min(4, Math.floor(draw() * 5))
				]!
			: land;
	if (opening === "coast") push("coast", -400, 0);
	else if (opening === "hills") push("hills", -400, between(25, 60));
	else if (opening === "forest") push("forest", -400, between(40, 90));
	else if (opening === "plain") push("plain", -400, between(22, 40));
	else push("mountain", -400, between(280, 420));
	function extend(x: number) {
		while (regions[regions.length - 1]!.end < x + BLEND * 4)
			next(regions[regions.length - 1]!);
	}

	let lastFound = 0;
	function regionAt(x: number) {
		extend(x);
		let i = Math.min(lastFound, regions.length - 1);
		while (i > 0 && regions[i]!.start > x) i--;
		while (i < regions.length - 1 && regions[i]!.end <= x) i++;
		lastFound = i;
		return i;
	}

	/** The general height: a climb rises (or falls) along its length, eased at its ends; elsewhere it drifts gently from one level to the next. */
	function baseAt(x: number, i: number) {
		const region = regions[i]!;
		if (region.kind === "climb") {
			const length = region.end - region.start;
			const up = ramp((x - region.start) / length, Math.min(0.2, 140 / length));
			return region.from + (region.to - region.from) * up;
		}
		// Between two regions that are not climbs the level drifts over a long reach.
		const blendTo = (other: Region | undefined, edge: number, sign: number) => {
			if (!other || other.kind === "climb" || other.from === region.from)
				return region.from;
			const reach = reachOf(region, other);
			const t = smooth(-reach / 2, reach / 2, (x - edge) * sign);
			return region.from + (other.from - region.from) * t;
		};
		const fromEnd = region.end - x;
		const fromStart = x - region.start;
		if (fromEnd < fromStart) return blendTo(regions[i + 1], region.end, 1);
		// Seen from the previous region's side the same blend runs the other way.
		const before = regions[i - 1];
		if (!before || before.kind === "climb" || before.from === region.from)
			return region.from;
		const reach = reachOf(before, region);
		const t = smooth(-reach / 2, reach / 2, x - region.start);
		return before.from + (region.from - before.from) * t;
	}

	function placeAt(x: number): Place {
		const i = regionAt(x);
		const region = regions[i]!;
		const own = characters[region.kind];
		const mixed: Character = { ...own };
		// Half a blend's width either side of each boundary the two characters are mixed.
		const blendWith = (other: Region | undefined, t: number) => {
			if (!other) return;
			const theirs = characters[other.kind];
			for (const key of Object.keys(mixed) as (keyof Character)[])
				mixed[key] = mixed[key] + (theirs[key] - mixed[key]) * t;
		};
		const intoEnd = region.end - x;
		const intoStart = x - region.start;
		if (intoEnd < BLEND / 2)
			blendWith(regions[i + 1], 1 - smooth(-BLEND / 2, BLEND / 2, intoEnd));
		else if (intoStart < BLEND / 2)
			blendWith(regions[i - 1], 1 - smooth(-BLEND / 2, BLEND / 2, intoStart));
		// The shape over a longer reach (or a short region's own), the same from either side of
		// the boundary, and only so.
		// A short climb's valley walls and a short plateau's edges stand lower: they have less
		// room to rise and fall in.
		const shapeOf = (r: Region) => {
			const c = characters[r.kind];
			const room = Math.min(1, (r.end - r.start) / 1000);
			return {
				relief: c.relief,
				walls: c.walls * room,
				plateau: c.plateau * room,
			};
		};
		const mine = shapeOf(region);
		for (const key of shapeKeys) mixed[key] = mine[key];
		const reshape = (other: Region | undefined, into: number) => {
			if (!other) return false;
			const reach = Math.min(
				SHAPE_BLEND,
				region.end - region.start,
				other.end - other.start,
			);
			if (into >= reach / 2) return false;
			const t = 1 - smooth(-reach / 2, reach / 2, into);
			const theirs = shapeOf(other);
			for (const key of shapeKeys)
				mixed[key] = mine[key] + (theirs[key] - mine[key]) * t;
			return true;
		};
		if (intoEnd < intoStart) reshape(regions[i + 1], intoEnd);
		else reshape(regions[i - 1], intoStart);
		// The sea's side: that of the coast in play here.
		const coast =
			region.kind === "coast"
				? region
				: intoEnd < intoStart
					? regions[i + 1]
					: regions[i - 1];
		const s = seeds;
		return {
			...mixed,
			base: baseAt(x, i),
			side: coast?.kind === "coast" ? coast.side : region.side,
			cliff: 3 + 58 * smooth(0.36, 0.72, fbm2(x / 640, 7.7, s[6]!)),
			// Bays and headlands: the shore comes and goes, from 45 to 280 m off the walk's line.
			shore:
				45 +
				190 * fbm2(x / 900, 0.5, s[4]!) +
				80 * (noise2(x / 210, 3.3, s[5]!) - 0.5),
			region,
			through: (x - region.start) / (region.end - region.start),
		};
	}

	/** The big mountains off to either side: a share of their height is added to the land's (./ranges.ts). */
	const ranges = walkRanges(mixSeed(seed, 0x3a7), placeAt);

	/** The land at (x, z) without the big mountains, leaving out what is finer than points `cell` m apart can show. */
	function landAt(x: number, z: number, place: Place, cell: number) {
		const s = seeds;
		const amp = 22 + 240 * place.relief * place.relief;
		const hills = landFbm(x, z, s[0]!, 380, cell);
		const crest = landRidge(x, z, s[1]!, 680, cell);
		const detail = landFbm(x, z, s[2]!, 60, cell) - 0.5;
		let h =
			place.base +
			amp * (1.1 * (hills - 0.5) + 0.75 * (crest - 0.42)) +
			(3 + 6 * place.relief) * detail;
		// A climb goes up a valley: its walls rise either side.
		h += place.walls * smooth(320, 760, Math.abs(z)) * 170;
		// A plateau's edges: past them the land falls to the valleys below.
		// The valleys stay well above the sea: a plateau is no coast.
		const fall = Math.min(280, Math.max(0, place.base - 60));
		h -=
			place.plateau *
			smooth(300, 850, Math.abs(z) + 120 * (hills - 0.5)) *
			fall;
		// Inland the ground keeps above the sea: low ground levels out a few metres up, no lakes.
		if (h < LOWEST + 8) h = LOWEST + 8 * Math.exp((h - LOWEST - 8) / 8);
		if (place.sea > 0) {
			// From the shore: under water, sand or the foot of a cliff, then the land rising inland.
			const d = place.side * z + place.shore;
			const land =
				place.cliff * smooth(0, 8 + place.cliff * 0.7, d) +
				(0.1 * d + amp * 0.9 * hills) * smooth(0, 160, d) +
				detail * 4 * smooth(0, 30, d);
			const coast = d < 0 ? Math.max(-40, -2.5 + d * 0.22) + detail * 2 : land;
			return h + (coast - h) * place.sea;
		}
		return h;
	}
	/** The natural height of the ground at (x, z), before the road cuts into it. */
	function heightAt(x: number, z: number, place = placeAt(x), cell = 0) {
		const share = rangeShare(x, z, place);
		const land = landAt(x, z, place, cell);
		return share > 0 ? land + share * walkRangeAt(ranges, x, z) : land;
	}

	return {
		seed,
		placeAt,
		heightAt,
		landAt,
		ranges,
		/** The regions met from `from` up to `to`. */
		regionsBetween(from: number, to: number) {
			regionAt(to);
			return regions.filter((r) => r.end > from && r.start < to);
		},
		/** A number from 0 to 1 that is the same for the same place and use. */
		noise: (x: number, z: number, use: number) =>
			noise2(x, z, seeds[7 + (use % 5)]!),
		fbm: (x: number, z: number, use: number) =>
			fbm2(x, z, seeds[7 + (use % 5)]!),
	};
}
export type World = ReturnType<typeof createWorld>;
