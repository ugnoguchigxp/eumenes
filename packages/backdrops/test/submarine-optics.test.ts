import { expect, test } from "bun:test";
import {
	daylightAt,
	silhouetteOf,
	sunInWater,
	veilOf,
	waterBetween,
	type Vec3,
} from "../src/themes/submarine/optics/daylight";
import {
	seesThrough,
	waterAt,
	waterKinds,
	type Rgb,
} from "../src/themes/submarine/optics/kinds";
import {
	lampRig,
	LAMPS,
	lampWater,
} from "../src/themes/submarine/optics/lamps";
import { figureLight, opticsAt } from "../src/themes/submarine/optics/optics";
import { shaftsGlsl } from "../src/themes/submarine/optics/shafts";
import { groundShaders } from "../src/themes/submarine/shaders/ground";
import { partShaders } from "../src/themes/submarine/shaders/parts";
import { submarineWaters } from "../src/themes/submarine/environment";
import { daylight } from "../src/parts/climate/atmosphere";

const noon = daylight(new Date(2026, 6, 1, 12));
const night = daylight(new Date(2026, 6, 1, 23));
const { normal } = waterKinds;

const kinds = Object.values(waterKinds);
const level = (radians: number): Vec3 => [
	Math.cos(radians),
	Math.sin(radians),
	0,
];

test("the water's own light is the sum of what every metre of the line sends", () => {
	const sunWater = sunInWater([0.55, 0.72, 0.42]);
	const sun: Rgb = [0.9, 0.8, 0.7];
	const floor: Rgb = [0.1, 0.2, 0.3];
	for (const kind of kinds)
		for (const tilt of [-1.5, -0.6, 0, 0.4, 1.5])
			for (const far of [0.5, 8, 60]) {
				const way = level(tilt);
				const got = waterBetween(kind, { sun, floor, sunWater }, way, far);
				const c = way[0] * sunWater[0] + way[1] * sunWater[1];
				const phase = 0.36 / (4 * Math.PI * (1.64 - 1.6 * c) ** 1.5);
				const steps = 4000;
				for (let i = 0; i < 3; i++) {
					let sum = 0;
					for (let s = 0; s < steps; s++) {
						const x = ((s + 0.5) / steps) * far;
						// Higher up there is more daylight, and less of what the floor sends.
						const higher = kind.sinks[i]! * way[1] * x;
						sum +=
							(sun[i]! * Math.exp(higher) * phase +
								(floor[i]! * Math.exp(-higher)) / (4 * Math.PI)) *
							kind.scatter[i]! *
							Math.exp(-seesThrough(kind)[i]! * x) *
							(far / steps);
					}
					expect(Math.abs(got[i]! / sum - 1)).toBeLessThan(0.01);
				}
			}
});

test("the water is bright toward the sun and dark below, as Tyler measured it", () => {
	// Tyler 1958, from 10 to 54 m, against the level: 60 degrees from the zenith 4.1 to 4.7,
	// 120 degrees 0.34 to 0.36, straight down 0.17 to 0.19.
	const kind = waterKinds.normal;
	const sunWater = sunInWater([Math.sin(0.5), Math.cos(0.5), 0]);
	const mean = (tilt: number) => {
		let sum = 0;
		for (let k = 0; k < 36; k++) {
			const turn = (k / 36) * 2 * Math.PI;
			const flat = Math.sin(tilt);
			sum += waterBetween(
				kind,
				{ sun: [1, 1, 1], floor: [0, 0, 0], sunWater },
				[flat * Math.cos(turn), Math.cos(tilt), flat * Math.sin(turn)],
				400,
			)[2];
		}
		return sum / 36;
	};
	const flat = mean(Math.PI / 2);
	expect(mean(Math.PI / 3) / flat).toBeGreaterThan(3.5);
	expect(mean(Math.PI / 3) / flat).toBeLessThan(6.5);
	expect(mean((2 * Math.PI) / 3) / flat).toBeGreaterThan(0.3);
	expect(mean((2 * Math.PI) / 3) / flat).toBeLessThan(0.45);
	expect(mean(Math.PI) / flat).toBeGreaterThan(0.15);
	expect(mean(Math.PI) / flat).toBeLessThan(0.25);
});

test("the sun under water stands within 48.6 degrees of the zenith, on its own side", () => {
	expect(sunInWater([0, 1, 0])).toEqual([0, 1, 0]);
	for (const height of [0.02, 0.4, 1.2]) {
		const s = sunInWater([Math.cos(height), Math.sin(height), 0]);
		expect(Math.hypot(...s)).toBeCloseTo(1, 9);
		expect(s[0]).toBeGreaterThan(0);
		expect(s[1]).toBeGreaterThan(Math.cos((48.8 * Math.PI) / 180));
	}
});

test("the daylight fades steadily with depth, red and green before blue, and the reef keeps its colours near by", () => {
	for (const water of submarineWaters) {
		let last: Rgb = [1.001, 1.001, 1.001];
		for (let depth = 0; depth <= 3000; depth += 5) {
			const now = daylightAt(depth, waterAt(depth, waterKinds[water]));
			for (let i = 0; i < 3; i++) {
				expect(Number.isFinite(now[i]!)).toBe(true);
				expect(now[i]!).toBeLessThan(last[i]!);
			}
			expect(now[0]).toBeLessThanOrEqual(now[1] + 1e-12);
			expect(now[1]).toBeLessThanOrEqual(now[2] + 1e-12);
			last = now;
		}
	}
	// A white thing on the reef, 16 m down: its red is there 3 m off and mostly gone 8 m off.
	const kind = waterAt(16, waterKinds.normal);
	const light = daylightAt(16, kind);
	const seen = (far: number) =>
		seesThrough(kind).map((c, i) => light[i]! * Math.exp(-c * far)) as Rgb;
	const near = seen(3);
	const off = seen(8);
	expect(near[0] / near[2]).toBeGreaterThan(0.5);
	expect(off[0] / off[2]).toBeLessThan(0.25);
});

test("one sees farther in clear water and less far in murky, and the web fades with depth", () => {
	const [clear, normal, murky] = submarineWaters.map(
		(water) => silhouetteOf(waterAt(20, waterKinds[water]))[1],
	) as [number, number, number];
	expect(clear).toBeGreaterThan(normal * 1.2);
	expect(murky).toBeLessThan(normal * 0.8);
	for (const kind of kinds) expect(veilOf(kind)).toBeGreaterThan(0);
	expect(veilOf(waterKinds.normal)).toBeCloseTo(0.05, 2);
});

test("the sun's webs and shadows go with depth, the lamps come on whole in the dark, and more drifts in murky water", () => {
	const top = opticsAt(5, noon, normal, null);
	const deep = opticsAt(1500, noon, normal, null);
	expect(top.caustics).toBeGreaterThan(0.3);
	expect(top.shadows).toBe(1);
	expect(deep.caustics).toBe(0);
	expect(deep.shadows).toBe(0);
	expect(deep.glow).toBeGreaterThan(0.9);
	// By day in the shallows the lamps bring out the colours near by; in the dark all depends on them.
	expect(top.lamps).toBeGreaterThan(0.2);
	expect(top.lamps).toBeLessThan(0.8);
	expect(deep.lamps).toBe(1);
	expect(opticsAt(5, night, normal, null).lamps).toBeGreaterThan(0.95);
	expect(opticsAt(5, night, normal, null).plankton).toBeGreaterThan(0.5);
	expect(opticsAt(-0.5, noon, normal, null)).toMatchObject({
		air: true,
		lamps: 0,
	});
	const [clear, , murky] = [waterKinds.clear, normal, waterKinds.murky].map(
		(kind) => opticsAt(30, noon, kind, null),
	);
	expect(murky!.snow).toBeGreaterThan(clear!.snow);
	for (const depth of [0, 2, 10, 30, 60, 120, 300, 800, 3000])
		for (const sky of [noon, night])
			for (const kind of kinds) {
				const o = opticsAt(depth, sky, kind, depth + 5);
				for (const v of [...o.sunLight, ...o.floorLight, ...o.seen, o.snow])
					expect(Number.isFinite(v) && v >= 0).toBe(true);
				expect(o.snow).toBeLessThanOrEqual(1);
			}
	// Pale sand near below sends more back than the open deep.
	expect(opticsAt(12, noon, normal, 16).floorLight[2]).toBeGreaterThan(
		opticsAt(12, noon, normal, null).floorLight[2] * 2,
	);
});

test("three lamps stay and light what is ahead; the two spots go from side to side, each against the other", () => {
	const samples = 900;
	const reached = [new Set<number>(), new Set<number>()];
	let apart = 0;
	for (let k = 0; k < samples; k++) {
		const t = k * 0.5;
		const rig = lampRig(1, t);
		expect(rig).toHaveLength(LAMPS);
		for (const lamp of rig) {
			expect(Math.hypot(...lamp.aim)).toBeCloseTo(1, 6);
			expect(lamp.aim[2]).toBeGreaterThan(0.5);
			expect(lamp.cone[0]).toBeGreaterThan(lamp.cone[1]);
		}
		expect(rig.slice(0, 3)).toEqual(lampRig(1, 0).slice(0, 3));
		const spots = rig.slice(3);
		spots.forEach((spot, i) => {
			if (spot.aim[0] > 0.4) reached[i]!.add(Math.floor(t / 30));
			if (spot.aim[0] < -0.4) reached[i]!.add(-1 - Math.floor(t / 30));
		});
		if (Math.abs(spots[0]!.aim[0] - spots[1]!.aim[0]) > 0.15) apart++;
	}
	for (const side of reached) {
		expect([...side].filter((n) => n >= 0).length).toBeGreaterThan(8);
		expect([...side].filter((n) => n < 0).length).toBeGreaterThan(8);
	}
	expect(apart / samples).toBeGreaterThan(0.7);
	for (const lamp of lampRig(0, 3)) expect(lamp.colour).toEqual([0, 0, 0]);
	// Their colour lasts to things ten metres off, and goes little by little past that.
	const red = (metres: number) =>
		Math.exp(-seesThrough(waterKinds.deep)[0] * lampWater(2 * metres));
	expect(red(10)).toBeGreaterThan(0.7);
	expect(red(40)).toBeLessThan(0.05);
	let last = 0;
	for (let way = 1; way < 120; way++) {
		expect(lampWater(way)).toBeGreaterThan(last);
		expect(lampWater(way) - last).toBeLessThan(0.7);
		last = lampWater(way);
	}
});

test("the figure takes the sun's light afloat, the water's below and the lamps' in the deep", () => {
	const light = new Float32Array(4);
	figureLight(opticsAt(-1, noon, normal, null), light);
	expect(Array.from(light.subarray(0, 3))).toEqual(
		noon.sunColour.map((c) => Math.fround(c)),
	);
	figureLight(opticsAt(10, noon, normal, null), light);
	expect(light[2]!).toBeGreaterThan(light[0]!);
	figureLight(opticsAt(2000, noon, normal, null), light);
	expect(light[0]!).toBeGreaterThan(0.85);
	expect(light[3]!).toBeLessThan(0.2);
});

test("what grows on the floor and on the parts is written once in each shader, and the sea grass's floor", () => {
	const defined = (source: string, name: string) =>
		source.match(new RegExp(`^(?:vec3|float|void) ${name}\\(`, "gm"))?.length ??
		0;
	expect(defined(partShaders.fragment, "skinned")).toBe(1);
	expect(defined(groundShaders.fragment, "skinned")).toBe(1);
	expect(defined(groundShaders.fragment, "meadowAt")).toBe(1);
	expect(defined(shaftsGlsl, "beamAt")).toBe(1);
});
