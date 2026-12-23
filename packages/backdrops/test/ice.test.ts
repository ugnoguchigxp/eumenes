import { beforeAll, describe, expect, it } from "bun:test";
import { TILE, noise } from "../src/parts/noise";
import {
	heightAt,
	setMassif,
	stock,
	unseen,
} from "../src/themes/flight/ground";
import { iceDepth } from "../src/themes/flight/ice";
import { ICE_HIGH, PATCH, icePatch } from "../src/themes/flight/ice-mesh";

/** A patch's corners as [x, z, height, depth in the ice], x and z in the world from its corner. */
const cornersOf = (points: Float32Array) =>
	Array.from({ length: points.length / 4 }, (_, i) =>
		Array.from(points.subarray(i * 4, i * 4 + 4)),
	) as [number, number, number, number][];

const depthAt = (x: number, z: number) => {
	const tx = Math.floor(x / TILE);
	const tz = Math.floor(z / TILE);
	return iceDepth((m) => noise(x - tx * TILE, z - tz * TILE, tx, tz, m));
};

describe("the glaciers", () => {
	beforeAll(() => {
		// Flat land under the water: only the ice's own shape is looked at.
		stock.forEach((_, i) => setMassif(i, new Float32Array(512 * 512)));
	});
	const places = Array.from({ length: 24 }, (_, i) => [i * 7 - 60, i * 5 - 40]);

	it("end in an upright wall that reaches into the water", () => {
		let walls = 0;
		for (const [ix, iz] of places) {
			const corners = cornersOf(icePatch(ix!, iz!, 24));
			for (const [x, z, y, into] of corners) {
				expect(y).toBeLessThan(ICE_HIGH);
				if (y >= 0) continue;
				// The wall's foot stands right below its rim, at the edge of the ice.
				expect(into).toBe(0);
				const rim = corners.find((c) => c[0] === x && c[1] === z && c[2] > 0);
				expect(rim![2]).toBeGreaterThan(30);
				walls++;
			}
		}
		expect(walls).toBeGreaterThan(100);
	});

	it("lie where the flight takes them to be", () => {
		for (const [ix, iz] of places)
			for (const [x, z, y, into] of cornersOf(icePatch(ix!, iz!, 24))) {
				if (into < 0.02 || y < 40) continue;
				const wx = ix! * PATCH + x;
				const wz = iz! * PATCH + z;
				expect(depthAt(wx, wz)).toBeCloseTo(into, 3);
				const tx = Math.floor(wx / TILE);
				const tz = Math.floor(wz / TILE);
				const taken = heightAt(
					"glacier",
					wx - tx * TILE,
					wz - tz * TILE,
					tx,
					tz,
				);
				// Towers above it are within what the clearance allows for.
				expect(60 + y - taken).toBeLessThan(unseen.glacier);
			}
	});

	it("meet along the border of two patches cut alike", () => {
		let met = 0;
		for (const [ix, iz] of places) {
			const edge = (points: Float32Array, at: number) =>
				new Set(
					cornersOf(points)
						.filter(([x, , y, into]) => x === at && into > 0 && y > 40)
						.map(([, z, , into]) => `${z.toFixed(1)} ${into.toFixed(4)}`),
				);
			const left = edge(icePatch(ix!, iz!, 16), PATCH);
			const right = edge(icePatch(ix! + 1, iz!, 16), 0);
			expect([...left].sort()).toEqual([...right].sort());
			met += left.size;
		}
		expect(met).toBeGreaterThan(20);
	});

	it("are not cut out deep under a mountain", () => {
		const before = places.reduce(
			(n, [ix, iz]) => n + icePatch(ix!, iz!, 16).length,
			0,
		);
		stock.forEach((_, i) =>
			setMassif(i, new Float32Array(512 * 512).fill(1500)),
		);
		const after = places.reduce(
			(n, [ix, iz]) => n + icePatch(ix!, iz!, 16).length,
			0,
		);
		expect(after).toBeLessThan(before * 0.7);
	});
});
