import { expect, test } from "bun:test";
import { drawMark } from "../src/parts/marks";

/** The dots of one mark, each its place and radius; anything but dots would throw. */
function dotsOf(roll: number) {
	const dots: [x: number, y: number, r: number][] = [];
	const g = {
		beginPath() {},
		moveTo() {},
		arc: (x: number, y: number, r: number) => dots.push([x, y, r]),
		fill() {},
	};
	drawMark(g as unknown as CanvasRenderingContext2D, 0, 0, 1, roll, "#fff");
	return dots;
}

test("a mark is of loose dots within its square, with none of its four columns empty", () => {
	const seen = new Set<string>();
	for (let k = 0; k < 500; k++) {
		const dots = dotsOf(k / 500);
		expect(new Set(dots.map(([x]) => x)).size).toBe(4);
		for (const [i, [x, y, r]] of dots.entries()) {
			expect(Math.max(Math.abs(x), Math.abs(y)) + r).toBeLessThan(0.5);
			// Dots that touched would make a stroke.
			for (const [ox, oy] of dots.slice(i + 1))
				expect(Math.hypot(x - ox, y - oy)).toBeGreaterThan(2 * r);
		}
		seen.add(JSON.stringify(dots));
	}
	expect(seen.size).toBeGreaterThan(450);
});
