import { expect, test } from "bun:test";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";
import {
	defaultSceneryChoice,
	sceneryWeathers,
} from "../src/parts/climate/choice";
import {
	createPast,
	goneSince,
	gustThen,
	wavesAt,
} from "../src/parts/climate/wind";
import { growTree } from "../src/parts/trees/orders";
import {
	fallenOf,
	frame,
	PERIOD,
	PICTURE,
	PLACES,
	placesOf,
	shapes,
	sheddingAt,
	shedPictures,
} from "../src/parts/trees/shed";
import { species } from "../src/parts/trees/species";

/** Models by their place in ../src/parts/trees/species.ts. */
const model = {
	cedar: 3,
	hinoki: 4,
	cherry: 6,
	pine: 7,
	maple: 9,
	kaede: 10,
	ginkgo: 13,
	larch: 14,
};

const at = (which: number, season: number) => {
	const { petals, leaves } = sheddingAt(species[which]!.year, season);
	return [+petals.toFixed(2), +leaves.toFixed(2)];
};
const [SPRING, SUMMER, AUTUMN, WINTER] = [0.5, 1.5, 2.5, 3.5];

test("each kind lets go in its own season, and evergreens never do", () => {
	expect(at(model.cherry, SPRING)).toEqual([0.82, 0]);
	expect(at(model.cherry, AUTUMN)).toEqual([0, 0.53]);
	expect(at(model.maple, AUTUMN)).toEqual([0, 0.29]);
	expect(at(model.kaede, AUTUMN)).toEqual([0, 0.62]);
	expect(at(model.ginkgo, AUTUMN)).toEqual([0, 0.73]);
	for (const season of [SUMMER, WINTER])
		for (const { year } of species) {
			const { petals, leaves } = sheddingAt(year, season);
			expect(petals + leaves).toBeLessThan(0.004);
		}
	for (const which of [model.cedar, model.hinoki, model.pine])
		for (let season = 0; season < 4; season += 0.1)
			expect(at(which, season)).toEqual([0, 0]);
	// The year goes round: no jump from one to the next.
	expect(sheddingAt(species[model.ginkgo]!.year, 4)).toEqual(
		sheddingAt(species[model.ginkgo]!.year, 0),
	);
});

test("whatever lets go has something to let go of, in its own size", () => {
	species.forEach((kind, which) => {
		for (let season = 0; season < 4; season += 0.05) {
			const now = sheddingAt(kind.year, season);
			for (const what of ["petals", "leaves"] as const)
				if (now[what] > 0)
					expect(fallenOf(kind, what), `${which} ${what}`).toBeDefined();
		}
	});
	const petal = fallenOf(species[model.cherry]!, "petals")!;
	expect(petal.shape).toBe("petal");
	for (const long of petal.long) {
		expect(long).toBeGreaterThan(0.01);
		expect(long).toBeLessThan(0.025);
	}
	expect(fallenOf(species[model.maple]!, "leaves")!.shape).toBe("palm");
	expect(fallenOf(species[model.ginkgo]!, "leaves")!.shape).toBe("fan");
	expect(fallenOf(species[model.larch]!, "leaves")!.shape).toBe("needle");
	expect(fallenOf(species[model.maple]!, "petals")).toBeUndefined();
});

test("the wind has gone as far as it blew, and is the same whenever it is asked", () => {
	for (const clock of [0, 7.3, 5000.1]) {
		const waves = wavesAt(clock);
		for (const ago of [0, 0.5, 4, PERIOD]) {
			const steps = 2000;
			let gone = 0;
			for (let i = 0; i < steps; i++)
				gone += (gustThen(waves, ((i + 0.5) / steps) * ago) * ago) / steps;
			expect(goneSince(waves, ago)).toBeCloseTo(gone, 4);
			expect(gustThen(waves, ago)).toBeCloseTo(
				gustThen(wavesAt(clock - ago), 0),
				6,
			);
			expect(gustThen(waves, ago)).toBeGreaterThan(0);
		}
	}
});

/** What the shader reads from a past (../src/parts/climate/wind.ts, pastGlsl). */
function windThen(past: ReturnType<typeof createPast>, ago: number) {
	const row = past.row - ago * 2 + past.rows;
	const at = (i: number) => past.values[(i % past.rows) * 2]!;
	const i = Math.floor(row);
	return at(i) + (at(i + 1) - at(i)) * (row - i);
}

test("what was let go keeps to the wind it was let go in, however the weather turns", () => {
	const past = createPast(PERIOD);
	/** The wind falls from 3 to 0.3 in the six seconds from 100 on. */
	const wind = (clock: number) =>
		3 - 2.7 * Math.min(1, Math.max(0, (clock - 100) / 6));
	const seen = new Map<number, number[]>();
	for (let clock = 80; clock < 130; clock += 1 / 24) {
		past.keep(clock, wind(clock), 0);
		for (const since of [90, 99.8, 101.3, 104.77, 107.2]) {
			const ago = clock - since;
			// (A moment is settled once the next that is kept has come.)
			if (ago < 0.5 || ago >= PERIOD) continue;
			seen.set(since, [...(seen.get(since) ?? []), windThen(past, ago)]);
		}
	}
	expect(seen.size).toBe(5);
	for (const [since, winds] of seen)
		for (const then of winds) {
			expect(then).toBeCloseTo(winds[0]!, 4);
			expect(Math.abs(then - wind(since))).toBeLessThan(0.1);
		}
	// A picture that stands still shows the weather as it is, and so does one after a long rest.
	for (const clock of [0, 0, 5000]) {
		past.keep(clock, clock + 1, 0);
		for (let ago = 0; ago < PERIOD; ago += 0.7)
			expect(windThen(past, ago)).toBeCloseTo(clock + 1, 3);
	}
});

test("every weather blows, rain hardest and fog hardly", () => {
	const now = new Date(2026, 3, 10, 12);
	const wind = (weather: (typeof sceneryWeathers)[number]) =>
		atmosphere(inputsOf(now, { ...defaultSceneryChoice, weather })).wind;
	const all = sceneryWeathers.filter((name) => name !== "auto").map(wind);
	expect(Math.min(...all)).toBe(wind("fog"));
	expect(Math.max(...all)).toBe(wind("rain"));
	expect(wind("fog")).toBeGreaterThan(0);
});

test("they come from within the crown, those of the last sprigs to fall first", () => {
	for (const which of [model.cherry, model.maple, model.ginkgo]) {
		const kind = species[which]!;
		const tree = growTree(kind);
		const places = placesOf(tree, kind);
		expect(places.length).toBe(PLACES * 4);
		const due: number[] = [];
		for (let i = 0; i < PLACES; i++) {
			const [x, y, z, round] = places.subarray(i * 4, i * 4 + 4);
			expect(y!).toBeGreaterThan(0.5);
			expect(y!).toBeLessThan(tree.height * 1.15);
			expect(Math.hypot(x!, z!)).toBeLessThan(tree.height);
			expect(round!).toBeGreaterThan(0);
			let near = 0;
			let least = Number.POSITIVE_INFINITY;
			tree.cards.forEach((card, k) => {
				const far = Math.hypot(
					card.at[0] - x!,
					card.at[1] - y!,
					card.at[2] - z!,
				);
				if (far < least) [near, least] = [k, far];
			});
			due.push(tree.cards[near]!.due);
		}
		const mean = (part: number[]) =>
			part.reduce((sum, v) => sum + v, 0) / part.length;
		expect(mean(due.slice(0, PLACES / 2))).toBeGreaterThan(
			mean(due.slice(PLACES / 2)) + 0.2,
		);
	}
});

test("the pictures show the shapes whole, with nothing at their edges", () => {
	const all = shedPictures();
	const long = 1 + frame.before + frame.past;
	shapes.forEach((shape, layer) => {
		const seen = (along: number, aside: number) => {
			const y = Math.floor(((along + frame.before) / long) * PICTURE);
			const x = Math.floor((aside / frame.aside / 2 + 0.5) * PICTURE);
			return all[(layer * PICTURE + y) * PICTURE + x]!;
		};
		for (let i = 0; i < PICTURE; i++) {
			const row = (layer * PICTURE + i) * PICTURE;
			expect(all[row]! + all[row + PICTURE - 1]!, shape).toBe(0);
			expect(all[(layer * PICTURE + PICTURE - 1) * PICTURE + i], shape).toBe(0);
		}
		expect(seen(0.5, 0), shape).toBe(255);
	});
	// A petal is notched at its tip.
	const petal = (along: number, aside: number) =>
		all[
			Math.floor(((along + frame.before) / long) * PICTURE) * PICTURE +
				Math.floor((aside / frame.aside / 2 + 0.5) * PICTURE)
		]!;
	expect(petal(0.96, 0)).toBe(0);
	expect(petal(0.96, 0.4)).toBeGreaterThan(100);
});
