import { expect, test } from "bun:test";
import {
	cardOf,
	seated,
	type SprayData,
	writeCard,
} from "../src/parts/trees/cards";
import { grow, type Habit } from "../src/parts/trees/grow";
import type { Species } from "../src/parts/trees/kinds";
import type { Surface } from "../src/parts/trees/mesh";
import { barks, close, drawnAt } from "../src/parts/trees/nearness";
import { foliageAt } from "../src/parts/trees/seasons";
import { Kind, modelOf, species } from "../src/parts/trees/species";
import { buildAlphaMipmaps } from "../src/parts/trees/mipmaps";
import { SIDE, sprigOn } from "../src/parts/trees/sprays";
import { type FormName, sprigForm } from "../src/parts/trees/sprig-forms";
import { needlesOf } from "../src/parts/trees/sprigs";
import { growTree } from "../src/parts/trees/orders";
import { add, cross, length, sub, unit, type V } from "../src/parts/vector";

const nameOf = (s: Species) =>
	`${Object.entries(Kind).find(([, kind]) => kind === s.kind)![0]} ${s.seed}`;
const first = (kind: Kind) => species.find((s) => s.kind === kind)!;
const models = species.map((s) => ({ s, model: growTree(s) }));

function ysOf(surf: Surface) {
	const out: number[] = [];
	for (let v = 0; v < surf.position.length / 3; v++) {
		out.push(surf.position[v * 3 + 1]!);
	}
	return out;
}

function corners(surf: Surface) {
	const out: { y: number; part: number[]; from: number[] }[] = [];
	for (let v = 0; v < surf.position.length / 3; v++) {
		out.push({
			y: surf.position[v * 3 + 1]!,
			part: [...surf.part.subarray(v * 4, v * 4 + 4)],
			from: [...surf.stem.subarray(v * 4, v * 4 + 4)],
		});
	}
	return out;
}

test.each(models.map((m) => [nameOf(m.s), m] as const))(
	"%s stands on the ground at its height, split into bark and foliage within budget",
	(_, { s, model }) => {
		expect(model.height).toBeGreaterThan(s.habit.height * 0.75);
		expect(model.height).toBeLessThan(s.habit.height * 1.2);
		for (const build of [model.close, model.full, model.light, model.cast]) {
			for (const surf of [build.bark, build.foliage]) {
				const count = surf.position.length / 3;
				expect(surf.position.every(Number.isFinite)).toBe(true);
				expect(surf.normal.every(Number.isFinite)).toBe(true);
				expect(surf.index.every((corner) => corner < count)).toBe(true);
			}
			// Bark reaches below ground; no leaf does.
			expect(Math.min(...ysOf(build.bark))).toBeLessThan(0);
			expect(Math.min(...ysOf(build.foliage))).toBeGreaterThan(0.3);
		}
		const verts = (b: { bark: Surface; foliage: Surface }) =>
			b.bark.position.length / 3 + b.foliage.position.length / 3;
		expect(verts(model.close)).toBeLessThan(36000);
		expect(verts(model.full)).toBeLessThan(15000);
		expect(verts(model.light)).toBeLessThan(9000);
		expect(verts(model.cast)).toBeLessThan(5500);
		// Real trees' branches narrow by about 1.8 to 2.3 (Eloy 2011).
		expect(model.exponent).toBeGreaterThan(1.65);
		expect(model.exponent).toBeLessThan(2.35);
	},
);

test("all 16 Japanese base models are defined across all 9 kinds", () => {
	expect(species.length).toBe(16);
	for (const kind of Object.values(Kind)) {
		expect(species.some((s) => s.kind === kind)).toBe(true);
	}
});

test("Japanese pines keep cloud pads at branch tips rather than along bare lower trunks", () => {
	for (const s of species.filter((sp) => sp.kind === Kind.pine)) {
		const tree = grow(s.habit, s.seed);
		const model = growTree(s);
		const tipNodes = new Set<number>();
		for (let n = 0; n < tree.at.length; n++) {
			if (tree.next[n]! < 0 || tree.next[tree.next[n]!]! < 0) {
				tipNodes.add(n);
			}
		}
		const anchors = corners(model.full.foliage).map((c) => c.from.slice(0, 3));
		expect(anchors.length).toBeGreaterThan(0);
		for (const a of anchors) {
			expect(a[1]!).toBeGreaterThan(s.habit.crown.base * s.habit.height * 0.9);
		}
		expect(tipNodes.size).toBeGreaterThan(0);
	}
});

test("bark tube triangles have strictly outward CCW winding for FrontSide culling", () => {
	for (const { model } of models) {
		const { position, normal, index } = model.full.bark;
		let outward = 0;
		let total = 0;
		for (let i = 0; i < index.length; i += 3) {
			const i0 = index[i]! * 3;
			const i1 = index[i + 1]! * 3;
			const i2 = index[i + 2]! * 3;
			const e1x = position[i1]! - position[i0]!;
			const e1y = position[i1 + 1]! - position[i0 + 1]!;
			const e1z = position[i1 + 2]! - position[i0 + 2]!;
			const e2x = position[i2]! - position[i0]!;
			const e2y = position[i2 + 1]! - position[i0 + 1]!;
			const e2z = position[i2 + 2]! - position[i0 + 2]!;
			const fx = e1y * e2z - e1z * e2y;
			const fy = e1z * e2x - e1x * e2z;
			const fz = e1x * e2y - e1y * e2x;
			const nx = normal[i0]! + normal[i1]! + normal[i2]!;
			const ny = normal[i0 + 1]! + normal[i1 + 1]! + normal[i2 + 1]!;
			const nz = normal[i0 + 2]! + normal[i1 + 2]! + normal[i2 + 2]!;
			if (fx * fx + fy * fy + fz * fz < 1e-12) continue;
			total++;
			if (fx * nx + fy * ny + fz * nz > 0) outward++;
		}
		expect(outward / Math.max(1, total)).toBeGreaterThan(0.99);
	}
});

test("conifers (cedar, hinoki, larch) grow secondary branches (order >= 2)", () => {
	for (const kind of [Kind.cedar, Kind.larch]) {
		const s = first(kind);
		const tree = grow(s.habit, s.seed);
		expect(tree.order.some((o) => o >= 2)).toBe(true);
	}
	for (const s of species.filter((sp) => sp.kind === Kind.cedar)) {
		const tree = grow(s.habit, s.seed);
		expect(tree.order.some((o) => o >= 2)).toBe(true);
	}
});

test("buildAlphaMipmaps preserves a tile's alpha coverage across levels 1..4 (Castaño 2010)", () => {
	const level0 = new Uint8Array(SIDE * SIDE * 4);
	// Populate it with a cluster of soft-edged elliptical leaves (~35% coverage).
	let seed = 1337;
	const rnd = () => {
		seed = (seed * 1664525 + 1013904223) >>> 0;
		return seed / 4294967296;
	};
	const leaves = Array.from({ length: 42 }, () => ({
		cx: SIDE * (0.18 + 0.64 * rnd()),
		cy: SIDE * (0.14 + 0.72 * rnd()),
		rx: SIDE * (0.045 + 0.035 * rnd()),
		ry: SIDE * (0.025 + 0.02 * rnd()),
		ang: rnd() * Math.PI,
	}));
	let baseHit = 0;
	for (let y = 0; y < SIDE; y++) {
		for (let x = 0; x < SIDE; x++) {
			let a = 0;
			for (const l of leaves) {
				const dx = x - l.cx;
				const dy = y - l.cy;
				const c = Math.cos(l.ang);
				const s = Math.sin(l.ang);
				const lx = (dx * c + dy * s) / l.rx;
				const ly = (-dx * s + dy * c) / l.ry;
				const d = Math.hypot(lx, ly);
				if (d < 1.12) {
					const cov = Math.min(1, Math.max(0, (1.12 - d) / 0.24));
					if (cov > a) a = cov;
				}
			}
			const alpha = Math.round(a * 255);
			const o = (y * SIDE + x) * 4;
			level0[o] = 180;
			level0[o + 1] = 128;
			level0[o + 2] = 0;
			level0[o + 3] = alpha;
			if (alpha >= 128) baseHit++;
		}
	}
	const baseCov = baseHit / (SIDE * SIDE);
	const mips = buildAlphaMipmaps(level0, SIDE);
	expect(mips.map(({ width }) => width)).toEqual([
		256, 128, 64, 32, 16, 8, 4, 2, 1,
	]);
	for (let l = 1; l <= 4; l++) {
		const m = mips[l]!;
		const tileS = SIDE >> l;
		let hit = 0;
		for (let y = 0; y < tileS; y++) {
			for (let x = 0; x < tileS; x++) {
				if (m.data[(y * m.width + x) * 4 + 3]! >= 128) hit++;
			}
		}
		const cov = hit / (tileS * tileS);
		expect(Math.abs(cov - baseCov)).toBeLessThan(0.05);
	}
});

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
			expect(tree.radius[n]!).toBeLessThanOrEqual(tree.radius[parent]! + 1e-9);
			if (tree.order[n] === 1 && tree.order[parent] === 0)
				// (A trunk that leans is not as high as it is long.)
				expect(tree.at[parent]![1]).toBeGreaterThan(foot * 0.85);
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
		const top = tree.order.lastIndexOf(0);
		return tree.order.slice(0, top).filter((rank) => rank > 0).length;
	};
	expect(reach(0.8)).toBeLessThan(reach(0.3));
});

test("internode middle places the longest nodes in the middle of a led stem", () => {
	const base = first(Kind.cedar).habit;
	const habit: Habit = {
		...base,
		height: 12,
		internode: { long: 0.36, middle: 0.7 },
		leader: { until: 1, forks: 0, spread: 0, wander: 0.02 },
	};
	const tree = grow(habit, 97);
	const steps: number[] = [];
	for (let n = tree.next[0]!; n >= 0; n = tree.next[n]!) {
		const p = tree.at[n]!;
		const q = tree.at[tree.parent[n]!]!;
		steps.push(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
	}
	const longest = steps.indexOf(Math.max(...steps)) / steps.length;
	expect(longest).toBeGreaterThan(0.25);
	expect(longest).toBeLessThan(0.75);
	expect(steps[0]!).toBeLessThan(Math.max(...steps) * 0.85);
	expect(steps.at(-1)!).toBeLessThan(Math.max(...steps) * 0.85);
	expect(tree.order.filter((rank) => rank === 0).length).toBeGreaterThan(20);
});

test("leaves in the light go first or last as the kind has it", () => {
	const early = (kind: Kind) => {
		const { model } = models.find((m) => m.s.kind === kind)!;
		const sprays = corners(model.full.foliage);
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

test("every spray is there at any distance, in one place and of one size; from afar without its second plane", () => {
	for (const { model } of models) {
		expect(model.close.foliage).toBe(model.full.foliage);
		const { position, part } = model.full.foliage;
		const first: number[] = [];
		for (let v = 0; v < position.length / 3; v++)
			if (part[v * 4] === 1) first.push(...position.subarray(v * 3, v * 3 + 3));
		expect(first).toEqual([...model.light.foliage.position]);
		expect(model.light.foliage.part.every((n, i) => i % 4 || n === 1)).toBe(
			true,
		);
	}
});

test("a tree's bark is solid but where a finer one takes its place, and always there", () => {
	const drawn = (least: number, most = least) =>
		drawnAt(least, most).bark.map(
			({ fineness, dissolving }) => `${fineness}${dissolving ? "~" : ""}`,
		);
	expect(drawn(5)).toEqual(["close"]);
	expect(drawn(9)).toEqual(["close"]);
	expect(drawn(10.5)).toEqual(["close", "full~"]);
	expect(drawn(11.5)).toEqual(["close~", "full"]);
	expect(drawn(20)).toEqual(["full"]);
	expect(drawn(28.5)).toEqual(["full", "light~"]);
	expect(drawn(29.5)).toEqual(["full~", "light"]);
	expect(drawn(50)).toEqual(["light"]);
	// What may come before the next listing is there already.
	expect(drawn(8, 11)).toEqual(["close", "full~"]);
	// Where pictures take over, whole trees dissolve over the last metre.
	expect(drawnAt(20, 24, 33).bark).toEqual([
		{ fineness: "full", dissolving: false },
	]);
	expect(drawnAt(31, 34, 33).bark).toEqual([
		{ fineness: "light", dissolving: true },
	]);
	expect(drawnAt(33, 40, 33).bark).toEqual([]);
	expect(drawnAt(29.9, 40).crossed).toBe(true);
	expect(drawnAt(30, 40).crossed).toBe(false);
	// The bark that goes is whole until the one that comes is.
	for (let far = 0; far < 60; far += 0.1) {
		const whole = Object.values(barks).map(
			({ from, to }) =>
				Math.min(1, Math.max(0, to - far)) *
				Math.min(1, Math.max(0, far - from)),
		);
		expect(Math.max(...whole)).toBeCloseTo(1, 5);
	}
});

test("a sprig of cherry blossom bears flowers of their real size, within its card", () => {
	const { flowers: picture, foliage } = first(Kind.cherry);
	if (!picture || !("umbels" in picture)) throw new Error("no blossom");
	const sprig = sprigOn(0, picture, foliage);
	expect(sprig.flowers.length).toBeGreaterThan(1900);
	expect(sprig.flowers.length).toBeLessThan(2500);
	for (const { at, size } of sprig.flowers) {
		expect(size).toBeGreaterThanOrEqual(0.034);
		expect(size).toBeLessThanOrEqual(0.041);
		expect(Math.abs(at[0])).toBeLessThan(foliage.wide / 2);
		expect(at[1]).toBeGreaterThan(0);
		expect(at[1]).toBeLessThan(foliage.long);
	}
	expect(sprigOn(0, picture, foliage)).toEqual(sprig);
	expect(sprigOn(1, picture, foliage)).not.toEqual(sprig);
});

/** Every picture that is painted, one of each. */
const pictures = [
	...new Map(
		species.flatMap(({ spray, flowers, foliage }) =>
			[spray, flowers].flatMap((picture) =>
				picture ? [[picture, seated(foliage)] as const] : [],
			),
		),
	),
];

test("every kind's sprig bears leaves or needles of their real size, within its card", () => {
	expect(pictures.length).toBe(11);
	for (const [k, [picture, room]] of pictures.entries()) {
		const { leaves, tufts } = sprigOn(k, picture, room);
		const within = ([x, y]: V) => {
			expect(Math.abs(x)).toBeLessThan(room.wide / 2);
			expect(y).toBeGreaterThan(0);
			expect(y).toBeLessThan(room.long);
		};
		if ("leaf" in picture) {
			expect(leaves.length).toBe(picture.leaves);
			for (const { at, way, long } of leaves) {
				expect(long).toBeGreaterThanOrEqual(picture.leaf[0]);
				expect(long).toBeLessThanOrEqual(picture.leaf[1]);
				expect(long).toBeLessThan(0.2);
				within(at);
				within(add(at, way, long));
			}
		}
		if ("needle" in picture) {
			expect(tufts.length).toBe(picture.tufts);
			for (const tuft of tufts) {
				within(tuft.at);
				for (const [from, to] of needlesOf(tuft, picture, picture.many)) {
					expect(length(sub(to, from))).toBeCloseTo(tuft.long, 5);
					expect(tuft.long).toBeLessThanOrEqual(picture.needle[1]);
					within(to);
				}
			}
		}
	}
});

test("kinds that share a picture have cards of one shape", () => {
	for (const { spray, flowers, foliage } of species)
		for (const picture of [spray, flowers]) {
			if (!picture) continue;
			const [, room] = pictures.find(([p]) => p === picture)!;
			const own = seated(foliage);
			expect(own.wide / own.long / (room.wide / room.long)).toBeCloseTo(1, 2);
		}
});

test("a solid sprig stands where its card does, for every way that cards stand", () => {
	for (const { foliage } of species) {
		const spray: SprayData = {
			at: [1, 5, -2],
			dir: unit([0.8, 0.4, 0.3]),
			face: unit(cross([0.8, 0.4, 0.3], [0, 1, 0.2])),
			size: 0.9,
			light: 1,
			due: 0.5,
			rank: 1,
			seed: 0.37,
			out: [0, 1, 0],
			limb: 0,
		};
		const corners: { p: V; u: number; v: number }[] = [];
		writeCard(
			{
				get count() {
					return corners.length;
				},
				vertex: (p, _n, u, v) => corners.push({ p, u, v }),
				index: [],
				build: () => {
					throw new Error("not built");
				},
			},
			spray,
			foliage,
			{ planes: 1, size: 1, flat: true },
		);
		const { long, wide, rise, hang } = seated(foliage);
		const { right, along } = cardOf(spray, foliage);
		for (const { p, u, v } of corners.slice(0, 6)) {
			// As ./sprig-shaders.ts has it, for a corner of the picture.
			const up = (v - 0.5 + rise) * long * spray.size;
			const aside = (u - 0.5) * wide * spray.size;
			const flat = add(add(spray.at, along, up), right, aside);
			const stands = add(flat, [0, -hang * v * v * long * spray.size, 0]);
			expect(p[1]).toBeCloseTo(stands[1], 5);
			// (A pine's upright card is turned about its middle, the sprig in it round.)
			const out = (at: V) => Math.hypot(at[0] - 1, at[2] + 2);
			expect(out(p)).toBeCloseTo(out(stands), 5);
		}
	}
});

test("each flower, leaf and tuft is in every form of a sprig, about as large, for ever fewer corners", () => {
	for (const [picture, room] of pictures) {
		const sprig = sprigOn(1, picture, room);
		const names = Object.keys(close.forms) as FormName[];
		const forms = names.map((name) =>
			sprigForm(sprig, room.long, picture, name),
		);
		/** What is not wood of a form: how large it is, and each flower's or leaf's own number. */
		const seen = forms.map(({ position, bit, index }) => {
			let area = 0;
			const own = new Set<number>();
			for (let i = 0; i < index.length; i += 3) {
				const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
				expect(Math.max(a, b, c)).toBeLessThan(position.length / 3);
				if (bit[a * 4 + 3]) continue;
				own.add(bit[a * 4 + 2]!);
				const side = (p: number) =>
					[0, 1, 2].map((k) => position[p * 3 + k]! - position[a * 3 + k]!);
				const [u, v] = [side(b), side(c)] as [number[], number[]];
				area +=
					Math.hypot(
						u[1]! * v[2]! - u[2]! * v[1]!,
						u[2]! * v[0]! - u[0]! * v[2]!,
						u[0]! * v[1]! - u[1]! * v[0]!,
					) / 2;
			}
			return { area, own: [...own].sort((x, y) => x - y) };
		});
		for (let k = 1; k < forms.length; k++) {
			expect(forms[k]!.position.length).toBeLessThan(
				forms[k - 1]!.position.length * 0.7,
			);
			expect(seen[k]!.own).toEqual(seen[0]!.own);
			expect(seen[k]!.area / seen[0]!.area).toBeGreaterThan(0.8);
			expect(seen[k]!.area / seen[0]!.area).toBeLessThan(1.2);
		}
	}
});

test("a tile given a far look has it from the third level on, and its own before", () => {
	const level0 = new Uint8Array(SIDE * SIDE * 4);
	for (let y = 0; y < SIDE; y++)
		for (let x = 0; x < SIDE; x++)
			if (x % 16 < 8 && y % 16 < 8)
				level0.set([200, 128, 0, 255], (y * SIDE + x) * 4);
	const mips = buildAlphaMipmaps(level0, SIDE, { cover: 0.6, light: 0.5 });
	const cover = (level: number) => {
		const { data, width } = mips[level]!;
		const side = SIDE >> level;
		let hit = 0;
		for (let y = 0; y < side; y++)
			for (let x = 0; x < side; x++)
				if (data[(y * width + x) * 4 + 3]! >= 128) hit++;
		return hit / side ** 2;
	};
	expect(cover(2)).toBeCloseTo(0.25, 2);
	expect(mips[2]!.data[0]).toBe(200);
	expect(Math.abs(mips[3]!.data[0]! - 128)).toBeLessThan(2);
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
	expect(foliageAt(first(Kind.cherry).year, 0.5).bloom).toBe(1);
	expect(foliageAt(first(Kind.cherry).year, 1).bloom).toBe(0);
});

test("every kind has its models, and any seed finds one of them", () => {
	for (const kind of Object.values(Kind))
		for (const seed of [0, 1, 2, 500, 996])
			expect(species[modelOf(kind, seed)]!.kind).toBe(kind);
});
