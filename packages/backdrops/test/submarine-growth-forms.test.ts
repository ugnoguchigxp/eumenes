import { Vector3 } from "three";
import { expect, test, vi } from "bun:test";
import { creatures } from "../src/parts/creatures/kinds";
import { bakePoses } from "../src/parts/creatures/poses";
import {
	tuftColours,
	tuftGeometry,
} from "../src/themes/submarine/growth/cards";
import { rockGeometries } from "../src/themes/submarine/growth/forms";
import {
	modelledShapeNames,
	tuftForms,
	type RockShape,
	type StoneShape,
	type TuftForm,
} from "../src/themes/submarine/growth/kinds";
import { loadModelled } from "../src/themes/submarine/growth/modelled";
import { outcropHeight } from "../src/themes/submarine/growth/outcrop";
import {
	breadthOf,
	layerOf,
	places,
} from "../src/themes/submarine/growth/pictures";
import {
	boxOf,
	coralMeans,
	modelledBoxes,
	sizeAcross,
} from "../src/themes/submarine/growth/sizes";
import { cornersIn, creatureOf } from "./creature-files";

vi.mock("../src/parts/creatures/load", async (original) => ({
	...(await original<typeof import("../src/parts/creatures/load")>()),
	tryCreature: async <T>(
		id: Parameters<typeof creatureOf>[0],
		make: (creature: Awaited<ReturnType<typeof creatureOf>>) => T,
	) => (id === missing ? undefined : make(await creatureOf(id))),
}));
const missing = "starfish";

/** The most triangles each shape made here may have: the stones of the sea floor have their own. */
const MOST: Record<Exclude<RockShape, StoneShape>, number> = {
	mound: 1200,
	stack: 900,
	lump: 48,
	chimney: 900,
};
const own = Object.keys(MOST) as (keyof typeof MOST)[];

const shapes = rockGeometries();

test("every shape keeps to its triangles, stands on the floor in the unit box, with unit normals", () => {
	for (const name of own) {
		const geometry = shapes[name];
		const position = geometry.getAttribute("position");
		const normal = geometry.getAttribute("normal");
		expect(geometry.getIndex()!.count / 3, name).toBeLessThanOrEqual(
			MOST[name],
		);
		expect(normal.count, name).toBe(position.count);
		let low = Infinity;
		let high = -Infinity;
		let wide = 0;
		let off = 0;
		for (let i = 0; i < position.count; i++) {
			const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
			low = Math.min(low, y);
			high = Math.max(high, y);
			wide = Math.max(wide, Math.abs(x), Math.abs(z));
			const long = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
			off = Math.max(
				off,
				Math.abs(long - 1),
				Number.isFinite(x + y + z) ? 0 : 1,
			);
		}
		expect(off, name).toBeLessThan(1e-4);
		expect(low, name).toBeCloseTo(0, 6);
		expect(high, name).toBeCloseTo(1, 6);
		expect(wide, name).toBeLessThanOrEqual(0.5 + 1e-6);
		expect(wide, name).toBeGreaterThan(0.4);
	}
});

test("every corner says how much darker or paler than its part it is", () => {
	for (const name of own) {
		const shade = shapes[name].getAttribute("aShade");
		expect([shade.itemSize, shade.count], name).toEqual([
			3,
			shapes[name].getAttribute("position").count,
		]);
		expect(
			shade.array.every((v) => v >= -1 && v <= 1),
			name,
		).toBe(true);
	}
});

test("the same shapes are made every time, and each has its proportions", () => {
	const again = rockGeometries();
	for (const name of own) {
		for (const attribute of ["position", "normal", "aShade"])
			expect(again[name].getAttribute(attribute).array, name).toEqual(
				shapes[name].getAttribute(attribute).array,
			);
		const [, height, depth] = sizeAcross(name);
		expect(height > 0 && depth > 0, name).toBe(true);
	}
});

test("what is planted by outcropHeight sits on the outcrop that is drawn", () => {
	for (const name of ["mound", "stack"] as const) {
		const position = shapes[name].getAttribute("position");
		const index = shapes[name].getIndex()!;
		let worst = 0;
		for (let f = 0; f < index.count; f += 3) {
			const corners = [0, 1, 2].map((k) => {
				const i = index.getX(f + k);
				return [position.getX(i), position.getY(i), position.getZ(i)] as const;
			});
			const mean = [0, 1, 2].map(
				(k) => (corners[0]![k]! + corners[1]![k]! + corners[2]![k]!) / 3,
			);
			for (const [x, y, z] of [...corners, mean])
				worst = Math.max(worst, Math.abs(outcropHeight(name, x!, z!) - y!));
		}
		expect(worst, name).toBeLessThan(0.01);
		expect(outcropHeight(name, 0.49, 0.49)).toBe(0);
	}
});

test("each tuft's cards keep to their triangles and hold what the shader reads", () => {
	const most: Record<TuftForm, number> = {
		blades: 12,
		turf: 12,
		ribbon: 16,
		whips: 12,
		pen: 8,
		kelp: 240,
		kelpFar: 96,
	};
	for (const form of tuftForms) {
		const geometry = tuftGeometry(form);
		const position = geometry.getAttribute("position");
		const card = geometry.getAttribute("aCard");
		expect(geometry.getIndex()!.count / 3, form).toBeLessThanOrEqual(
			most[form],
		);
		expect([position.itemSize, card.itemSize, card.count]).toEqual([
			3,
			4,
			position.count,
		]);
		expect(card.array.every(Number.isFinite), form).toBe(true);
		// The picture's u, the place up the spine and the picture's v.
		expect(
			position.array.every((v) => v >= 0 && v <= 1),
			form,
		).toBe(true);
	}
	// A kelp keeps its colours when the far one takes its place.
	expect(tuftColours.kelpFar).toEqual(tuftColours.kelp);
});

test("each picture of the soft growth is a place of its own in the file, and its form is as broad", () => {
	const all = Object.entries(places);
	for (const [form, [left, top, right, bottom]] of all) {
		expect(left >= 0 && top >= 0 && right <= 1024 && bottom <= 512, form).toBe(
			true,
		);
		expect(right - left > 100 && bottom - top > 100, form).toBe(true);
		for (const [other, [l, t, r, b]] of all)
			// Room between them, or one would run into the other.
			if (other !== form)
				expect(
					left >= r + 4 || l >= right + 4 || top >= b + 4 || t >= bottom + 4,
					`${form} ${other}`,
				).toBe(true);
	}
	for (const form of tuftForms)
		expect(layerOf[form], form).toBe(
			Object.keys(places).indexOf(form === "kelpFar" ? "kelp" : form),
		);
	const card = tuftGeometry("blades").getAttribute("aCard");
	expect(Math.max(...Array.from(card.array)) * 2).toBeCloseTo(
		Math.max(breadthOf("blades"), 2 * 0.35 + (4 / 3) * Math.PI),
		1,
	);
});

test("the boxes and the mean colours told of the modelled shapes are those of their files", async () => {
	for (const shape of modelledShapeNames) {
		const { near, far, rig, colours } = await creatureOf(shape);
		const position = near.getAttribute("position");
		// What has bones is as large as the first pose of its motion on the spot makes it.
		const { clips } = creatures[shape];
		const motion = clips.includes("idle") ? "idle" : clips[0]!;
		const corners = rig
			? cornersIn(near, bakePoses(rig, [motion]), 0)
			: Array.from({ length: position.count }, (_, i) =>
					new Vector3().fromBufferAttribute(position, i),
				);
		const reach = [0, 0, 0];
		for (const corner of corners)
			corner.toArray().forEach((v, k) => {
				reach[k] = Math.max(reach[k]!, Math.abs(v) * (k === 1 ? 1 : 2));
			});
		modelledBoxes[shape].forEach((span, k) =>
			expect(Math.abs(span - reach[k]!), `${shape} ${k}`).toBeLessThan(0.02),
		);
		// In the proportions of the file however large it is put down.
		const [wide, high, deep] = boxOf(shape, 3);
		expect(Math.max(wide, deep), shape).toBeCloseTo(3, 6);
		expect(high / wide, shape).toBeCloseTo(
			modelledBoxes[shape][1] / modelledBoxes[shape][0],
			6,
		);
		expect(Boolean(far), shape).toBe(creatures[shape].far > 0);
		const mean = coralMeans[shape];
		expect(Boolean(mean), shape).toBe(shape.startsWith("coral-"));
		const colour = near.getAttribute("color");
		expect(Boolean(colour), shape).toBe(!colours);
		if (!mean || !colour) continue;
		// By how much of the shape each colour covers.
		const index = near.getIndex()!;
		const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
		const sum = [0, 0, 0];
		let area = 0;
		for (let f = 0; f < index.count; f += 3) {
			const at = [0, 1, 2].map((k) => index.getX(f + k));
			[a, b, c].forEach((v, k) => v.fromBufferAttribute(position, at[k]!));
			const face = b.sub(a).cross(c.sub(a)).length();
			area += face;
			for (const i of at)
				for (let k = 0; k < 3; k++)
					sum[k]! += (face * colour.getComponent(i, k)) / 3;
		}
		mean.forEach((v, k) =>
			expect(Math.abs(v - sum[k]! / area), `${shape} ${k}`).toBeLessThan(0.01),
		);
	}
}, 30_000);

test("all that was modelled is made ready, what moves with its poses; a file amiss leaves out its shape alone", async () => {
	const ready = await loadModelled({} as never);
	expect(Object.keys(ready).toSorted()).toEqual(
		modelledShapeNames.filter((shape) => shape !== missing).toSorted(),
	);
	for (const [shape, { material, shadow }] of Object.entries(ready)) {
		const { clips } = creatures[shape as keyof typeof creatures];
		for (const { defines } of [material, shadow])
			expect("MOVES" in defines, shape).toBe(clips.length > 0);
	}
	for (const modelled of Object.values(ready)) modelled.dispose();
}, 30_000);
