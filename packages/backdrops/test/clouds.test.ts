import { expect, test } from "bun:test";
import { cloudsOverSky, weatherClouds } from "../src/parts/clouds/sky";
import {
	COVER,
	DETAIL,
	SHAPE,
	cloudMarchFragment,
	cloudOffsets,
} from "../src/parts/clouds/volume";
import {
	defaultTrainChoice,
	type TrainChoice,
} from "../src/themes/train/environment";
import { skyFragment as trainSky } from "../src/parts/climate/glsl";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";
import { skyFragment as walkSky } from "../src/themes/walk/nature/shaders";

const noon = new Date(2026, 6, 1, 12);
const cloudsIn = (
	weather: TrainChoice["weather"],
	season = "summer" as const,
) =>
	weatherClouds(
		atmosphere(inputsOf(noon, { ...defaultTrainChoice, weather, season })),
	);

test("the worse the weather, the more, the lower and the thicker the clouds", () => {
	const [clear, fine, cloudy, rain] = [
		cloudsIn("clear"),
		cloudsIn("fine"),
		cloudsIn("cloudy"),
		cloudsIn("rain"),
	];
	expect(clear.cover).toBeLessThan(fine.cover);
	expect(fine.cover).toBeLessThan(0.35);
	expect(cloudy.cover).toBeGreaterThan(0.7);
	expect(rain.cover).toBeGreaterThanOrEqual(cloudy.cover);
	expect(rain.base).toBeLessThan(fine.base);
	expect(rain.top - rain.base).toBeGreaterThan(fine.top - fine.base);
	// No cirrus is seen through a closed sky; fog closes it too.
	expect(rain.cirrus).toBeCloseTo(0);
	expect(cloudsIn("fog").cover).toBeGreaterThan(0.6);
	for (const layer of [clear, fine, cloudy, rain]) {
		// The clouds stay well over the highest hills one walks on.
		expect(layer.base).toBeGreaterThan(700);
		// The billows go a whole number of times into the noise's turn: no seam.
		expect(Number.isInteger(SHAPE / layer.billow)).toBe(true);
	}
});

test("the noises come round whole, however far the scene has gone or the clouds have drifted", () => {
	expect(Number.isInteger(COVER / SHAPE)).toBe(true);
	expect(Number.isInteger(SHAPE / DETAIL)).toBe(true);
	const near = cloudOffsets([300, -700], [40, 15]);
	const far = cloudOffsets([300 + COVER * 40, -700 - COVER * 9], [40, 15]);
	for (const key of ["cover", "shape", "detail"] as const)
		near[key].forEach((v, i) => {
			expect(v).toBeGreaterThanOrEqual(0);
			expect(v).toBeLessThan(1);
			expect(far[key][i]).toBeCloseTo(v);
		});
	// Drifting on by some metres is the same as the scene standing as far back.
	expect(cloudOffsets([260, -715], [0, 0]).cover[0]).toBeCloseTo(near.cover[0]);
});

test("behind a sky the clouds are marched as in the flight, but end only on what is told of there, and thin into the sky", () => {
	const over = cloudMarchFragment("");
	const behind = cloudMarchFragment("", true);
	expect(over).toContain("texelFetch(uScene");
	expect(over).toContain("mix(lit, haze");
	expect(behind).toContain("nearness > 0.0 ? 1.0 / nearness : 1e9");
	expect(over).not.toContain("uClear");
	expect(behind).not.toContain("haze = ");
	expect(behind).toContain("1.0 - hidden");
	// The train window's sky and the walk's both lay them over their own colours.
	for (const sky of [trainSky, walkSky]) {
		expect(sky).toContain(cloudsOverSky.trim());
		expect(sky).toContain("cloudsOverSky(colour, vScreen * 0.5 + 0.5)");
	}
});
