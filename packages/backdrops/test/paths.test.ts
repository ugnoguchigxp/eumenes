import { expect, test } from "bun:test";
import { pathFragment } from "../src/parts/paths/glsl";
import {
	countryRoad,
	footpath,
	pavings,
	type Paving,
	type PathShape,
	type RoadShape,
} from "../src/parts/paths/kinds";
import { createBed, FOLD, layPath, pathThrough } from "../src/parts/paths/lay";
import {
	bedOf,
	edgeOf,
	footpathSection,
	Line,
	Part,
	roadSection,
	surfaceAt,
	type Section,
} from "../src/parts/paths/section";
import { walkShadowMap } from "../src/themes/walk/shadows";

const kinds = Object.keys(pavings) as Paving[];
const winding = pathThrough([
	[-30, 0, 8],
	[-5, 1, -3],
	[20, 2, 4],
	[60, 0, -10],
]);
const roads: RoadShape[] = [
	countryRoad,
	{ ...countryRoad, left: "pavement" },
	{ ...countryRoad, left: "verge", right: "ditch" },
	{ ...countryRoad, half: 4.2, pavement: 3, left: "pavement", right: "verge" },
];
const sections: [string, PathShape, Section][] = [
	...roads.flatMap((shape): [string, PathShape, Section][] =>
		[false, true].map((lidded) => [
			`road, ${shape.left} and ${shape.right}, ${lidded ? "lidded" : "open"}`,
			shape,
			roadSection(shape, { bank: 0.04, lidded }),
		]),
	),
	...kinds.map((kind): [string, PathShape, Section] => [
		`footpath of ${kind}`,
		footpath(kind),
		footpathSection(footpath(kind)),
	]),
];

test.each(sections)(
	"%s: the bands join from the left edge to the right, down into the ground at either end",
	(_, shape, { bands }) => {
		bands.slice(1).forEach(({ from }, i) => {
			const before = bands[i]!.to;
			expect(from.u).toBeCloseTo(before.u, 6);
			expect(Math.abs(from.lift - before.lift)).toBeLessThan(0.11);
		});
		for (const { from, to } of bands)
			expect(to.u).toBeGreaterThanOrEqual(from.u);
		for (const [corner, side] of [
			[bands[0]!.from, -1],
			[bands.at(-1)!.to, 1],
		] as const) {
			expect(corner.u * side).toBeGreaterThan(edgeOf(shape, side));
			expect(corner.lift).toBeLessThan(-bedOf(shape, side).verge);
		}
	},
);

test("a road's pavements stand up on their kerbs, and one walks on what is drawn", () => {
	for (const shape of roads)
		for (const side of [-1, 1] as const) {
			const paved = (side > 0 ? shape.right : shape.left) === "pavement";
			const bands = roadSection(shape, { bank: 0.03 }).bands.filter(
				({ part, from }) => part === Part.pavement && from.u * side > 0,
			);
			expect(bands.length > 0).toBe(paved);
			if (!paved) continue;
			const middle = side * (shape.half + shape.apron + shape.pavement / 2);
			const drawn = (bands[0]!.from.lift + bands[0]!.to.lift) / 2;
			expect(surfaceAt(shape, middle, 0.03)).toBeCloseTo(drawn, 2);
			expect(drawn - surfaceAt(shape, side * shape.half, 0.03)).toBeGreaterThan(
				0.1,
			);
		}
});

test("what is laid is whole: every face to the sky or square to the path, its distances small however far on", () => {
	const far = winding.map((p) => ({ ...p, s: p.s + 5 * FOLD + 40 }));
	for (const [, shape, section] of sections) {
		const laid = layPath(far, () => section, [100, -50]);
		const corners = section.bands.length * far.length * 2;
		expect(laid.position.length).toBe(corners * 3);
		expect(laid.index.length).toBe(section.bands.length * (far.length - 1) * 6);
		expect(laid.position.every(Number.isFinite)).toBe(true);
		for (let i = 0; i < corners; i++) {
			const [x, y, z] = laid.normal.subarray(i * 3, i * 3 + 3);
			// (Under its lids a ditch has walls of no height: they have no face.)
			const { from, to } = section.bands[Math.floor(i / (far.length * 2))]!;
			const flat = from.u === to.u && from.lift === to.lift;
			expect(Math.hypot(x!, y!, z!)).toBeCloseTo(flat ? 0 : 1, 4);
			expect(y!).toBeGreaterThan(-1e-6);
			expect(Math.abs(laid.road[i * 4]!)).toBeLessThan(
				Math.max(edgeOf(shape, 1), edgeOf(shape, -1)) + 1,
			);
			expect(laid.road[i * 4 + 1]!).toBeLessThan(200);
			expect(laid.road[i * 4 + 3]).toBe(pavings[section.paving].id);
		}
		// Counted from the origin it was given.
		expect(Math.abs(laid.position[0]! + 100 - far[0]!.x)).toBeLessThan(
			edgeOf(shape, -1) + 1,
		);
	}
});

test("the centre line is told by two numbers", () => {
	const told = [Line.broken, Line.white, Line.yellow].map((line) => {
		const { road, edge } = layPath(winding, () =>
			roadSection(countryRoad, { line }),
		);
		return [road[2], edge[3]];
	});
	expect(told).toEqual([
		[0, 0],
		[1, 0],
		[1, 1],
	]);
});

test("the shader's patterns all repeat whole in a fold", () => {
	// Metres of a lid, a grated lid, a grate, a dash, a crack, a patch, a block, a row of stones.
	for (const period of [0.6, 4.8, 20, 10, 13, 7, 0.2, 0.35, 2, 1]) {
		const times = FOLD / period;
		expect(Math.abs(times - Math.round(times))).toBeLessThan(1e-6);
	}
});

test("a middle line goes through its places in even steps, headed the way it goes", () => {
	const places = [
		[-30, 0, 8],
		[-5, 1, -3],
		[20, 2, 4],
		[60, 0, -10],
	];
	for (const [x, , z] of places)
		expect(
			Math.min(...winding.map((p) => Math.hypot(p.x - x!, p.z - z!))),
		).toBeLessThan(0.6);
	winding.slice(1).forEach((p, i) => {
		const before = winding[i]!;
		expect(Math.hypot(p.x - before.x, p.z - before.z)).toBeCloseTo(1, 1);
		expect(p.s - before.s).toBeCloseTo(1, 1);
		const way = Math.atan2(p.z - before.z, p.x - before.x);
		expect(Math.cos(way - p.heading)).toBeGreaterThan(0.97);
	});
});

test("the ground keeps clear under a path, meets it at its edges and is itself again further off", () => {
	const natural = (x: number, z: number) => 0.4 * Math.sin(x * 0.3 + z * 0.2);
	for (const shape of [footpath("earth"), footpath("stones"), ...roads]) {
		const bed = createBed(winding, shape);
		const p = winding[40]!;
		const at = (u: number) => {
			const [x, z] = [
				p.x - Math.sin(p.heading) * u,
				p.z + Math.cos(p.heading) * u,
			];
			return { x, z, y: bed.ground(x, z, natural(x, z)) };
		};
		for (let u = -edgeOf(shape, -1); u <= edgeOf(shape, 1); u += 0.1)
			expect(at(u).y).toBeLessThan(p.y + surfaceAt(shape, u) - 0.1);
		for (const side of [-1, 1] as const) {
			const out = at(side * (edgeOf(shape, side) + 0.45));
			expect(out.y - p.y).toBeCloseTo(-bedOf(shape, side).verge, 1);
			const near = bed.nearest(out.x, out.z);
			expect(near.side).toBe(side);
			expect(near.away).toBeCloseTo(edgeOf(shape, side) + 0.45, 1);
			expect(near.s).toBeCloseTo(p.s, 0);
		}
		expect(bed.ground(0, 60, natural(0, 60))).toBeCloseTo(natural(0, 60), 9);
	}
});

test("past a path's ends the ground comes up again, with no hole left", () => {
	for (const shape of [footpath("earth"), countryRoad]) {
		const bed = createBed(winding, shape);
		for (const [p, way] of [
			[winding[0]!, -1],
			[winding.at(-1)!, 1],
		] as const) {
			const at = (on: number) =>
				bed.ground(
					p.x + Math.cos(p.heading) * way * on,
					p.z + Math.sin(p.heading) * way * on,
					0.3,
				);
			const { verge, tuck } = bedOf(shape, 1);
			expect(at(0.4)).toBeCloseTo(p.y - verge, 2);
			expect(at(0.1)).toBeGreaterThan(p.y - verge - tuck);
			expect(at(6)).toBeCloseTo(0.3, 6);
		}
	}
});

test("a path does not change its edges on the way", () => {
	expect(() =>
		layPath(winding, ({ s }) =>
			footpathSection(footpath(s < 20 ? "stones" : "earth")),
		),
	).toThrow("cannot change its edges");
	const wide = (paving: Paving) => footpathSection(footpath(paving, 2));
	const { road } = layPath(winding, ({ s }) =>
		wide(s < 20 ? "stones" : "tiles"),
	);
	expect(new Set(road.filter((_, i) => i % 4 === 3)).size).toBe(2);
});

test("only the pavings asked for are in the shader", () => {
	const of = (shape: PathShape, laid: Paving[]) =>
		pathFragment({
			shape,
			pavings: laid,
			beside: "vec3 pathside(vec2 p, float pixel) { return vec3(0.3); }",
			shadow: walkShadowMap,
		});
	for (const kind of kinds) {
		const source = of(footpath(kind), [kind]);
		for (const other of kinds)
			expect(source.includes(`${other}Paving(`)).toBe(other === kind);
		expect(source).not.toContain("carriageway(");
	}
	// In whatever order they are asked for, the numbers tell them apart in turn.
	const both = of(countryRoad, ["tiles", "asphalt"]);
	expect(both).toMatch(/vPaving < 0\.5\) here = asphaltPaving/);
	expect(both).toMatch(/else here = tilesPaving/);
	expect(both).not.toContain("stonesPaving(");
});
