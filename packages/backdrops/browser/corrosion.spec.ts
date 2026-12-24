import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { corrosionGlsl } from "../src/parts/corrosion/glsl";
import {
	corrosionDefaults,
	corrosionFeatures,
	corrosionPresets,
	corrosionWith,
} from "../src/parts/corrosion/kinds";
import type { Asked, PresetName, View } from "./corrosion.fixture";
import { evidencePath } from "./evidence";

test.use({
	launchOptions: {
		args: [
			"--mute-audio",
			"--use-gl=angle",
			process.platform === "darwin"
				? "--use-angle=metal"
				: "--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	},
});

let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-corrosion-"));
	execFileSync(
		"bun",
		[
			"build",
			join(import.meta.dirname, "corrosion.fixture.ts"),
			"--target=browser",
			"--format=iife",
			`--outfile=${join(directory, "corrosion.js")}`,
		],
		{ stdio: "pipe" },
	);
});
test.afterAll(() => rmSync(directory, { recursive: true, force: true }));

async function open(page: Page) {
	await page.setContent("<body></body>");
	await page.addScriptTag({ path: join(directory, "corrosion.js") });
}

let complaints: string[];
test.beforeEach(async ({ page }) => {
	complaints = [];
	page.on("console", (message) => {
		if (message.type() === "error") complaints.push(message.text());
	});
	page.on("pageerror", (error) => complaints.push(error.message));
	await open(page);
});
test.afterEach(() => expect(complaints).toEqual([]));

/** Draws what is asked for, with no complaint from the graphics card. */
async function draw(page: Page, asked: Asked) {
	const { url, error, shells } = await page.evaluate(
		(asked) => window.corrosion.show(asked),
		asked,
	);
	expect(error).toBe(0);
	return { picture: Buffer.from(url.split(",")[1]!, "base64"), shells };
}
/** The share of two pictures' pixels that are plainly not alike. */
async function unlike(a: Buffer, b: Buffer) {
	const [one, two] = await Promise.all(
		[a, b].map((each) => sharp(each).removeAlpha().raw().toBuffer()),
	);
	let many = 0;
	for (let i = 0; i < one!.length; i += 3)
		if ([0, 1, 2].some((k) => Math.abs(one![i + k]! - two![i + k]!) > 12))
			many++;
	return (many * 3) / one!.length;
}

for (const name of Object.keys(corrosionPresets) as PresetName[])
	test(`${name}, on the ship, the ball, the box and the pipe`, async ({
		page,
	}) => {
		const preset = corrosionPresets[name];
		for (const view of ["all", "ship", "box", "ball"] as View[]) {
			const { picture, shells } = await draw(page, {
				...preset,
				view,
				sunken: name === "Sunken Relic",
			});
			const file = evidencePath(
				`avatar-corrosion/${name.toLowerCase().match(/\w+/g)!.join("-")}-${view}.png`,
			);
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(file, picture);
			expect(shells > 0).toBe(preset.features.barnacles);
		}
	});

test("what has not weathered is unmarked", async ({ page }) => {
	const size: [number, number] = [800, 440];
	for (const features of [
		corrosionWith(),
		corrosionWith("paintPeeling", "streaks", "corrosionHoles", "barnacles"),
	]) {
		const { picture, shells } = await draw(page, {
			features,
			values: { weatheringAmount: 0 },
			view: "side",
			size,
		});
		expect(shells).toBe(0);
		// The ship's side fills the upper half: from one pixel to the next it hardly changes.
		const raw = await sharp(picture)
			.extract({ left: 0, top: 0, width: size[0], height: size[1] / 2 })
			.greyscale()
			.raw()
			.toBuffer();
		let most = 0;
		for (let i = 1; i < raw.length; i++)
			if (i % size[0]) most = Math.max(most, Math.abs(raw[i]! - raw[i - 1]!));
		expect(most).toBeLessThan(8);
	}
});

test("every feature shows by itself, and leaves no trace once it is off again", async ({
	page,
}) => {
	const values = { weatheringAmount: 1, waterlineHeight: 1 };
	const size: [number, number] = [640, 360];
	const at = (...on: (typeof corrosionFeatures)[number][]) =>
		draw(page, { features: corrosionWith(...on), values, view: "all", size });
	const { picture: rust } = await at();
	for (const feature of corrosionFeatures) {
		const { picture } = await at(feature);
		expect(await unlike(rust, picture), feature).toBeGreaterThan(0.01);
		expect(await unlike(rust, (await at()).picture), feature).toBe(0);
	}
});

test("nothing grows where there is to be none of it", async ({ page }) => {
	// Seen from close by: from afar the patterns are too even for a stray speck.
	for (const view of ["side", "plate", "close"] as View[]) {
		const at = async (...on: (typeof corrosionFeatures)[number][]) =>
			(
				await draw(page, {
					features: corrosionWith(...on),
					values: { algaeAmount: 0, wetness: 0, saltCrustAmount: 0 },
					view,
				})
			).picture;
		expect(await unlike(await at(), await at("marineSurface")), view).toBe(0);
	}
});

test("barnacles heed the values after the holes were off for a while", async ({
	page,
}) => {
	const at = async (holeThreshold: number, holes: boolean) =>
		(
			await draw(page, {
				features: { ...corrosionWith("barnacles"), corrosionHoles: holes },
				values: {
					weatheringAmount: 1,
					rustAmount: 1,
					barnacleAmount: 1,
					holeThreshold,
				},
				view: "all",
				size: [640, 360],
			})
		).picture;
	await at(1, true);
	await at(1, false);
	const after = await at(0.4, true);
	await open(page);
	expect(await unlike(await at(0.4, true), after)).toBe(0);
});

test("a shape that comes without normals rusts as one that has them", async ({
	page,
}) => {
	const at = async (bare: boolean) => {
		await page.evaluate((bare) => window.corrosion.flatten(bare), bare);
		return (
			await draw(page, {
				features: corrosionWith("paintPeeling", "streaks"),
				values: {},
				view: "box",
				size: [640, 360],
			})
		).picture;
	};
	expect(await unlike(await at(false), await at(true))).toBeLessThan(0.02);
});

test("the page does not shine through round the holes", async ({ page }) => {
	const { features, values } = corrosionPresets["Peeling Industrial"];
	const { picture } = await draw(page, { features, values, view: "plate" });
	const { channels } = await sharp(picture).ensureAlpha().stats();
	expect(channels[3]!.min).toBe(255);
});

test("no barnacle hangs in the air where the plate has gone", async ({
	page,
}) => {
	const at = async (...on: (typeof corrosionFeatures)[number][]) =>
		(
			await draw(page, {
				features: corrosionWith(...on),
				// With holes, next to nothing is left.
				values: {
					weatheringAmount: 1,
					rustAmount: 1,
					holeThreshold: 0,
					barnacleAmount: 1,
				},
				view: "all",
				size: [640, 360],
			})
		).picture;
	const grown = await unlike(await at(), await at("barnacles"));
	const hanging = await unlike(
		await at("corrosionHoles"),
		await at("corrosionHoles", "barnacles"),
	);
	expect(grown).toBeGreaterThan(0.1);
	expect(hanging).toBeLessThan(0.05 * grown);
});

/**
 * Every way of turning the features on and off, its values given live and worked in, read by the
 * graphics card's own compiler. (Drawn by it they would take minutes; the tests above draw each
 * feature and each preset.)
 */
test("the graphics card reads every way of turning the features on and off", async ({
	page,
}) => {
	const ways = Array.from(
		{ length: 1 << corrosionFeatures.length },
		(_, bits) =>
			corrosionWith(...corrosionFeatures.filter((_, i) => bits & (1 << i))),
	).flatMap((features) => [
		corrosionGlsl(features),
		corrosionGlsl(features, corrosionDefaults),
	]);
	const said = await page.evaluate((ways) => {
		const gl = document.createElement("canvas").getContext("webgl2")!;
		return ways.flatMap((code) => {
			const shader = gl.createShader(gl.FRAGMENT_SHADER)!;
			gl.shaderSource(
				shader,
				`#version 300 es
precision highp float;
precision highp int;
in vec3 vAt;
out vec4 oColour;
${code}
void main() {
	Corrodible place = Corrodible(vAt, vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), vAt.y, 0.0, 1.0, fwidth(vAt.x), vec3(0.0));
	Corroded c = corrode(place, vec3(0.5), 0.0, 0.5);
	oColour = vec4(c.colour * c.open + c.slope + c.metal + c.rough, c.solid);
}`,
			);
			gl.compileShader(shader);
			const fine = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
			const log = fine ? [] : [gl.getShaderInfoLog(shader)];
			gl.deleteShader(shader);
			return log;
		});
	}, ways);
	expect(ways).toHaveLength(256);
	expect(said).toEqual([]);
});

test("the graphics card draws all the features at once", async ({ page }) => {
	await draw(page, {
		features: corrosionWith(...corrosionFeatures),
		values: {},
		view: "all",
		size: [320, 180],
	});
});
