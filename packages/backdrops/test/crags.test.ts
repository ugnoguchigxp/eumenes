import { expect, test } from "bun:test";
import {
	columns,
	crag,
	limb,
	stack,
	wall,
	whole,
	type Crag,
	type Foot,
} from "../src/parts/crags/shape";
import {
	archRing,
	beam,
	block,
	chain,
	frameAt,
	rope,
	tube,
	turned,
	works,
} from "../src/parts/works/shape";

const breaks = { block: [2.4, 1.6], push: 0.8, step: 0.3, seed: 5 } as const;
const feet: Foot[] = Array.from({ length: 9 }, (_, i) => ({
	x: i * 2,
	z: 0.4 * Math.sin(i),
	low: 0,
	high: 5 + (i % 3),
}));

type Shape = Pick<Crag, "position" | "normal" | "index">;
/** How many triangles face the other way than their corners' normals say, of how many. */
function reversed({ position, normal, index }: Shape) {
	let wrong = 0;
	let count = 0;
	const at = (list: number[], v: number) => list.slice(v * 3, v * 3 + 3);
	for (let i = 0; i < index.length; i += 3) {
		const corners = [0, 1, 2].map((k) => index[i + k]!);
		const [a, b, c] = corners.map((v) => at(position, v)) as number[][];
		const [p, q] = [b!, c!].map((to) => to.map((v, k) => v - a![k]!));
		const n = [0, 1, 2].map((k) => {
			const [u, v] = [(k + 1) % 3, (k + 2) % 3];
			return p![u]! * q![v]! - p![v]! * q![u]!;
		});
		const area = Math.hypot(...n);
		if (area < 1e-7) continue;
		count++;
		const told = corners.map((v) => at(normal, v));
		const along = [0, 1, 2].reduce(
			(sum, k) => sum + (n[k]! / area) * told.reduce((s, t) => s + t[k]!, 0),
			0,
		);
		if (along < -0.3) wrong++;
	}
	return { wrong, count };
}

test("a rock face looks to the left of one who goes along it, or with `flip` to the right", () => {
	for (const flip of [false, true]) {
		const out = crag();
		whole(wall(out, feet, { ...breaks, lean: 0.1 }, flip));
		const { wrong, count } = reversed(out);
		expect(count).toBeGreaterThan(1000);
		expect(wrong / count).toBeLessThan(0.002);
		// (Gone along towards +x the left is −z.)
		let towards = 0;
		for (let i = 2; i < out.normal.length; i += 3) towards += out.normal[i]!;
		expect(Math.sign(towards)).toBe(flip ? 1 : -1);
		for (let i = 0; i < out.normal.length; i += 3)
			expect(Math.hypot(...out.normal.slice(i, i + 3))).toBeCloseTo(1, 4);
	}
});

test("rocks that stand alone, arches of rock and columns show their outsides", () => {
	const shapes: [string, (out: Crag) => void][] = [
		[
			"stack",
			(out) =>
				whole(stack(out, { x: 0, z: 0, low: -1, high: 6, wide: 2.4 }, breaks)),
		],
		[
			"limb",
			(out) =>
				whole(
					limb(
						out,
						[
							[[-4, 0, 0], 1.4],
							[[0, 4, 0], 1.1],
							[[4, 0, 0], 1.4],
						],
						breaks,
					),
				),
		],
		["columns", (out) => columns(out, feet, { wide: 0.5, deep: 2, seed: 3 })],
	];
	for (const [name, build] of shapes) {
		const out = crag();
		build(out);
		const { wrong, count } = reversed(out);
		expect(count, name).toBeGreaterThan(100);
		expect(wrong / count, name).toBeLessThan(0.01);
	}
});

test("what people once built shows its outsides too", () => {
	const out = works();
	const frame = frameAt([0, 0, 0], 0.7);
	const of = { stuff: "stone" } as const;
	beam(out, [0, 1, 0], [3, 1.2, 1], [0.2, 0.3], { stuff: "plank" });
	block(out, frame, [0, 0.5, 0], [1, 1, 0.6], of);
	tube(
		out,
		[
			[[0, 0, 0], 0.2],
			[[0.3, 2, 0], 0.1],
		],
		{ stuff: "bark" },
	);
	rope(out, [0, 1, 0], [2, 1, 0], 0.2, 0.02, { stuff: "rope" });
	chain(out, [0, 1, 0], [1, 1, 0], 0.1);
	turned(
		out,
		[0, 0, 0],
		[
			[0.3, 0],
			[0.2, 0.6],
			[0.01, 0.6],
		],
		of,
	);
	archRing(
		out,
		frame,
		{
			middle: 0,
			spring: 1,
			radius: 2,
			deep: 0.4,
			from: -0.5,
			to: 0.5,
			wedges: 11,
		},
		of,
		() => 0.5,
	);
	const { wrong, count } = reversed(out);
	expect(count).toBeGreaterThan(200);
	expect(wrong).toBe(0);
});
