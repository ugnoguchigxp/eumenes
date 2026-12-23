import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, Vector3, type BufferGeometry } from "three";
import { expect, test } from "bun:test";
import { Stuff, readProp } from "../src/parts/megacity/load";

/** Width, height and depth of each (scripts/steamtown/make.ts); a wall prop hangs from its back on. */
const things = {
	barrel: { size: [0.62, 0.88, 0.62] },
	chest: { size: [0.8, 0.55, 0.6] },
	topiary: { size: [0.75, 1.55, 0.75] },
	trough: { size: [1.3, 0.7, 0.5] },
	bench: { size: [1.6, 0.85, 0.62] },
	cafetable: { size: [0.65, 0.74, 0.65] },
	cafechair: { size: [0.42, 0.88, 0.46] },
	hydrant: { size: [0.45, 1.25, 0.5] },
	postbox: { size: [0.5, 1.55, 0.5] },
	pump: { size: [0.55, 1.5, 0.9] },
	balustrade: { size: [2.0, 1.0, 0.32] },
	entrance: { size: [1.0, 2.3, 0.14] },
	mooring: { size: [1.6, 2.6, 8.0] },
};
type Name = keyof typeof things;
const names = Object.keys(things) as Name[];
const walls: Name[] = ["entrance", "mooring"];

const bytesOf = (name: Name) =>
	new Uint8Array(
		readFileSync(
			join(import.meta.dirname, `../src/parts/steamtown/assets/${name}.glb`),
		),
	).buffer;
const values = (shape: BufferGeometry, attribute: string) => [
	...shape.getAttribute(attribute)!.array,
];
const boxOf = (shape: BufferGeometry) =>
	new Box3().setFromBufferAttribute(shape.getAttribute("position") as never);

test.each(names)(
	"%s is small, whole and as large as it is to be",
	async (name) => {
		const bytes = bytesOf(name);
		expect(bytes.byteLength).toBeLessThanOrEqual(40_000);
		const { near, mid, far } = await readProp(name, bytes);
		for (const shape of [near, mid, far]) {
			for (const attribute of ["position", "normal", "aPaint", "aLook"])
				expect(values(shape, attribute).every(Number.isFinite)).toBe(true);
			// (Asked for all of them at once: there are very many.)
			expect(
				values(shape, "aPaint").every((v) => v >= -0.001 && v <= 1.001),
			).toBe(true);
			// The town has no sheet of pictures.
			const look = shape.getAttribute("aLook");
			const made = new Set(
				Array.from({ length: look.count }, (_, i) => Math.floor(look.getX(i))),
			);
			expect(made.has(Stuff.picture)).toBe(false);
			const box = boxOf(shape);
			expect(Math.abs(box.min.y)).toBeLessThanOrEqual(0.03);
			if (walls.includes(name)) {
				expect(box.min.z).toBeGreaterThanOrEqual(-0.02);
				expect(box.min.z).toBeLessThanOrEqual(0.06);
			}
		}
		const box = boxOf(near);
		const over = box.getSize(new Vector3()).toArray();
		for (const [k, wanted] of things[name].size.entries())
			expect(Math.abs(over[k]! - wanted)).toBeLessThanOrEqual(
				Math.max(0.05, wanted * 0.05),
			);
		const middle = box.getCenter(new Vector3());
		expect(Math.abs(middle.x)).toBeLessThanOrEqual(0.03);
		if (!walls.includes(name))
			expect(Math.abs(middle.z)).toBeLessThanOrEqual(0.04);
		const corners = (shape: BufferGeometry) => shape.getIndex()!.count;
		expect(corners(mid)).toBeLessThan(corners(near) * 0.4);
		expect(corners(far)).toBeLessThan(corners(mid) * 0.5);
		for (const shape of [near, mid, far]) shape.dispose();
	},
);

test("lengths of balustrade meet end to end at every distance", async () => {
	const shapes = await readProp("balustrade", bytesOf("balustrade"));
	for (const shape of Object.values(shapes)) {
		const position = shape.getAttribute("position");
		const at = (end: number) =>
			new Set(
				Array.from({ length: position.count }, (_, i) => i)
					.filter((i) => Math.abs(position.getX(i) - end) < 2e-3)
					.map(
						(i) =>
							`${position.getY(i).toFixed(2)} ${position.getZ(i).toFixed(2)}`,
					),
			);
		const [first, last] = [at(-1), at(1)];
		expect(first.size).toBeGreaterThan(0);
		expect([...first].sort()).toEqual([...last].sort());
		shape.dispose();
	}
});
