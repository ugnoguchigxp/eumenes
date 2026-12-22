import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { createAerial } from "../flight";
import { createCourse, flying, overSea } from "../flight/course";
import { butterfly, cascades, FFT_SIZE, spectrumOf } from "../flight/ocean";
import { sunOf } from "../flight/sun";
import { flightCountries, type FlightCountry } from "../flight/environment";
import {
	TILE,
	footing,
	hash,
	heightAt,
	noise,
	plans,
	setIsle,
	setMassif,
	stock,
	unseen,
} from "../flight/ground";
import { MASSIF, erode } from "../mountains/erosion";
import { HEIGHTS, mapsOf } from "../mountains/maps";
import { groundGlsl } from "../flight/heights";
import { groundFragment, groundVertex } from "../flight/shaders";
import { isleStock } from "../flight/isles";
import { cloudLayers } from "../flight/cloud-layers";
import {
	COVER,
	DETAIL,
	SHAPE,
	cloudGlsl,
	cloudMarchFragment,
	detailFragment,
	shapeFragment,
} from "../clouds/volume";
import { coarseDesert } from "./coarse-desert";
import { raiseCoarse } from "./coarse-mountains";

const massifHeights: Float32Array[] = [];
// In the page workers make the mountains; here they are made in place.
beforeAll(() => {
	stock.forEach(({ kind, seed, cells }, i) => {
		massifHeights[i] = mapsOf(erode(kind, seed, cells)).height;
		setMassif(i, massifHeights[i]!);
	});
	raiseCoarse(isleStock, setIsle);
	coarseDesert();
	// (Seconds alone; minutes with every other test at work beside it.)
}, 180_000);

afterEach(() => {
	document.body.replaceChildren();
});

/** The ground at absolute metres `x`, `z`. */
const ground = (land: FlightCountry, x: number, z: number) => {
	const tx = Math.floor(x / TILE);
	const tz = Math.floor(z / TILE);
	return heightAt(land, x - tx * TILE, z - tz * TILE, tx, tz);
};

test("the hash and the noise are the same for the same cell, and differ between cells", () => {
	expect(hash(3, -7)).toBe(hash(3, -7));
	expect(hash(3, -7)).not.toBe(hash(-7, 3));
	expect(hash(0, 0)).toBeGreaterThanOrEqual(0);
	expect(hash(-1, -1)).toBeLessThan(2 ** 32);
	const values = Array.from({ length: 64 }, (_, i) =>
		noise(i * 37.3, i * 11.9, 2, 5, 31),
	);
	expect(Math.max(...values)).toBeLessThan(1.2);
	expect(Math.min(...values)).toBeGreaterThan(-1.2);
	expect(new Set(values.map((v) => v.toFixed(4))).size).toBeGreaterThan(50);
	// On a cell's corner the noise is 0.
	expect(noise(0, 0, 4, 9, 64)).toBe(0);
});

test("the ground runs on across a tile's edge without a step", () => {
	for (const land of flightCountries)
		for (const [x, z] of [
			[TILE * 3, TILE * 7 + 1234.5],
			[TILE * 11 + 801, TILE * 2],
		] as const) {
			const near = ground(land, x - 0.001, z - 0.001);
			const there = ground(land, x + 0.001, z + 0.001);
			expect(Math.abs(near - there), land).toBeLessThan(0.05);
		}
	// The same place counted from the next tile is the same place.
	expect(heightAt("glacier", TILE + 50, 300, 4, 6)).toBeCloseTo(
		heightAt("glacier", 50, 300, 5, 6),
		6,
	);
});

test("no mountain reaches past the cells next to its own, so none is cut off where the look round ends", () => {
	for (const plan of Object.values(plans)) {
		let farthest = 0;
		for (const height of massifHeights) {
			const n = HEIGHTS;
			for (let i = 0; i < n * n; i++)
				if (height[i]! > 1)
					farthest = Math.max(
						farthest,
						Math.hypot((i % n) - n / 2, ((i / n) | 0) - n / 2) * (MASSIF / n),
					);
		}
		// The largest size, and the most a mountain stands off its cell's middle.
		expect(farthest * 1.25 + 0.2 * plan.cell).toBeLessThan(1.5 * plan.cell);
	}
});

test("the glacier's valleys hold still water, never ground below it", () => {
	for (let i = 0; i < 400; i++) {
		const x = (i * 977.3) % TILE;
		const z = (i * 613.7) % TILE;
		expect(heightAt("glacier", x, z, i % 7, i % 5)).toBeGreaterThanOrEqual(
			footing.glacier.water,
		);
	}
});

test("each country's shaders hold the shape of its ground and its own surface", () => {
	for (const land of flightCountries) {
		const source = groundGlsl(land);
		expect(source).toContain("vec3 ground(vec2 p, float sEff, out vec4 mark)");
		expect(source).not.toMatch(/NaN|undefined|Infinity/);
		expect(groundVertex(land)).toMatch(/^#version 300 es/);
		expect(groundFragment(land)).toContain("vec3 shade(");
		expect(groundFragment(land)).not.toMatch(/NaN|undefined|Infinity/);
	}
	// The swell is whole waves to a tile, so it meets across the tiles' edges; the wind's sea
	// comes from the patches, drawn in both the shape and the light.
	const waves = [
		...groundFragment("ocean").matchAll(
			/vec2 k = vec2\(([-\d.]+), ([-\d.]+)\)/g,
		),
	];
	expect(waves.length).toBe(5);
	expect(groundGlsl("ocean")).toContain("seaShift(p, sEff");
	expect(groundFragment("ocean")).toContain("textureGrad(uSlope0");
	for (const [, kx, kz] of waves) {
		const turns = [Number(kx), Number(kz)].map(
			(k) => (k * TILE) / (2 * Math.PI),
		);
		for (const t of turns)
			expect(Math.abs(t - Math.round(t))).toBeLessThan(0.01);
	}
});

test("the flight goes on ahead, turning a little left and right, banking gently and keeping clear of the ground", () => {
	for (const land of flightCountries) {
		const course = createCourse(land, 11);
		const start = course.pose();
		let lowest = Infinity;
		let mostRoll = 0;
		let leftMost = start.yaw;
		let rightMost = start.yaw;
		const turns: number[] = [];
		let last = start.yaw;
		let height = start.y;
		let steepest = 0;
		let beside = -Infinity;
		for (let t = 0; t < 600; t += 0.25) {
			course.step(0.25);
			const pose = course.pose();
			const x = pose.tile[0] * TILE + pose.x;
			const z = pose.tile[1] * TILE + pose.z;
			lowest = Math.min(lowest, pose.y - ground(land, x, z));
			steepest = Math.max(steepest, Math.abs(pose.y - height) / 0.25);
			height = pose.y;
			for (let k = 0; k < 8; k++)
				beside = Math.max(
					beside,
					ground(land, x + 40 * Math.cos(k), z + 40 * Math.sin(k)) - pose.y,
				);
			mostRoll = Math.max(mostRoll, Math.abs(pose.roll));
			leftMost = Math.min(leftMost, pose.yaw);
			rightMost = Math.max(rightMost, pose.yaw);
			turns.push(pose.yaw - last);
			last = pose.yaw;
		}
		expect(course.flown, land).toBeCloseTo(flying[land].speed * 600, 0);
		// Over the ground, with room for the fine shapes the flight does not see. Over the sea it
		// skims the waves, and passing a beach may come within ten metres of the sand.
		expect(lowest, land).toBeGreaterThan(
			land === "ocean" ? 10 : unseen[land] + 10,
		);
		// It climbs and sinks as an aircraft would, and passes no cliff higher than itself.
		expect(steepest, land).toBeLessThan(
			flying[land].speed * (flying[land].climb + 0.03),
		);
		// (Low over the dunes, as over the sea.)
		expect(beside, land).toBeLessThan(
			land === "ocean" || land === "desert" ? -10 : -20,
		);
		expect(mostRoll, land).toBeLessThan(0.2);
		expect(mostRoll, land).toBeGreaterThan(0.03);
		// It turns both ways and never round in a circle.
		expect(turns.some((d) => d > 0) && turns.some((d) => d < 0)).toBe(true);
		expect(rightMost - leftMost, land).toBeLessThan(Math.PI);
		expect(rightMost - leftMost, land).toBeGreaterThan(0.1);
	}
}, 30_000);

test("over the sea the flight skims the waves, climbs now and then to about sixty metres, and comes down again", () => {
	const heights = Array.from({ length: 440 }, (_, i) => overSea(i * 0.5));
	expect(Math.min(...heights)).toBeGreaterThan(10);
	expect(Math.max(...heights)).toBeGreaterThan(50);
	// Never so high that the waves' reach shows as a line on the sea.
	expect(Math.max(...heights)).toBeLessThan(80);
	// Low for the larger part of the time.
	expect(heights.filter((h) => h < 25).length / heights.length).toBeGreaterThan(
		0.4,
	);
	const course = createCourse("ocean", 5);
	const seen: number[] = [];
	for (let t = 0; t < 220; t += 0.25) {
		course.step(0.25);
		seen.push(course.pose().y);
	}
	expect(Math.min(...seen)).toBeLessThan(25);
	expect(Math.max(...seen)).toBeGreaterThan(45);
});

test("through the fjords the flight stays low between the mountains, climbs to look over them, and comes down again", () => {
	for (const seed of [3, 5]) {
		const course = createCourse("glacier", seed);
		const above: number[] = [];
		for (let t = 0; t < 390; t += 0.25) {
			course.step(0.25);
			above.push(course.pose().y - footing.glacier.water);
		}
		const sorted = above.toSorted((a, b) => a - b);
		const at = (share: number) => sorted[Math.floor(sorted.length * share)]!;
		expect(at(0.5), `seed ${seed}`).toBeLessThan(450);
		expect(at(0.1), `seed ${seed}`).toBeLessThan(200);
		expect(sorted.at(-1), `seed ${seed}`).toBeGreaterThan(500);
		// Down low, up, and down low again, several times over.
		let ups = 0;
		let high = false;
		for (const h of above) {
			if (!high && h > 450) ups++;
			high = high ? h > 250 : h > 450;
		}
		expect(ups, `seed ${seed}`).toBeGreaterThanOrEqual(2);
	}
}, 20_000);

test("the evening sun stands ahead of the heading the flight swings about", () => {
	const evening = [0.35, 0.05, -0.94];
	for (const centre of [0, 1.2, -2]) {
		const [x, y, z] = sunOf(evening, centre);
		const [x0, , z0] = sunOf(evening, 0);
		// Turned with the centre: the same angle to it as to a centre of 0.
		const angle = Math.atan2(x, -z) - Math.atan2(x0, -z0);
		expect(Math.cos(angle - centre)).toBeCloseTo(1, 6);
		expect(y).toBeCloseTo(0.05, 6);
	}
});

test("the sea's inverse FFT, pass by pass as the shader runs it, is the plain sum of its waves", () => {
	const n = 16;
	const x = new Float64Array(2 * n).map(
		(_, i) => Math.sin(i * 1.7) + 0.3 * Math.cos(i * 0.4),
	);
	let y = x;
	for (let span = 1; span < n; span *= 2) {
		const next = new Float64Array(2 * n);
		for (let o = 0; o < n; o++) next.set(butterfly(y, o, span), 2 * o);
		y = next;
	}
	for (let o = 0; o < n; o++) {
		let re = 0;
		let im = 0;
		for (let k = 0; k < n; k++) {
			const a = (2 * Math.PI * k * o) / n;
			re += x[2 * k]! * Math.cos(a) - x[2 * k + 1]! * Math.sin(a);
			im += x[2 * k]! * Math.sin(a) + x[2 * k + 1]! * Math.cos(a);
		}
		expect(y[2 * o]).toBeCloseTo(re, 9);
		expect(y[2 * o + 1]).toBeCloseTo(im, 9);
	}
});

test("each patch of the sea holds only its own wavelengths, the same for the same seed, and repeats whole across a tile", () => {
	for (const cascade of cascades) {
		const h0 = spectrumOf(cascade, 3);
		expect(spectrumOf(cascade, 3)).toEqual(h0);
		const dk = (2 * Math.PI) / cascade.size;
		let energy = 0;
		for (let j = 0; j < FFT_SIZE; j++)
			for (let i = 0; i < FFT_SIZE; i++) {
				const a = (j * FFT_SIZE + i) * 4;
				const power = h0[a]! ** 2 + h0[a + 1]! ** 2;
				if (power === 0) continue;
				energy += power;
				const k = Math.hypot(
					(i < FFT_SIZE / 2 ? i : i - FFT_SIZE) * dk,
					(j < FFT_SIZE / 2 ? j : j - FFT_SIZE) * dk,
				);
				const length = (2 * Math.PI) / k;
				expect(length).toBeLessThanOrEqual(cascade.from);
				expect(length).toBeGreaterThan(cascade.to * 0.999);
			}
		expect(energy).toBeGreaterThan(0);
		const [a, b, c] = cascade.turn;
		expect(a * a + b * b).toBe(c * c);
		for (const v of [
			(TILE * a) / c / cascade.size,
			(TILE * b) / c / cascade.size,
		])
			expect(Math.abs(v - Math.round(v))).toBeLessThan(1e-9);
	}
	// The patches meet without a gap or an overlap.
	for (let i = 1; i < cascades.length; i++)
		expect(cascades[i]!.from).toBe(cascades[i - 1]!.to);
});

test("every country's clouds are one part: the same density and light, only the layer's numbers differ", () => {
	const layers = Object.values(cloudLayers).filter(
		(layer) => layer !== undefined,
	);
	expect(layers.length).toBe(3);
	for (const layer of layers) {
		// The billows go a whole number of times into the shape noise's turn and into a tile, so
		// the clouds have no seam where the tiles meet.
		expect(Number.isInteger(SHAPE / layer.billow)).toBe(true);
		expect(Number.isInteger(TILE / layer.billow)).toBe(true);
		expect(layer.wear).toBeGreaterThan(0);
		expect(layer.wear).toBeLessThan(1);
	}
	expect(Number.isInteger(TILE / DETAIL)).toBe(true);
	expect(Number.isInteger(COVER / TILE)).toBe(true);
	// Perlin-Worley shape cut by the cover, worn by the detail noise; lit by Beer's law along a
	// second march to the sun, two Henyey-Greenstein lobes and the powder effect.
	expect(shapeFragment).toContain("remap(pn, wf - 1.0, 1.0, 0.0, 1.0)");
	expect(detailFragment).toContain("worley(p, 16)");
	expect(cloudGlsl).toContain("remap(shape, 1.0 - c, 1.0, 0.0, 1.0)");
	expect(cloudGlsl).toContain("textureLod(uDetail");
	const march = cloudMarchFragment("");
	expect(march).toContain("towardSun(p, cov, far");
	expect(march).toContain("hg(mu, -0.3 * ecc)");
	expect(march).toContain("float powder = 1.0 - exp(");
	expect(march.match(/cloudAt\(/g)?.length).toBeGreaterThanOrEqual(4);
});

test("the ground's squares behind the eye or off the picture's sides are not drawn", async () => {
	const { outOfSight } = await import("../flight/scene");
	// Looking down -z, a 90° view: clip x = x, clip y = y, w = -z.
	const m = new Float32Array(16);
	m[0] = 1;
	m[5] = 1;
	m[11] = -1;
	expect(outOfSight(m, -5, 5, -1, 1, -20, -10)).toBe(false);
	expect(outOfSight(m, -5, 5, -1, 1, 10, 20)).toBe(true);
	expect(outOfSight(m, 30, 40, -1, 1, -20, -10)).toBe(true);
	expect(outOfSight(m, -40, -30, -1, 1, -20, -10)).toBe(true);
	// A square reaching from behind the eye to ahead of it is drawn.
	expect(outOfSight(m, -5, 5, -1, 1, -10, 10)).toBe(false);
	// Far below a slanted view down, still drawn if any corner is in sight.
	expect(outOfSight(m, -5, 5, -100, 100, -20, -10)).toBe(false);
});

test("the same seed flies the same way", () => {
	const a = createCourse("desert", 3);
	const b = createCourse("desert", 3);
	const c = createCourse("desert", 4);
	for (let i = 0; i < 40; i++) [a, b, c].forEach((course) => course.step(0.25));
	expect(a.pose()).toEqual(b.pose());
	expect(a.pose()).not.toEqual(c.pose());
});

test("the layer goes over to the chosen country, and with `auto` moves on to another after a while", () => {
	const host = document.createElement("div");
	document.body.append(host);
	const random = vi.fn(() => 0.1);
	const layer = createAerial(host, undefined, { seed: 2, random });
	expect(host.querySelector("canvas.avatar-flight")).not.toBeNull();
	// Before the first picture the choice takes effect at once.
	layer.environment({ time: "day", land: "glacier" });
	layer.render(0, false);
	expect(layer.country).toBe("glacier");
	// A chosen country stays.
	for (let t = 0.25; t < 400; t += 0.25) layer.render(t, false);
	expect(layer.country).toBe("glacier");
	// `auto` moves on after about three to four minutes, never to the same country.
	layer.environment({ time: "day", land: "auto" });
	const seen = new Set<FlightCountry>();
	for (let t = 400; t < 1400; t += 0.25) {
		layer.render(t, false);
		seen.add(layer.country);
	}
	expect(seen.size).toBeGreaterThan(2);
	layer.dispose();
	expect(host.querySelector("canvas")).toBeNull();
});
