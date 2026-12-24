import { DataUtils } from "three";
import { expect, test } from "bun:test";
import { buildBlock } from "../src/parts/megacity/block";
import {
	BLOCK,
	Kind,
	LAP,
	LOOP,
	STRIDE,
	Shop,
	Sign,
	districts,
	sections,
	wallAt,
	type Block,
	type PropName,
	type Road,
} from "../src/parts/megacity/kinds";
import {
	GLOW_HIGH,
	GLOW_HIGH_TEXELS,
	GLOW_WIDE_TEXELS,
} from "../src/parts/megacity/light-glsl";
import { createStrip } from "../src/parts/megacity/strip";
import { createStreet } from "../src/themes/walk/street";

/** Metres each of the three ways is built for. */
const FAR = 1440;
/** Metres from the middle that nothing may stand in, below this height. */
const CLEAR = 1.2;
const HEAD = 2.2;
const sizes: Record<string, [number, number, number]> = {
	cooler: [1.1, 0.95, 0.55],
	pod: [2.6, 2.5, 1.3],
	// Only its post comes down to where one walks.
	lamp: [0.4, 5.4, 0.4],
	vending: [1, 1.83, 0.55],
	stall: [3.2, 2.7, 1.7],
	bin: [0.7, 1.05, 0.6],
	pipes: [1.2, 3.4, 0.4],
	cables: [3.2, 0.9, 0.25],
	stool: [0.39, 0.66, 0.39],
	table: [0.62, 0.86, 0.62],
	crate: [0.62, 0.34, 0.7],
	produce: [0.62, 0.36, 0.7],
	bollard: [0.27, 0.95, 0.27],
	cabinet: [0.95, 1.72, 0.48],
	rail: [2.08, 1.08, 0.18],
	planter: [1.75, 0.98, 0.76],
	potted: [0.72, 0.92, 0.78],
	cargo: [1.05, 1.16, 0.85],
	door: [1, 2.15, 0.13],
	sconce: [1.1, 0.2, 0.29],
	meter: [0.25, 0.42, 0.16],
};
/** What stands about its middle; all else stands from its back on. */
const centred: ReadonlySet<string> = new Set([
	"lamp",
	"stool",
	"table",
	"crate",
	"produce",
	"bollard",
	"rail",
	"planter",
	"potted",
	"cargo",
]);

const cities = [1, 1007, 54330].map((seed) => {
	const road = createStreet(seed);
	const blocks = Array.from({ length: FAR / BLOCK }, (_, i) =>
		buildBlock(road, i, false),
	);
	return { seed, road, blocks };
});
const rows = (values: number[]) =>
	Array.from({ length: values.length / STRIDE }, (_, i) =>
		values.slice(i * STRIDE, (i + 1) * STRIDE),
	);
const everything = (b: Block) => [
	...rows(b.boxes),
	...rows(b.rounds),
	...rows(b.signs),
	...rows(b.shops),
];
/**
 * Metres from the way to a rectangle on the ground about (x, z), for what stands between `low` and
 * `high`: `ax` is the way its width runs, and it reaches from `back` to `front` across that.
 */
function reach(
	road: Road,
	s: number,
	[x, z]: readonly [number, number],
	ax: readonly [number, number],
	width: number,
	[back, front]: readonly [number, number],
	[low, high]: readonly [number, number],
) {
	let closest = Infinity;
	const around = width / 2 + 6;
	for (let at = Math.max(0, s - around); at <= s + around; at += 0.25) {
		const p = road.at(at);
		if (high < p.y + 0.05 || low > p.y + HEAD) continue;
		const [dx, dz] = [p.x - x, p.z - z];
		const along = dx * ax[0] + dz * ax[1];
		const across = -dx * ax[1] + dz * ax[0];
		closest = Math.min(
			closest,
			Math.hypot(
				Math.max(0, Math.abs(along) - width / 2),
				Math.max(0, back - across, across - front),
			),
		);
	}
	return closest;
}

test("the same seed is the same city, whenever a block is made", () => {
	for (const { seed, blocks } of cities)
		for (const i of [57, 3, 30])
			expect(buildBlock(createStreet(seed), i, false)).toEqual(blocks[i]!);
	expect(cities[0]!.blocks[10]!.boxes).not.toEqual(
		cities[1]!.blocks[10]!.boxes,
	);
});

test("the lists are whole, in range and within their shares", () => {
	const kinds = new Set<number>(Object.values(Kind));
	const signs = new Set<number>(Object.values(Sign));
	const shops = new Set<number>(Object.values(Shop));
	const wrong: string[] = [];
	const must = (held: boolean, what: string) => {
		if (!held) wrong.push(what);
	};
	let full = 0;
	for (const { seed, blocks } of cities)
		for (const block of blocks) {
			const where = `seed ${seed} block ${block.index}`;
			for (const list of [
				block.boxes,
				block.rounds,
				block.signs,
				block.shops,
			]) {
				must(list.length % STRIDE === 0, `${where}: a broken list`);
				must(list.every(Number.isFinite), `${where}: not a number`);
			}
			for (const row of everything(block)) {
				must(row[12]! >= 0 && row[12]! < LAP, `${where}: s ${row[12]}`);
				must(row[11]! < 1000, `${where}: seed ${row[11]}`);
			}
			for (const row of rows(block.boxes).concat(rows(block.rounds)))
				must(kinds.has(row[7]!), `${where}: kind ${row[7]}`);
			for (const row of rows(block.signs)) {
				must(row[7] === Kind.sign || row[7] === Kind.paint, `${where}: board`);
				must(signs.has(row[15]!), `${where}: sign ${row[15]}`);
			}
			for (const row of rows(block.shops)) {
				must(shops.has(row[7]!), `${where}: shop ${row[7]}`);
				must(row[4]! >= 3 && row[4]! <= 9, `${where}: a shop ${row[4]} wide`);
			}
			for (const foot of block.feet) {
				must(
					[...foot.at, foot.turn, ...foot.size, ...foot.tint].every(
						Number.isFinite,
					),
					`${where}: a foot nowhere`,
				);
				must(foot.s >= 0 && foot.s < LAP, `${where}: a foot at ${foot.s}`);
			}
			must(block.feet.length <= 40, `${where}: ${block.feet.length} feet`);
			const made = everything(block).length;
			// (One block in a thousand has more than 450, none of 50,000 more than 530.)
			must(made <= 530, `${where}: ${made} boxes`);
			if (made > 450) full++;
			must(block.props.length <= 120, `${where}: ${block.props.length} props`);
			must(block.vents.length <= 4, `${where}: ${block.vents.length} vents`);
			for (const p of block.props) {
				must(
					[...p.at, p.turn, ...p.size].every(Number.isFinite),
					`${where}: a ${p.name} nowhere`,
				);
				// (A fence is as long as the bend makes it.)
				const [low, high] =
					p.name === "pod" || p.name === "rail" ? [0.59, 1.53] : [0.84, 1.21];
				must(
					p.size.every((v) => v > low && v < high),
					`${where}: a ${p.name} of size ${p.size}`,
				);
			}
		}
	expect(full).toBeLessThan(3);
	expect(wrong).toEqual([]);
});

test("a lap of the road later, s is counted from nought again", () => {
	const road = createStreet(2);
	const block = buildBlock(road, LAP / BLOCK + 2, false);
	for (const row of everything(block)) {
		expect(row[12]!).toBeGreaterThan(30);
		expect(row[12]!).toBeLessThan(90);
	}
});

test("houses keep off the road and meet one another", () => {
	let closest = Infinity;
	let gap = 0;
	for (const { road, blocks } of cities)
		for (const side of [-1, 1]) {
			const fronts = blocks
				.flatMap((b) => b.fronts)
				.filter((f) => f.side === side)
				.sort((a, b) => a.from - b.from);
			let before: { to: number; u: number; end: readonly number[] } | undefined;
			for (const f of fronts) {
				const middle = (f.from + f.to) / 2;
				const p = road.at(middle);
				const [c, t] = [Math.cos(p.heading), Math.sin(p.heading)];
				/** A place `x` metres of `s` from the middle, bent as ./box-glsl bends it. */
				const face = (x: number) => {
					const a = f.bend * x;
					const lx = f.bend ? Math.sin(a) / f.bend - f.u * Math.sin(a) : x;
					const lz = f.bend
						? (1 - Math.cos(a)) / f.bend + f.u * Math.cos(a)
						: f.u;
					return [p.x + c * lx - t * lz, p.z + t * lx + c * lz] as const;
				};
				const half = f.width / 2 / (1 - f.bend * f.u);
				for (const x of [-half, -half / 2, 0, half / 2, half]) {
					const [wx, wz] = face(x);
					for (let s = middle + x - 3; s <= middle + x + 3; s += 0.5) {
						const q = road.at(Math.max(0, s));
						closest = Math.min(closest, Math.hypot(q.x - wx, q.z - wz));
					}
				}
				const [start, end] = [face(-half), face(half)];
				if (before) {
					gap = Math.max(gap, Math.abs(f.from - before.to));
					// Along the road only: their faces may stand further out or in.
					const { heading } = road.at(f.from);
					gap = Math.max(
						gap,
						Math.abs(
							(start[0] - before.end[0]!) * Math.cos(heading) +
								(start[1] - before.end[1]!) * Math.sin(heading),
						),
					);
				}
				before = { to: f.to, u: f.u, end };
			}
		}
	expect(closest).toBeGreaterThan(2.4);
	expect(gap).toBeLessThan(0.3);
});

test("a bent house's body covers its plot and no more", () => {
	let bent = 0;
	let alone = 0;
	for (const { road, blocks } of cities)
		for (const block of blocks)
			for (const f of block.fronts) {
				if (!f.bend) continue;
				bent++;
				const middle = (f.from + f.to) / 2;
				const body = rows(block.boxes).find(
					(b) =>
						b[7] === Kind.wall &&
						// The whole body, not a piece beside an alley nor the tier above it.
						Math.abs(b[1]! - (road.at(middle).y - 4)) < 0.01 &&
						b[5]! > 20 &&
						b[16] === f.bend &&
						Math.sign(b[13]!) === f.side &&
						Math.abs(b[12]! - middle) < 0.01,
				);
				// (One with an alley through it stands in pieces.)
				if (!body) continue;
				alone++;
				const span = body[4]! / (1 - f.bend * body[13]!);
				expect(Math.abs(span - (f.to - f.from))).toBeLessThan(0.1);
			}
	expect(bent).toBeGreaterThan(50);
	expect(alone / bent).toBeGreaterThan(0.6);
});

test("no part stands in another: a machine in an air conditioner, a cabinet in a door", () => {
	/** What hangs behind the others on purpose. */
	const flat = new Set<string>(["pipes", "cables", "rail", "lamp", "pod"]);
	const pairs = new Map<string, string[]>();
	const streets = [
		...cities,
		...districts.map((only) => {
			const road = createStreet(9, only);
			const blocks = Array.from({ length: 30 }, (_, i) =>
				buildBlock(road, i, false),
			);
			return { seed: 9, road, blocks };
		}),
	];
	for (const { seed, road, blocks } of streets) {
		const all = blocks.flatMap(({ origin, props }) =>
			props
				.filter(({ name }) => !flat.has(name))
				.map((p) => {
					const [wide, high, deep] = sizes[p.name]!.map(
						(v, i) => v * p.size[i]!,
					) as [number, number, number];
					const [c, t] = [Math.cos(p.turn), Math.sin(p.turn)];
					// What hangs on the wall right behind a machine looks grown together with it.
					const behind = p.name === "vending" ? 0.55 : 0;
					const off = centred.has(p.name) ? 0 : (deep - behind) / 2;
					return {
						name: p.name,
						s: p.s,
						x: origin[0] + p.at[0] + t * off,
						y: p.at[1],
						z: origin[1] + p.at[2] + c * off,
						half: [wide / 2, (deep + behind) / 2] as const,
						high,
						c,
						t,
					};
				}),
		);
		for (const [i, a] of all.entries())
			for (const b of all.slice(i + 1)) {
				const [dx, dz] = [b.x - a.x, b.z - a.z];
				if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
				if (Math.min(a.y + a.high, b.y + b.high) - Math.max(a.y, b.y) < 0.06)
					continue;
				// (They stand along the same wall: what one is turned against the other hardly counts.)
				if (
					Math.abs(
						Math.cos(
							2 * Math.atan2(a.t * b.c - a.c * b.t, a.c * b.c + a.t * b.t),
						),
					) < 0.9
				)
					continue;
				const along = Math.abs(dx * a.c - dz * a.t);
				const across = Math.abs(dx * a.t + dz * a.c);
				if (
					along > a.half[0] + b.half[0] - 0.05 ||
					across > a.half[1] + b.half[1] - 0.04
				)
					continue;
				const pair = [a.name, b.name].sort().join(" in ");
				// (Stools stand under a stall's own counter.)
				if (pair === "stall in stool") continue;
				const where = `seed ${seed} ${road.at(a.s).district} s ${a.s.toFixed(1)}`;
				pairs.set(pair, [...(pairs.get(pair) ?? []), where]);
			}
	}
	expect(
		[...pairs].map(([pair, at]) => `${pair}: ${at.length}, ${at[0]}`).sort(),
	).toEqual([]);
});

test("nothing stands where one walks", () => {
	let props = 0;
	let closest = Infinity;
	let what = "";
	const found = (near: number, name: string) => {
		if (near >= closest) return;
		closest = near;
		what = name;
	};
	for (const { road, blocks } of cities)
		for (const block of blocks) {
			const [ox, oz] = block.origin;
			const s0 = block.index * BLOCK;
			// The numbers' `s` is less whole laps.
			const here = (s: number) => s + Math.round((s0 - s) / LAP) * LAP;
			for (const b of everything(block)) {
				const [x, y, z, heading] = b as [number, number, number, number];
				const [width, height, depth] = [b[4]!, b[5]!, b[6]!];
				const [s, u, bend] = [here(b[12]!), b[13]!, b[16]!];
				// What lies flat on the ground is walked over.
				if (height < 0.05) continue;
				const rise = (Math.abs(b[14]!) * width) / 2;
				const level = road.at(s).y;
				if (y - rise > level + HEAD + 2 || y + height + rise < level) continue;
				const name = `seed ${road.seed} kind ${b[7]} at ${s.toFixed(0)}, ${u.toFixed(1)}`;
				// Bent along the road, it keeps its distance all the way.
				if (bend) {
					found(Math.abs(u) - depth / 2, name);
					continue;
				}
				const yaw = heading + b[18]!;
				found(
					reach(
						road,
						s,
						[ox + x, oz + z],
						[Math.cos(yaw), Math.sin(yaw)],
						width,
						[-depth / 2, depth / 2],
						[y - rise, y + height + rise],
					),
					name,
				);
			}
			for (const p of block.props) {
				props++;
				const [x, y, z] = p.at;
				const [width, height, depth] = sizes[p.name]!.map(
					(v, i) => v * p.size[i]!,
				) as [number, number, number];
				found(
					reach(
						road,
						here(p.s),
						[ox + x, oz + z],
						// Its front looks to (sin turn, cos turn), and its width runs across that.
						[-Math.cos(p.turn), Math.sin(p.turn)],
						width,
						centred.has(p.name) ? [-depth / 2, depth / 2] : [0, depth],
						[y, y + height],
					),
					`seed ${road.seed} ${p.name} at ${p.s.toFixed(0)}, ${p.u.toFixed(1)}`,
				);
			}
		}
	expect(closest, what).toBeGreaterThan(CLEAR);
	expect(props).toBeGreaterThan(1000);
});

test("far off, the walls, shops and boards are those of near by", () => {
	const kept = (values: number[], kind?: number) =>
		rows(values).filter((r) => kind === undefined || r[7] === kind);
	for (const { road, blocks } of cities)
		for (const near of blocks) {
			const far = buildBlock(road, near.index, true);
			expect(far.shops).toEqual(near.shops);
			expect(kept(far.signs)).toEqual(kept(near.signs, Kind.sign));
			expect(kept(far.boxes, Kind.wall)).toEqual(kept(near.boxes, Kind.wall));
			expect(
				kept(far.boxes).every(({ 7: kind }) =>
					[Kind.wall, Kind.pod, Kind.tunnel, Kind.glass].some(
						(one) => one === kind,
					),
				),
			).toBe(true);
			expect(far.covers).toEqual(near.covers);
			expect(far.fronts).toEqual(near.fronts);
			expect([far.rounds, far.props, far.vents, far.feet]).toEqual([
				[],
				[],
				[],
				[],
			]);
		}
});

/** Whether a shop is one that the walk leads past. */
function onTheWalk(road: Road, row: number[]) {
	const s = row[12]!;
	const { district, open, y } = road.at(s);
	const wall = wallAt(district, open, row[13]! < 0 ? -1 : 1);
	return Math.abs(row[1]! - y) < 0.5 && Math.abs(row[13]!) < wall + 2;
}
test("along a side no three shops of a kind come in a row", () => {
	let shops = 0;
	for (const { road, blocks } of cities)
		for (const side of [-1, 1]) {
			const list = blocks
				.flatMap((b) => rows(b.shops))
				// (Not those of the floors above, nor one at the other end of a lane.)
				.filter((r) => Math.sign(r[13]!) === side && onTheWalk(road, r))
				.sort((a, b) => a[12]! - b[12]!);
			shops += list.length;
			const districts = road
				.stretches(0, FAR + BLOCK)
				.filter((g) => g.begins)
				.map((g) => g.from);
			const of = (s: number) => districts.filter((from) => from <= s).length;
			const three = list.filter((c, i) => {
				const [a, b] = [list[i - 2], list[i - 1]];
				return (
					a && b && a[7] === c[7] && b[7] === c[7] && of(a[12]!) === of(c[12]!)
				);
			});
			expect(three).toEqual([]);
		}
	expect(shops).toBeGreaterThan(500);
});

test("gates keep all rain off, walks and high roads most of it", () => {
	for (const { road, blocks } of cities) {
		const covers = blocks.flatMap((b) => b.covers);
		const roofed = (s: number) => sections[road.at(s).district].roof;
		for (const seg of road.stretches(30, FAR - 30).filter((g) => g.begins)) {
			// (A hall's roof is no gate's: test/megacity-halls.test.ts.)
			if (roofed(seg.from + 1) || roofed(seg.from - 1)) continue;
			expect(covers).toContainEqual({
				from: seg.from - 1.6,
				to: seg.from + 1.6,
				share: 1,
			});
		}
		for (const c of covers) {
			expect([0.7, 1]).toContain(c.share);
			expect(c.to).toBeGreaterThan(c.from);
		}
	}
});

test("what shines or roofs the road over a block's end is written on both sides of it", () => {
	const road = createStreet(7);
	const strip = createStrip();
	const { image } = strip.uniforms.uGlowLeft.value;
	const blocks: Block[] = [];
	let over = 0;
	// One after another: none knows of the next, which may reach back over it.
	for (let i = 0; i < 20; i++) {
		blocks[i] = buildBlock(road, i, false);
		strip.write(road, blocks[i]!, i ? [blocks[i - 1]!] : []);
	}
	const until = 20 * BLOCK;
	for (const block of blocks) {
		const end = (block.index + 1) * BLOCK;
		for (const c of block.covers) {
			if (c.from < end - BLOCK || c.to > end) over++;
			for (let s = Math.max(0, Math.ceil(c.from)); s < c.to && s < until; s++)
				expect(strip.coveredAt(s)).toBeGreaterThanOrEqual(c.share - 1e-6);
		}
		for (const g of block.glows) {
			if (g.side > 0) continue;
			const j = Math.floor(
				(((g.low + g.high) / 2) * GLOW_HIGH_TEXELS) / GLOW_HIGH,
			);
			for (const s of [g.from, g.to - 0.01]) {
				if (s < 0 || s >= until) continue;
				const i = Math.floor((s * GLOW_WIDE_TEXELS) / LOOP);
				const red = image.data![(j * GLOW_WIDE_TEXELS + i) * 4]!;
				expect(DataUtils.fromHalfFloat(red)).toBeGreaterThan(
					g.colour[0] * 0.99,
				);
			}
		}
	}
	expect(over).toBeGreaterThan(0);
	strip.dispose();
});

test("a market has a walk overhead every 21 m, wherever its blocks end", () => {
	const road = createStreet(1, "market");
	const walks = Array.from({ length: 80 }, (_, i) => buildBlock(road, i, false))
		.flatMap((b) => b.covers)
		.map((c) => Math.round((c.from + c.to) / 2))
		.filter((s) => s % 21 === 0);
	const missing = [];
	for (const seg of road.stretches(0, 80 * BLOCK))
		for (let s = Math.ceil((seg.from + 5) / 21) * 21; s < seg.to; s += 21)
			if (s < 80 * BLOCK && !walks.includes(s)) missing.push(s);
	expect(missing).toEqual([]);
	expect(walks.length).toBeGreaterThan(70);
});

test("a market is crowded: stalls, posts, machines, roofs and steam", () => {
	const road = createStreet(1, "market");
	const blocks = Array.from({ length: 30 }, (_, i) =>
		buildBlock(road, i, false),
	);
	const props = blocks.flatMap((b) => b.props);
	const count = (name: PropName) => props.filter((p) => p.name === name).length;
	// 720 m of two sides: a stall to every 12 to 18 m, less the bends too short to take one.
	expect(count("stall")).toBeGreaterThan(30);
	expect(count("stall")).toBeLessThan(100);
	for (const name of ["vending", "bin", "pipes", "cables", "cooler"] as const)
		expect(count(name)).toBeGreaterThan(5);
	expect(blocks.flatMap((b) => b.vents).length).toBeGreaterThan(30);
	for (const block of blocks)
		expect(everything(block).length).toBeLessThanOrEqual(450);
	// A roof's chords cross the whole street, high up.
	const chords = blocks
		.flatMap((b) => rows(b.boxes))
		.filter((b) => b[7] === Kind.metal && b[6]! > 12);
	expect(chords.length).toBeGreaterThan(10);
});

test("no side of a market stays dark for long", () => {
	const road = createStreet(9, "market");
	const blocks = Array.from({ length: 40 }, (_, i) =>
		buildBlock(road, i, false),
	);
	const high = (b: number[]) => b[1]! - road.at(b[12]!).y;
	const boards = blocks
		.flatMap((b) => rows(b.signs))
		.filter((b) => b[7] === Kind.sign && high(b) < 4.5);
	const lamps = blocks
		.flatMap((b) => rows(b.boxes))
		.filter((b) => b[7] === Kind.lamp && b[4]! >= 0.5 && high(b) < 4.5);
	const lit = [
		...blocks.flatMap((b) => rows(b.shops)),
		...boards,
		...lamps,
	].map((b) => [b[12]!, b[13]!]);
	for (const block of blocks)
		for (const p of block.props)
			if (
				p.name === "stall" ||
				p.name === "vending" ||
				(p.name === "sconce" && p.at[1] - road.at(p.s).y < 4.5)
			)
				lit.push([p.s, p.u]);
	for (const side of [-1, 1]) {
		const places = lit
			.filter(([, u]) => Math.sign(u!) === side)
			.map(([s]) => s!)
			.sort((a, b) => a - b);
		let widest = 0;
		for (let i = 1; i < places.length; i++) {
			const [a, b] = [places[i - 1]!, places[i]!];
			// Metres along the wall: longer than the road's on the outside of a bend.
			const stretch = 1 - road.at((a + b) / 2).bend * side * 5.4;
			widest = Math.max(widest, (b - a) * stretch);
		}
		expect(widest).toBeLessThan(12);
	}
});

test("the deep stores all come, each where there is room for one and in a street that has them", () => {
	const deep = new Map<number, number>();
	for (const { road, blocks } of cities)
		for (const row of blocks.flatMap((b) => rows(b.shops))) {
			const kind = row[7]!;
			// (Flag 2: the board over one, which is drawn as a shop of its kind.)
			if (kind < Shop.convenience || row[17]! > 1.5) continue;
			deep.set(kind, (deep.get(kind) ?? 0) + 1);
			expect(row[4]).toBeGreaterThanOrEqual(5.6);
			if (kind === Shop.boutique)
				expect(["avenue", "neon", "arcade", "station"]).toContain(
					road.at(row[12]!).district,
				);
		}
	for (const kind of [
		Shop.convenience,
		Shop.boutique,
		Shop.cafe,
		Shop.drugstore,
	])
		expect(deep.get(kind) ?? 0).toBeGreaterThan(10);
});
