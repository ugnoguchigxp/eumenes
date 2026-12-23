import { expect, test } from "bun:test";
import { lampOf, moonOf, opened, sunOf } from "../src/themes/flight/sun";
import { plainAir, type Rgb, type Vec3 } from "../src/parts/sky/air";
import { skyGlsl } from "../src/parts/sky/dome";
import {
	calm,
	calmGlsl,
	FAINTEST,
	monthOf,
	moonShare,
	skyAt,
	skyOf,
	twilight,
	type Overcast,
} from "../src/parts/sky/lamps";
import { createModel, modelOf } from "../src/parts/sky/model";
import { landStars, starField, starsSeen } from "../src/parts/sky/stars";
import { defaultSceneryChoice } from "../src/parts/climate/choice";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";

/** Towards `height` degrees up, `around` degrees clockwise from the window's own way (−z). */
function towards(height: number, around = 0): Vec3 {
	const up = (height * Math.PI) / 180;
	const turn = (around * Math.PI) / 180;
	return [
		Math.sin(turn) * Math.cos(up),
		Math.sin(up),
		-Math.cos(turn) * Math.cos(up),
	];
}
const sky = (sun: number, moon = -40, month = 0, over?: Overcast) =>
	skyOf(plainAir, { sun: towards(sun), moon: towards(moon, 120), month }, over);
const luma = (c: Rgb) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
/** How red against blue. */
const warm = (c: Rgb) => c[0] / c[2];
const zenith: Vec3 = [0, 1, 0];

test("by day the sky is blue overhead and paler and brighter low down", () => {
	for (const sun of [24, 45, 70]) {
		const top = skyAt(sky(sun), zenith);
		const low = skyAt(sky(sun), towards(3, 90));
		expect(top[2]).toBeGreaterThan(top[1]);
		expect(top[1]).toBeGreaterThan(top[0]);
		expect(luma(low)).toBeGreaterThan(luma(top));
		expect(warm(low)).toBeGreaterThan(warm(top));
	}
});

test("a sunset is brighter and redder on the sun's side; after it the land's shadow stands on the other", () => {
	const setting = sky(0);
	const ahead = skyAt(setting, towards(2));
	const behind = skyAt(setting, towards(2, 180));
	expect(luma(ahead)).toBeGreaterThan(luma(behind) * 1.2);
	expect(ahead[0] - ahead[2]).toBeGreaterThan(behind[0] - behind[2]);
	const after = sky(-3);
	const shadow = skyAt(after, towards(2, 180));
	const above = skyAt(after, towards(8, 180));
	expect(luma(shadow)).toBeLessThan(luma(above));
	expect(warm(shadow)).toBeLessThan(warm(above));
});

test("a night under a full moon has the day's hue, and a moonless one is darker still", () => {
	const lit = skyAt(sky(-40, 45, 0.5), zenith);
	const dark = skyAt(sky(-40), zenith);
	for (const c of [lit, dark]) {
		expect(c[2]).toBeGreaterThan(c[1]);
		expect(c[1]).toBeGreaterThan(c[0]);
	}
	expect(luma(dark)).toBeLessThan(luma(lit));
	expect(luma(lit)).toBeLessThan(0.15);
});

test("no colour of the sky comes near a pure one, and violet is held back", () => {
	for (let sun = -20; sun <= 70; sun += 3)
		for (const up of [0, 2, 8, 30, 90])
			for (const around of [0, 60, 180]) {
				const c = skyAt(sky(sun), towards(up, around));
				expect(Math.min(...c) / Math.max(...c)).toBeGreaterThan(0.45);
				expect(Math.max(...c)).toBeLessThanOrEqual(1);
				expect(Math.min(c[0], c[2]) - c[1]).toBeLessThan(0.03);
			}
	// What is calm already stays as it is; the shader does the same with the same numbers.
	expect(calm([0.7, 0.75, 0.8])).toEqual([0.7, 0.75, 0.8]);
	for (const number of ["0.8", "0.4", "0.15"])
		expect(calmGlsl).toContain(number);
	expect(skyGlsl).toContain(calmGlsl);
});

test("as the sun goes down the sky darkens evenly, with no step where the measured twilight takes over", () => {
	let last = luma(skyAt(sky(10), zenith));
	for (let sun = 9.75; sun > -25; sun -= 0.25) {
		const now = luma(skyAt(sky(sun), zenith));
		expect(now, `at ${sun}`).toBeLessThanOrEqual(last + 1e-3);
		expect(last - now, `at ${sun}`).toBeLessThan(0.02);
		last = now;
	}
	expect(twilight(-5)).toBe(1);
	expect(twilight(-18)).toBe(0);
	// Twilight's zenith falls by some 1.1 magnitudes a degree (Patat 2006).
	expect(2.5 * Math.log10(twilight(-7) / twilight(-8))).toBeGreaterThan(0.9);
});

test("weather greys the sky, evens it all round and dims it", () => {
	const closed = sky(24, -40, 0, { grey: 1, mist: 0, cloud: 1 });
	const open = sky(24);
	const spread = (c: Rgb) => Math.max(...c) - Math.min(...c);
	expect(spread(skyAt(closed, zenith))).toBeLessThan(
		spread(skyAt(open, zenith)) * 0.3,
	);
	const [ahead, behind] = [0, 180].map((around) =>
		luma(skyAt(closed, towards(3, around))),
	) as [number, number];
	expect(Math.abs(ahead - behind)).toBeLessThan(0.02);
	expect(luma(skyAt(closed, zenith))).toBeLessThan(luma(skyAt(open, zenith)));
	expect(Math.max(...closed.sunDisc)).toBe(0);
	expect(closed.moonShows).toBe(0);
});

test("the tables are fine enough: the sky is within 2.5% of one worked out far more finely", () => {
	const fine = createModel(plainAir, {
		through: 60,
		dirs: 10,
		many: 40,
		closer: 2,
	});
	const used = modelOf(plainAir);
	let sum = 0;
	let count = 0;
	let worst = 0;
	for (const sun of [60, 24, 5, 0, -4])
		for (const up of [1, 10, 40, 90])
			for (const ahead of [1, 0, -1]) {
				const sines = [up, sun].map((v) => Math.sin((v * Math.PI) / 180));
				const a = used.sky(sines[0]!, ahead, sines[1]!);
				const b = fine.sky(sines[0]!, ahead, sines[1]!);
				a.forEach((v, i) => {
					const off = Math.abs(v / b[i]! - 1);
					sum += off;
					worst = Math.max(worst, off);
					count++;
				});
			}
	expect(sum / count).toBeLessThan(0.025);
	// Most of all right at the horizon beside the sunset, where it is all but dark.
	expect(worst).toBeLessThan(0.25);
}, 20_000);

test("the moon's month follows the real one, and it is lit from the sun's side", () => {
	// A full moon in the night to 24 December 2026, a new one on 7 January 2027.
	expect(monthOf(new Date("2026-12-24T01:28:00Z"))).toBeCloseTo(0.5, 1);
	const next = monthOf(new Date("2027-01-07T20:24:00Z"));
	expect(Math.min(next, 1 - next)).toBeLessThan(0.03);
	expect(moonShare(0.5)).toBeCloseTo(1, 2);
	expect(moonShare(0)).toBeCloseTo(0, 2);
	expect(moonShare(0.25)).toBeCloseTo(moonShare(0.75), 6);
	// Half its face, but well under half its light.
	expect(moonShare(0.25)).toBeLessThan(0.45);
	const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
	for (const month of [0.1, 0.25, 0.4, 0.6, 0.75, 0.9]) {
		const { sun, moon, moonLit } = sky(-20, 30, month);
		// Full: lit on the face towards us, away from the moon's own direction.
		expect(dot(moonLit, moon)).toBeCloseTo(Math.cos(2 * Math.PI * month), 5);
		const side = sun.map((v, i) => v - moon[i]! * dot(sun, moon)) as Vec3;
		expect(dot(moonLit, side)).toBeGreaterThan(0);
	}
});

test("stars come out after sunset, are hidden by cloud, and shine under a full moon too", () => {
	expect(sky(-5).limit).toBeLessThan(1);
	expect(sky(-40, 45, 0.5).limit).toBeGreaterThanOrEqual(6.8);
	expect(sky(-40).limit).toBeCloseTo(FAINTEST, 1);
	expect(starsSeen(sky(20))).toBe(0);
	expect(starsSeen(sky(-9))).toBeLessThan(starsSeen(sky(-14)));
	expect(starsSeen(sky(-40, 45, 0.5))).toBeGreaterThan(8000);
	expect(starsSeen(sky(-40, -40, 0, { grey: 1, mist: 0, cloud: 1 }))).toBe(0);
});

test("the land's stars are as many of each magnitude as the real sky's, brightest first", () => {
	const { towards: at, magnitudes } = landStars();
	const down = (magnitude: number) =>
		magnitudes.filter((m) => m <= magnitude).length;
	expect(down(6.5)).toBeGreaterThan(7500);
	expect(down(6.5)).toBeLessThan(10500);
	expect(down(4.5) / down(3.5)).toBeGreaterThan(2);
	for (let i = 1; i < magnitudes.length; i++)
		if (magnitudes[i]! < magnitudes[i - 1]!) throw new Error("not in order");
	for (let i = 0; i < at.length; i += 3 * 997)
		expect(Math.hypot(at[i]!, at[i + 1]!, at[i + 2]!)).toBeCloseTo(1, 5);
	const again = [1, 2].map(() => starField(3, 50, (roll) => roll).look);
	expect(again[0]).toEqual(again[1]);
});

// Autumn: the sun and the full moon take about the same way.
const at = (elevation: number, turn: number, month: number) =>
	atmosphere({
		...inputsOf(new Date(2026, 8, 24, 12), defaultSceneryChoice),
		elevation,
		turn,
		month,
	});
/** Degrees between two ways. */
const apart = (a: readonly number[], b: readonly number[]) =>
	(Math.acos(
		Math.min(
			1,
			a.reduce((sum, v, i) => sum + v * b[i]!, 0),
		),
	) *
		180) /
	Math.PI;

test("a full moon rises as the sun sets, and lights the land once twilight is gone", () => {
	const dusk = at(0, 1, 0.5);
	expect(Math.abs(dusk.sky.moon[1])).toBeLessThan(0.15);
	// On the other side of the sky from the sun.
	expect(dusk.sky.moon[0] * dusk.sky.sun[0]).toBeLessThan(0);
	const night = at(-30, 1.5, 0.5);
	expect(night.sky.moon[1]).toBeGreaterThan(0.5);
	expect(night.sun[1]).toBeCloseTo(night.sky.moon[1], 1);
	expect(night.glint).toBeGreaterThan(0.7);
	const moonless = at(-30, 1.5, 0);
	expect(moonless.sunStrength).toBeLessThan(night.sunStrength / 2);
	expect(moonless.glint).toBeLessThan(0.05);
	// The land's light goes out before it changes its side.
	expect(at(-9.99, 1.1, 0.5).sunStrength).toBeLessThan(0.01);
	expect(at(-10.01, 1.1, 0.5).sunStrength).toBeLessThan(0.01);
	// The glitter goes with the disc, not with the glow that is left.
	expect(at(-2, 1.02, 0).glint).toBe(0);
	expect(at(20, 0.6, 0).glint).toBe(1);
});

test("as night falls the light comes round, changes its colour and the eye opens without a jump", () => {
	const step = 0.05;
	let swing = 0;
	let tint = 0;
	let wide = 0;
	for (const month of [0, 0.25, 0.5]) {
		let before = at(-4, 1.1, month);
		for (let sunk = 4 + step; sunk < 20; sunk += step) {
			const now = at(-sunk, 1.1 + (sunk - 4) / 70, month);
			swing = Math.max(
				swing,
				apart(now.sun, before.sun),
				apart(lampOf(now, 0.4), lampOf(before, 0.4)),
				apart(lampOf(now, 0.4, "desert"), lampOf(before, 0.4, "desert")),
			);
			tint = Math.max(
				tint,
				...now.sunColour.map((c, i) => Math.abs(c - before.sunColour[i]!)),
			);
			wide = Math.max(wide, Math.abs(opened(now) - opened(before)));
			before = now;
		}
	}
	expect(swing).toBeLessThan(6);
	expect(tint).toBeLessThan(0.02);
	expect(wide).toBeLessThan(0.02);
	// Wide only for want of a moon: under a high full one never, without one the darker the wider.
	for (const elevation of [-9, -10, -11, -14, -25])
		expect(opened(at(elevation, 1.5, 0.5))).toBeLessThan(1.02);
	const wider = [5, -8, -10, -14, -25].map((e) => opened(at(e, 1.5, 0)));
	expect(wider).toEqual([...wider].sort((a, b) => a - b));
	expect(wider[0]).toBe(1);
	expect(wider.at(-1)).toBeGreaterThan(1.5);
});

test("in the flight the sun and the moon stand ahead, low enough to be seen, wherever the clock has them", () => {
	const highest = (v: Vec3) => (Math.asin(v[1]) * 180) / Math.PI;
	for (const land of ["ocean", "desert"] as const)
		for (const from of [zenith, towards(50, 160), towards(-20, 30)]) {
			const sun = sunOf(from, 0.4, land);
			const moon = moonOf(from, 0.5, 0.4, land);
			for (const v of [sun, moon]) expect(Math.hypot(...v)).toBeCloseTo(1, 6);
			expect(highest(sun)).toBeLessThan(land === "desert" ? 21.01 : 40.01);
			expect(highest(moon)).toBeLessThan(land === "desert" ? 21.01 : 17.01);
		}
	const choice = (time: "sunset" | "dusk" | "night", month: number) =>
		atmosphere({
			...inputsOf(new Date(2026, month, 24, 12), {
				...defaultSceneryChoice,
				time,
			}),
			month: 0.5,
		});
	/** Degrees from the heading `centre` the flight swings about, seen from above. */
	const off = (v: Vec3, centre: number) =>
		apart(
			[Math.sin(centre), 0, -Math.cos(centre)],
			[v[0], 0, v[2]].map((c) => c / Math.hypot(v[0], v[2])),
		);
	for (const season of [2, 5, 8, 11])
		for (const centre of [0, 2.5]) {
			const sun = choice("sunset", season).sky.sun;
			expect(off(sunOf(sun, centre), centre)).toBeLessThan(20);
			for (const time of ["dusk", "night"] as const) {
				const { moon } = choice(time, season).sky;
				expect(off(moonOf(moon, 0.5, centre), centre)).toBeLessThan(35);
			}
		}
	// Deep in the night the land takes its light from where that moon stands; without one, as low.
	const night = choice("night", 8);
	expect(
		apart(lampOf(night, 0.4), moonOf(night.sky.moon, 0.5, 0.4)),
	).toBeLessThan(5);
	for (const land of ["ocean", "desert"] as const)
		expect(highest(lampOf(at(-30, 1.5, 0), 0.4, land))).toBeLessThan(21.01);
	expect(at(-30, 1.5, 0).sun[1]).toBeCloseTo(1, 3);
});
