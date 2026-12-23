import { BoxGeometry, SphereGeometry, type BufferGeometry } from "three";
import { expect, test } from "bun:test";
import { cubesOf, type Cubes, type Surface } from "../cubes";

/** A surface of one colour that hangs on one bone; `shift`: how far it goes with shape number 7. */
function surface(
	geometry: BufferGeometry,
	light: number,
	{ bone = 0, rare = false, shift = 0 } = {},
): Surface {
	const { position } = geometry.attributes;
	const count = position!.count;
	return {
		places: new Float32Array(position!.array),
		colours: new Float32Array(count * 3).fill(light),
		bones: Uint16Array.from({ length: count * 4 }, (_, i) =>
			i % 4 ? 0 : bone,
		),
		weights: Float32Array.from({ length: count * 4 }, (_, i) => +!(i % 4)),
		index: Uint32Array.from(geometry.index!.array),
		shifts: new Map(
			shift ? [[7, new Float32Array(count * 3).fill(shift)]] : [],
		),
		rare,
		alive: false,
	};
}
/** From one place to another. */
const box = (from: readonly number[], to: readonly number[]) =>
	new BoxGeometry(
		...(to.map((v, i) => v - from[i]!) as [number, number, number]),
	).translate(
		...(to.map((v, i) => (v + from[i]!) / 2) as [number, number, number]),
	);
const cornersOf = ({ count }: Cubes) =>
	Array.from({ length: count }, (_, i) => i);
const placeOf = ({ places }: Cubes, i: number) =>
	places.slice(3 * i, 3 * i + 3).map((v) => Math.round(v));
const colourOf = ({ colours }: Cubes, i: number) => colours[4 * i]!;

test("only the outside of a figure is built, each cube of one colour", () => {
	const cubes = cubesOf(
		[surface(box([0.1, 0.1, 0.1], [3.9, 3.9, 3.9]), 0.5)],
		1,
	);
	// Four by four on each of six sides, four corners to each.
	expect(cubes.count).toBe(6 * 16 * 4);
	expect(cubes.index.length).toBe(6 * 16 * 6);
	const ball = cubesOf(
		[
			surface(new SphereGeometry(6, 40, 40), 0.1),
			surface(new SphereGeometry(6.2, 40, 40, 0, 7, 0, 1), 0.9),
		],
		1,
	);
	const known = new Map<string, number>();
	for (const i of cornersOf(ball)) {
		const middle = ball.middles.slice(3 * i, 3 * i + 3).join();
		const colour = colourOf(ball, i);
		expect(known.get(middle) ?? colour).toBe(colour);
		known.set(middle, colour);
	}
	expect(new Set(known.values()).size).toBe(2);
});

test("both halves of a face are alike: a border of cubes lies in the middle", () => {
	const cubes = cubesOf(
		[surface(box([-2.7, 0.1, 0.1], [2.7, 1.9, 1.9]), 0.5)],
		1,
	);
	const across = cornersOf(cubes).map((i) => placeOf(cubes, i)[0]!);
	expect([Math.min(...across), Math.max(...across)]).toEqual([-3, 3]);
});

test("what moves with other bones is cubes of its own, and what moves alike hangs together", () => {
	const halves = (bone: number) =>
		cubesOf(
			[
				surface(box([0.1, 0.1, 0.1], [2.1, 1.9, 1.9]), 0.5),
				surface(box([1.9, 0.1, 0.1], [3.9, 1.9, 1.9]), 0.5, { bone }),
			],
			1,
		);
	const one = halves(0);
	expect(one.count).toBe((2 * 4 + 4 * 8) * 4);
	const two = halves(1);
	expect(two.count).toBeGreaterThan(one.count);
	for (const i of cornersOf(two))
		expect(Array.from(two.weights.slice(4 * i, 4 * i + 4))).toEqual([
			1, 0, 0, 0,
		]);
	expect(new Set(cornersOf(two).map((i) => two.bones[4 * i]))).toEqual(
		new Set([0, 1]),
	);
});

test("a hem keeps its colour, though there is more cloth in its cubes", () => {
	const light = (rare: boolean) => {
		const cubes = cubesOf(
			[
				surface(box([0.1, 0.1, 0.1], [9.9, 9.9, 9.9]), 0.02, { rare }),
				surface(box([0.05, 0.3, 0.05], [9.95, 0.6, 9.95]), 0.9, { rare }),
			],
			1,
		);
		return cornersOf(cubes).filter((i) => colourOf(cubes, i) > 128).length;
	};
	expect(light(false)).toBe(0);
	// All round it, a cube high.
	expect(light(true)).toBeGreaterThanOrEqual(4 * 10 * 4);
});

test("shapes that move the cloth move its cubes, and lesser ones none", () => {
	const shaped = (shift: number) =>
		cubesOf([surface(box([0.1, 0.1, 0.1], [2.9, 2.9, 2.9]), 0.5, { shift })], 1)
			.shifts;
	expect(shaped(0.1).size).toBe(0);
	expect([...shaped(2).keys()]).toEqual([7]);
	for (const by of shaped(2).get(7)!) expect(by).toBeCloseTo(2, 4);
});
