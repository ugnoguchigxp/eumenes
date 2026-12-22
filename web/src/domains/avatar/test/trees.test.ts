import { expect, test } from "vitest";
import { grow, type Habit } from "../trees/grow";
import type { Species } from "../trees/kinds";
import type { Build } from "../trees/mesh";
import { foliageAt } from "../trees/seasons";
import { Kind, modelOf, species } from "../trees/species";
import { growTree } from "../trees/stock";

const nameOf = (s: Species) =>
	`${Object.entries(Kind).find(([, kind]) => kind === s.kind)![0]} ${s.seed}`;
const first = (kind: Kind) => species.find((s) => s.kind === kind)!;
const models = species.map((s) => ({ s, model: growTree(s) }));

/** The corners of a build's sprays (or bark), each with its four numbers. */
function corners(build: Build, spray: boolean) {
	const out: { y: number; part: number[]; from: number[] }[] = [];
	for (let v = 0; v < build.position.length / 3; v++) {
		const part = [...build.part.subarray(v * 4, v * 4 + 4)];
		if (part[0]! > 0.5 !== spray) continue;
		out.push({
			y: build.position[v * 3 + 1]!,
			part,
			from: [...build.stem.subarray(v * 4, v * 4 + 4)],
		});
	}
	return out;
}

test.each(models.map((m) => [nameOf(m.s), m] as const))(
	"%s stands on the ground at its height, in one piece and within its budget",
	(_, { s, model }) => {
		expect(model.height).toBeGreaterThan(s.habit.height * 0.75);
		expect(model.height).toBeLessThan(s.habit.height * 1.2);
		for (const build of [model.close, model.full, model.light]) {
			const count = build.position.length / 3;
			expect(build.position.every(Number.isFinite)).toBe(true);
			expect(build.normal.every(Number.isFinite)).toBe(true);
			expect(build.index.every((corner) => corner < count)).toBe(true);
			// The bark reaches the ground; no leaf does.
			expect(Math.min(...corners(build, false).map((c) => c.y))).toBeLessThan(
				0,
			);
			expect(Math.min(...corners(build, true).map((c) => c.y))).toBeGreaterThan(
				0.3,
			);
		}
		expect(model.close.position.length / 3).toBeLessThan(33000);
		expect(model.full.position.length / 3).toBeLessThan(13000);
		expect(model.light.position.length / 3).toBeLessThan(3600);
		// Real trees' branches narrow by about 1.8 to 2.3 (Eloy 2011).
		expect(model.exponent).toBeGreaterThan(1.65);
		expect(model.exponent).toBeLessThan(2.35);
	},
);

test("the same seed grows the same tree, another seed another", () => {
	const { habit } = first(Kind.broad);
	expect(grow(habit, 5)).toEqual(grow(habit, 5));
	expect(grow(habit, 5).at).not.toEqual(grow(habit, 6).at);
});

test("every node grows from an earlier one and nothing bears below the crown", () => {
	for (const s of species) {
		const tree = grow(s.habit, s.seed);
		const foot = s.habit.crown.base * s.habit.height;
		tree.parent.forEach((parent, n) => {
			expect(parent).toBeLessThan(n);
			if (parent < 0) return;
			// No branch is thicker than what bears it.
			expect(tree.radius[n]!).toBeLessThanOrEqual(tree.radius[parent]! + 1e-9);
			if (tree.order[n] === 1 && tree.order[parent] === 0)
				expect(tree.at[parent]![1]).toBeGreaterThan(foot * 0.9);
		});
	}
});

test("the leader decides between a spire and a fork", () => {
	const base = first(Kind.broad).habit;
	const trunk = (habit: Habit) => {
		const tree = grow(habit, 7);
		return Math.max(
			...tree.at.filter((_, n) => tree.order[n] === 0).map((p) => p[1]),
		);
	};
	const spire = trunk({ ...base, leader: { ...base.leader, until: 1 } });
	const forked = trunk({ ...base, leader: { ...base.leader, until: 0.3 } });
	expect(spire).toBeGreaterThan(base.height * 0.9);
	expect(forked).toBeLessThan(base.height * 0.45);
});

test("apical control gives the trunk more, or the side shoots", () => {
	const base = first(Kind.birch).habit;
	const reach = (apical: number) => {
		const tree = grow({ ...base, apical }, 7);
		// How soon the trunk is up: nodes put on by the sides before its last one.
		const top = tree.order.lastIndexOf(0);
		return tree.order.slice(0, top).filter((rank) => rank > 0).length;
	};
	expect(reach(0.8)).toBeLessThan(reach(0.3));
});

test("bamboo's nodes are furthest apart in the middle, and it is led to its tip", () => {
	const { habit, seed } = first(Kind.bamboo);
	const tree = grow(habit, seed);
	const steps: number[] = [];
	for (let n = tree.next[0]!; n >= 0; n = tree.next[n]!) {
		const p = tree.at[n]!;
		const q = tree.at[tree.parent[n]!]!;
		steps.push(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
	}
	const longest = steps.indexOf(Math.max(...steps)) / steps.length;
	expect(longest).toBeGreaterThan(0.25);
	expect(longest).toBeLessThan(0.65);
	expect(steps[0]!).toBeLessThan(Math.max(...steps) * 0.7);
	expect(steps.at(-1)!).toBeLessThan(Math.max(...steps) * 0.7);
	expect(tree.order.filter((rank) => rank === 0).length).toBeGreaterThan(
		habit.stems.count * 20,
	);
});

test("leaves in the light go first or last as the kind has it", () => {
	const early = (kind: Kind) => {
		const { model } = models.find((m) => m.s.kind === kind)!;
		const sprays = corners(model.full, true);
		const light = (some: typeof sprays) =>
			some.reduce((sum, c) => sum + c.part[2]!, 0) / some.length;
		return (
			light(sprays.filter((c) => c.part[1]! < 0.3)) -
			light(sprays.filter((c) => c.part[1]! > 0.7))
		);
	};
	expect(early(Kind.broad)).toBeGreaterThan(0.1);
	expect(early(Kind.maple)).toBeGreaterThan(0.1);
	expect(early(Kind.birch)).toBeLessThan(-0.1);
	expect(early(Kind.larch)).toBeLessThan(0.1);
});

test("the light model is some of the same sprays, larger", () => {
	for (const { model } of models) {
		const places = (build: Build) =>
			new Set(corners(build, true).map((c) => c.from.slice(0, 3).join()));
		const all = places(model.full);
		for (const place of places(model.light)) expect(all.has(place)).toBe(true);
	}
});

test("deciduous kinds, the larch too, are in leaf in summer and quite bare from late December to February; evergreens never", () => {
	for (const s of species) {
		const at = (season: number) => foliageAt(s.year, season);
		expect(at(1.5).bare).toBeLessThan(0.1);
		if (s.year.fall)
			for (const season of [3.26, 3.5, 3.9]) expect(at(season).bare).toBe(1);
		else
			for (let season = 0; season < 4; season += 0.1)
				expect(at(season).bare).toBeLessThan(0.1);
	}
	expect(first(Kind.larch).year.fall).toBeDefined();
	expect(first(Kind.cedar).year.fall).toBeUndefined();
});

test("a kind goes bare by its numbers alone: a cedar given a fall turns and drops its needles", () => {
	const { year } = first(Kind.cedar);
	const falling = {
		...year,
		flush: [0.3, 0.7],
		turn: [2, 2.5],
		fall: [2.4, 3],
	} as const;
	expect(foliageAt(falling, 1.5)).toMatchObject({ bare: 0, turned: 0 });
	const half = foliageAt(falling, 2.7);
	expect(half.bare).toBeCloseTo(0.5);
	expect(half.turned).toBe(1);
	expect(foliageAt(falling, 3.5).bare).toBe(1);
});

test("leaves only ever go through autumn and only come through spring", () => {
	for (const { year } of species) {
		for (let season = 2; season < 3.3; season += 0.05)
			expect(foliageAt(year, season + 0.05).bare).toBeGreaterThanOrEqual(
				foliageAt(year, season).bare,
			);
		for (let season = 0; season < 1; season += 0.05)
			expect(foliageAt(year, season + 0.05).bare).toBeLessThanOrEqual(
				foliageAt(year, season).bare,
			);
	}
	// In flower at the spring that is chosen by hand, over before summer.
	expect(foliageAt(first(Kind.cherry).year, 0.5).bloom).toBe(1);
	expect(foliageAt(first(Kind.cherry).year, 1).bloom).toBe(0);
});

test("every kind has its models, and any seed finds one of them", () => {
	for (const kind of Object.values(Kind))
		for (const seed of [0, 1, 2, 500, 996])
			expect(species[modelOf(kind, seed)]!.kind).toBe(kind);
});
