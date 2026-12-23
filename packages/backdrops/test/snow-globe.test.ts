import { expect, test } from "bun:test";
import { Painter } from "../src/themes/snow-globe/paint";
import { makeBlocks } from "../src/themes/snow-globe/plan";
import { particles } from "../src/themes/snow-globe/particles";
import {
	readSnowGlobeView,
	saveSnowGlobeView,
	tapAction,
} from "../src/themes/snow-globe";

test("the lower edge pulls back only in town, while the hall distinguishes the dome from its surroundings", () => {
	expect(tapAction(false, 600, 300, false)).toBe("shake");
	expect(tapAction(false, 600, 539, false)).toBe("shake");
	expect(tapAction(false, 600, 540, false)).toBe("pull-back");
	expect(tapAction(false, 300, 256, false)).toBe("pull-back");
	expect(tapAction(false, 1200, 1119, false)).toBe("shake");
	expect(tapAction(true, 600, 300, true)).toBe("enter");
	expect(tapAction(true, 600, 300, false)).toBe("shake");
	expect(tapAction(true, 600, 585, false)).toBe("shake");
	expect(tapAction(true, 600, 550, true)).toBe("enter");
});

test("each season's particles settle, then a shake fills the globe again", () => {
	// The layout and physics use only the seeded stream, without a raster surface.
	const brush = new Painter({} as CanvasRenderingContext2D);
	const { blocks } = makeBlocks(brush);
	const field = particles(brush, blocks);
	for (const [season, capacity] of [550, 217, 322, 970].entries()) {
		brush.season = season;
		for (const launch of [false, true]) {
			field.replenish(launch, 0);
			expect(field.airborne).toBe(capacity);
			let previous = capacity;
			for (let frame = 1; frame <= 1200; frame++) {
				const t = frame / 30;
				field.drift(
					1 / 30,
					t,
					launch ? 1.2 * Math.exp(-1.28 * t) : 0,
					launch ? 0.6 * Math.exp(-0.7 * t) : 0,
				);
				if (frame % 30 !== 0) continue;
				const count = field.airborne;
				expect(count).toBeLessThanOrEqual(previous);
				if (frame === 300) {
					expect(count).toBeGreaterThan(0);
					expect(count).toBeLessThan(capacity);
				}
				previous = count;
			}
			expect(field.airborne).toBe(0);
		}
	}
}, 60_000);

test("liquid swirl drags particles tangentially round the globe axis", () => {
	const brush = new Painter({} as CanvasRenderingContext2D);
	const { blocks } = makeBlocks(brush);
	brush.season = 3;
	const calm = particles(brush, blocks);
	const swirled = particles(brush, blocks);
	calm.replenish(false, 0);
	swirled.replenish(false, 0);
	for (let frame = 1; frame <= 30; frame++) {
		const t = frame / 30;
		calm.drift(1 / 30, t, 0, 0);
		swirled.drift(1 / 30, t, 0, 1.0);
	}
	// Signed horizontal angular momentum change: swirl > 0 rotates particles toward (-z, +x).
	const torque = (field: typeof calm) =>
		field.positions.reduce(
			(sum, p, i) =>
				sum + (calm.positions[i]!.x * p.z - calm.positions[i]!.z * p.x),
			0,
		);
	expect(torque(swirled)).toBeGreaterThan(torque(calm) + 10_000);
});

test("the local view restores the season, pause and camera without replaying a shake", () => {
	localStorage.clear();
	expect(readSnowGlobeView()).toEqual({
		season: 3,
		paused: false,
		outside: false,
		angle: 0,
		shakes: 0,
	});
	const view = {
		season: 0,
		paused: true,
		outside: true,
		angle: 1.2,
		shakes: 2,
	};
	saveSnowGlobeView(view);
	expect(readSnowGlobeView()).toEqual({ ...view, shakes: 0 });
	localStorage.clear();
});
