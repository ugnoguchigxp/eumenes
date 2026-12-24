import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	Box3,
	BufferGeometry,
	Float32BufferAttribute,
	Vector3,
	type ShaderMaterial,
	type Vector2,
} from "three";
import { expect, test } from "bun:test";
import {
	PUT_EVERY,
	propNames,
	type Block,
	type PropName,
	type PropPlace,
} from "../src/parts/megacity/kinds";
import { Stuff, readProp, type PropShapes } from "../src/parts/megacity/load";
import { drawnOnto } from "../src/parts/megacity/morph";
import { createSceneProps } from "../src/parts/megacity/props";

const bytesOf = (name: PropName) =>
	new Uint8Array(
		readFileSync(
			join(import.meta.dirname, `../src/parts/megacity/assets/${name}.glb`),
		),
	).buffer;
/** Metres across, up and out from the wall that each may take up. */
const room: Record<PropName, [number, number, number]> = {
	cooler: [1.3, 1.1, 0.8],
	pod: [3, 3, 1.8],
	lamp: [0.5, 5.6, 2.2],
	vending: [1.2, 2, 1],
	stall: [3.8, 3.1, 2.4],
	bin: [0.9, 1.3, 0.8],
	pipes: [1.4, 3.6, 0.6],
	cables: [3.6, 1.2, 0.5],
	stool: [0.45, 0.75, 0.45],
	table: [0.7, 0.95, 0.7],
	crate: [0.7, 0.4, 0.8],
	produce: [0.7, 0.4, 0.8],
	bollard: [0.3, 1.1, 0.3],
	cabinet: [1.1, 1.8, 0.55],
	rail: [2.2, 1.2, 0.25],
	planter: [1.9, 1.1, 0.85],
	potted: [0.85, 1.1, 0.85],
	cargo: [1.2, 1.3, 1],
	door: [1.1, 2.3, 0.2],
	sconce: [1.2, 0.3, 0.4],
	meter: [0.3, 0.5, 0.2],
};

test.each(propNames)(
	"%s is small, whole and as large as it is to be",
	async (name) => {
		const bytes = bytesOf(name);
		expect(bytes.byteLength).toBeLessThanOrEqual(40_000);
		const { near, mid, far } = await readProp(name, bytes);
		for (const shape of [near, mid, far]) {
			const values = (attribute: string) => [
				...shape.getAttribute(attribute)!.array,
			];
			for (const attribute of ["position", "normal", "aPaint", "aLook"])
				expect(values(attribute).every(Number.isFinite)).toBe(true);
			// (Asked for all of them at once: there are a hundred thousand.)
			const within = (list: number[], most: number) =>
				list.every((value) => value >= -0.001 && value <= most);
			expect(within(values("aPaint"), 1.001)).toBe(true);
			// What it is made of, and after the point how much it shines; then three shares.
			const look = values("aLook");
			const made = look.filter((_, i) => i % 4 === 0);
			const shares = look.filter((_, i) => i % 4 !== 0);
			expect(within(made, Object.keys(Stuff).length)).toBe(true);
			expect(within(shares, 1.001)).toBe(true);
			const size = new Box3().setFromArray(values("position"));
			const [x, y, z] = [0, 1, 2].map(
				(i) => size.max.getComponent(i) - size.min.getComponent(i),
			);
			expect(x).toBeLessThanOrEqual(room[name][0]);
			expect(y).toBeLessThanOrEqual(room[name][1]);
			expect(z).toBeLessThanOrEqual(room[name][2]);
		}
		const corners = (shape: BufferGeometry) => shape.getIndex()!.count;
		expect(corners(mid)).toBeLessThan(corners(near) * 0.4);
		expect(corners(far)).toBeLessThan(corners(mid) * 0.5);
		for (const shape of [near, mid, far]) shape.dispose();
	},
);

const placed = (name: PropName, s: number): PropPlace => ({
	name,
	at: [s, 0, 4],
	turn: 0,
	size: [1, 1, 1],
	tint: [0.5, 0.5, 0.5],
	seed: 1,
	s,
	u: 4,
});
test("things are put out near, further off and far, and go with the scene", async () => {
	const shapes = Object.fromEntries(
		await Promise.all(
			propNames.map(async (name) => [
				name,
				await readProp(name, bytesOf(name)),
			]),
		),
	) as PropShapes;
	const props = createSceneProps(shapes, {});
	const block = (index: number, ...at: number[]) =>
		({
			index,
			origin: [0, 0],
			props: at.map((s) => placed("bin", s)),
		}) as unknown as Block;
	props.put([block(0, 3, 12, 30), block(6, 150)], 0, [0, 0]);
	const drawn = () =>
		props.meshes.map(
			({ geometry }) =>
				(geometry as BufferGeometry & { instanceCount: number }).instanceCount,
		);
	const at = propNames.indexOf("bin") * 3;
	expect(drawn().slice(at, at + 3)).toEqual([2, 1, 1]);
	expect(drawn().reduce((sum, n) => sum + n)).toBe(4);
	// What is behind is plain sooner.
	props.put([block(0, 3, 12, 30)], 22, [0, 0]);
	expect(drawn().slice(at, at + 3)).toEqual([1, 1, 1]);
	// Whatever is drawn plainer has wholly turned into that shape before, however long ago that was chosen.
	for (const distance of [0, 1]) {
		const { x, y } = props.looks[distance]!.uniforms.uMorph!.value as Vector2;
		expect(x).toBeLessThan(y);
		props.put([block(0, 100 + y + PUT_EVERY)], 100, [0, 0]);
		expect(drawn().slice(at, at + 3)[distance]).toBe(1);
		if (distance)
			expect(x).toBeGreaterThan(
				(props.looks[0]!.uniforms.uMorph!.value as Vector2).y,
			);
	}
	let gone = 0;
	const materials = new Set(props.meshes.map(({ material }) => material));
	for (const { geometry } of props.meshes)
		geometry.addEventListener("dispose", () => gone++);
	for (const material of materials)
		(material as ShaderMaterial).addEventListener("dispose", () => gone++);
	props.dispose();
	expect(gone).toBe(props.meshes.length + materials.size);
});

test("a corner goes to the nearest place that faces its way and is of its stuff", () => {
	const quads = (all: { z: number; facing: 1 | -1; stuff: number }[]) => {
		const shape = new BufferGeometry();
		const flat = (values: (one: (typeof all)[number]) => number[], n: number) =>
			new Float32BufferAttribute(all.flatMap(values), n);
		const each = (values: number[]) => [0, 1, 2, 3].flatMap(() => values);
		shape.setAttribute(
			"position",
			flat(({ z }) => [0, 0, z, 1, 0, z, 1, 1, z, 0, 1, z], 3),
		);
		shape.setAttribute(
			"normal",
			flat(({ facing }) => each([0, 0, facing]), 3),
		);
		shape.setAttribute(
			"aPaint",
			flat(() => each([1, 1, 1, 0]), 4),
		);
		shape.setAttribute(
			"aLook",
			flat(({ stuff }) => each([stuff, 0, 0, 0]), 4),
		);
		shape.setIndex(
			all.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)),
		);
		return shape;
	};
	const to = quads([
		{ z: 0.02, facing: 1, stuff: 1 },
		{ z: -0.02, facing: -1, stuff: 1 },
		{ z: 0.05, facing: 1, stuff: 2 },
	]);
	for (const [facing, stuff, z] of [
		[1, 1, 0.02],
		[-1, 1, -0.02],
		[1, 2, 0.05],
	] as const) {
		// (By place alone it would be nearer to another one of them.)
		const from = quads([{ z: z > 0.03 ? 0.03 : -z / 4, facing, stuff }]);
		drawnOnto(from, to);
		for (let i = 0; i < 4; i++) {
			expect(from.getAttribute("aPositionTo").getZ(i)).toBeCloseTo(z);
			expect(from.getAttribute("aNormalTo").getZ(i)).toBeCloseTo(facing);
			expect(from.getAttribute("aLookTo").getX(i)).toBe(stuff);
		}
	}
});

test("each corner of a finer shape has its place close by on the plainer one, and seldom one that faces away", async () => {
	for (const name of propNames) {
		const { near, mid, far } = await readProp(name, bytesOf(name));
		for (const [from, to] of [
			[near, mid],
			[mid, far],
		] as const) {
			from.computeBoundingBox();
			const wide = from.boundingBox!.getSize(new Vector3()).length();
			const [place, onto, normal, facing] = (
				["position", "aPositionTo", "normal", "aNormalTo"] as const
			).map((attribute) => from.getAttribute(attribute));
			let [far_, away] = [0, 0];
			for (let i = 0; i < place!.count; i++) {
				const [p, q] = [place!, onto!].map((attribute) =>
					new Vector3().fromBufferAttribute(attribute, i),
				);
				far_ += p!.distanceTo(q!) / wide;
				const [n, m] = [normal!, facing!].map((attribute) =>
					new Vector3().fromBufferAttribute(attribute, i).normalize(),
				);
				if (n!.dot(m!) < 0) away++;
			}
			expect(far_ / place!.count).toBeLessThan(from === near ? 0.02 : 0.06);
			expect(away / place!.count).toBeLessThan(from === near ? 0.05 : 0.3);
			expect(from.getAttribute("aLookTo").count).toBe(place!.count);
			expect(to.getAttribute("position").count).toBeGreaterThan(0);
		}
		expect(far.getAttribute("aPositionTo")).toBe(far.getAttribute("position"));
	}
});
