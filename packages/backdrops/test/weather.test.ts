import { expect, test } from "bun:test";
import { createGlassDropField } from "../src/parts/weather/glass-drops";

test("cruising glass drops race backward under wind and shed wakes", () => {
	const field = createGlassDropField(42);
	const params = {
		rain: 1,
		speed: 22,
		shelter: 0,
		aspect: 16 / 9,
		still: false,
	};
	for (let i = 0; i < 90; i++) field.step(1 / 30, params);
	expect(field.drops.length).toBeGreaterThan(10);
	expect(field.trails.length).toBeGreaterThan(20);
	const movingBack = field.drops.filter((d) => d.vx < -0.05);
	expect(movingBack.length).toBeGreaterThan(field.drops.length * 0.4);
	// Every drop moves backward or stands still; none travel forward (+x).
	for (const d of field.drops) expect(d.vx).toBeLessThanOrEqual(0);
	// Dominant flow direction of fast drops is mostly horizontal right-to-left.
	const fast = movingBack[0]!;
	expect(Math.abs(fast.vx)).toBeGreaterThan(Math.abs(fast.vy));
});

test("stopped glass drops drip straight down and braking never reverses them forward", () => {
	const field = createGlassDropField(7);
	for (let i = 0; i < 80; i++) {
		field.step(1 / 30, {
			rain: 1,
			speed: 22,
			shelter: 0,
			aspect: 16 / 9,
			still: false,
		});
	}
	// Smoothly brake from 22 m/s to 0 m/s.
	for (let i = 0; i < 60; i++) {
		const speed = Math.max(0, 22 * (1 - i / 50));
		field.step(1 / 30, {
			rain: 1,
			speed,
			shelter: 0,
			aspect: 16 / 9,
			still: false,
		});
		for (const d of field.drops) expect(d.vx).toBeLessThanOrEqual(0);
	}
	// Stay stopped in heavy rain so drops grow and slide straight down under gravity.
	for (let i = 0; i < 180; i++) {
		field.step(1 / 30, {
			rain: 1,
			speed: 0,
			shelter: 0,
			aspect: 16 / 9,
			still: false,
		});
	}
	const falling = field.drops.filter((d) => d.vy < -0.02);
	expect(falling.length).toBeGreaterThan(0);
	for (const d of falling) {
		expect(Math.abs(d.vy)).toBeGreaterThan(Math.abs(d.vx));
	}
});

test("sheltered glass stops receiving new rain and clears out, while still mode stays frozen", () => {
	const field = createGlassDropField(99);
	for (let i = 0; i < 90; i++) {
		field.step(1 / 30, {
			rain: 1,
			speed: 22,
			shelter: 0,
			aspect: 16 / 9,
			still: false,
		});
	}
	const before = field.count;
	expect(before).toBeGreaterThan(30);
	// Inside a tunnel: no new rain lands and wind blows existing drops away.
	for (let i = 0; i < 240; i++) {
		field.step(1 / 30, {
			rain: 1,
			speed: 22,
			shelter: 1,
			aspect: 16 / 9,
			still: false,
		});
	}
	expect(field.count).toBeLessThan(before * 0.25);

	// Reduced-motion still mode warms once and then produces identical state.
	const frozen = createGlassDropField(123);
	const stillParams = {
		rain: 1,
		speed: 22,
		shelter: 0,
		aspect: 16 / 9,
		still: true,
	};
	const c1 = frozen.step(0, stillParams);
	expect(c1).toBeGreaterThan(20);
	const snap = Array.from(frozen.buffers.aDrop.subarray(0, c1 * 4));
	const c2 = frozen.step(1 / 30, stillParams);
	expect(c2).toBe(c1);
	expect(Array.from(frozen.buffers.aDrop.subarray(0, c2 * 4))).toEqual(snap);
	expect(frozen.step(0, { ...stillParams, rain: 0 })).toBe(0);
	expect(frozen.step(0, stillParams)).toBe(c1);
	expect(Array.from(frozen.buffers.aDrop.subarray(0, c1 * 4))).toEqual(snap);
});
