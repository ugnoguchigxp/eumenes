import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import type {} from "./avatar-ribbons.fixture";

let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-ribbons-"));
	// The fixture never opens audio input/output: the ribbons' loudness is covered by the fixed tests.
	execFileSync(
		"bun",
		[
			"--eval",
			`
 const result = await Bun.build({entrypoints:["tests/browser/avatar-ribbons.fixture.tsx"],outdir:${JSON.stringify(directory)},target:"browser",format:"esm",define:{"process.env.NODE_ENV":JSON.stringify("development")},plugins:[{name:"unused-audio-workers",setup(b){
 b.onResolve({filter:/recorder.worklet.ts\\?worker&url$/},()=>({path:"recorder-url",namespace:"unused-worker"}));
 b.onResolve({filter:/vad.worker.ts\\?worker$/},()=>({path:"vad-worker",namespace:"unused-worker"}));
 b.onLoad({filter:/recorder-url/,namespace:"unused-worker"},()=>({contents:'export default "/unused-recorder.js";',loader:"js"}));
 b.onLoad({filter:/vad-worker/,namespace:"unused-worker"},()=>({contents:'export default class extends Worker { constructor(){super("/unused-vad.js");} }',loader:"js"}));
 }}]});if(!result.success)throw new Error(result.logs.join("\\n"));
 `,
		],
		{ stdio: "pipe" },
	);
});
test.afterAll(() => {
	if (directory) rmSync(directory, { recursive: true, force: true });
});

const host = ".avatar-background";
const ribbons = `${host} canvas.avatar-ribbons`;

/**
 * The colour of the ribbons in the area (the mean of every bright, coloured pixel), how many such
 * pixels there are, and the picture itself for a later comparison.
 */
async function look(page: Page, name: string) {
	const picture = await page
		.locator(host)
		.screenshot({ path: `test-results/ribbons-${name}.png` });
	const pixels = await sharp(picture).removeAlpha().raw().toBuffer();
	const sum = [0, 0, 0];
	let lit = 0;
	let dark = 0;
	for (let i = 0; i < pixels.length; i += 3) {
		const most = Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
		if (most < 90) dark++;
		const least = Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
		// Bright and coloured: not the dark area, and not the panel's white lettering.
		if (most < 110 || most - least < 35) continue;
		lit++;
		for (let c = 0; c < 3; c++) sum[c]! += pixels[i + c]!;
	}
	return {
		picture,
		lit,
		dark,
		red: sum[0]! / Math.max(1, lit),
		green: sum[1]! / Math.max(1, lit),
		blue: sum[2]! / Math.max(1, lit),
	};
}

test("ribbons of light follow feeling, tone and state behind the model, apart from colour and image", async ({
	playwright,
}) => {
	// Each look is given time to ease in before it is pictured.
	test.setTimeout(120_000);
	const browser = await playwright.chromium.launch({
		args: [
			"--mute-audio",
			"--use-gl=angle",
			process.platform === "darwin"
				? "--use-angle=metal"
				: "--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	});
	const page = await browser.newPage({
		viewport: { width: 1000, height: 700 },
	});
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	try {
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-ribbons.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__avatar_ribbons__", {
			waitUntil: "domcontentloaded",
		});
		await page.addStyleTag({
			content: readFileSync(
				join(directory, "avatar-ribbons.fixture.css"),
				"utf8",
			),
		});
		await expect(page.locator(host)).toHaveAttribute(
			"data-avatar-state",
			"ready",
		);
		// One canvas of their own, behind the model's and inside the same area.
		await expect(page.locator(ribbons)).toHaveCount(1);
		await expect(page.locator(`${host} canvas`)).toHaveCount(2);
		expect(
			await page
				.locator(ribbons)
				.evaluate((canvas) => getComputedStyle(canvas).zIndex),
		).toBe("-1");

		const scene = (next: Parameters<Window["ribbonScene"]>[0]) =>
			page.evaluate((value) => window.ribbonScene(value), next);
		const speak = (emotion: string | undefined, tone: string, key: string) =>
			scene({
				phase: "neutral",
				cue: {
					key,
					gestureKey: key,
					motion: "speaking",
					speaking: true,
					...(emotion ? { emotion } : {}),
					tone,
				} as never,
			});

		await page.waitForTimeout(2500);
		const rest = await look(page, "rest");
		expect(rest.lit).toBeGreaterThan(1500);
		// They fly: the same resting scene is not the same picture a moment later.
		await page.waitForTimeout(700);
		expect((await look(page, "rest-later")).picture.equals(rest.picture)).toBe(
			false,
		);

		await speak("joy", "bright", "voice:1");
		await page.waitForTimeout(2500);
		const joy = await look(page, "joy-bright");
		// Every ribbon between yellow and pink.
		expect(joy.lit).toBeGreaterThan(1500);
		expect(joy.red).toBeGreaterThan(joy.blue + 25);

		await speak("sadness", "soft", "voice:2");
		await page.waitForTimeout(2500);
		const sad = await look(page, "sadness-soft");
		// Deep blue.
		expect(sad.blue).toBeGreaterThan(sad.red + 25);

		await speak("curiosity", "natural", "voice:3");
		await page.waitForTimeout(2500);
		const curious = await look(page, "curiosity");
		// Teal to sky blue.
		expect(curious.green).toBeGreaterThan(curious.red + 25);

		await speak("anger", "firm", "voice:4");
		await page.waitForTimeout(2500);
		await look(page, "anger-firm");

		// Long enough for the ribbons to be drawn into the ring above the head.
		await scene({ cue: null, phase: "thinking" });
		await page.waitForTimeout(4500);
		await look(page, "thinking");
		await scene({ cue: null, phase: "listening" });
		await page.waitForTimeout(2000);
		await look(page, "listening");

		// Over a chosen colour and over an image the ribbons are still there, and neither is replaced.
		await scene({ color: "#f4e8d8", phase: "neutral", theme: "none" });
		await expect(page.locator(ribbons)).toHaveCount(0);
		const bare = await look(page, "light-colour-bare");
		// New ribbons come in see-through, in their colours: no dark bands over a light area.
		await scene({ theme: "ribbons", strength: "standard" });
		await page.waitForTimeout(250);
		expect((await look(page, "light-colour-coming-in")).dark).toBeLessThan(
			bare.dark + 400,
		);
		await speak("joy", "natural", "voice:5");
		await page.waitForTimeout(2500);
		await look(page, "joy-on-light-colour");
		await expect(page.locator(host)).toHaveCSS(
			"background-color",
			"rgb(244, 232, 216)",
		);
		await scene({ color: null });

		// Their own choice in the panel: the background's reset leaves it alone.
		await page.getByText("モデルの表示調整").click();
		const choice = (name: string) =>
			page
				.getByRole("group", { name: "背景テーマ" })
				.getByRole("button", { name, exact: true });
		await expect(choice("光のリボン")).toHaveAttribute("aria-pressed", "true");
		await expect(choice("標準")).toHaveAttribute("aria-pressed", "true");
		await page.locator('input[aria-label="背景色"]').fill("#203040");
		await page.getByRole("button", { name: "既定の背景" }).click();
		await expect(choice("標準")).toHaveAttribute("aria-pressed", "true");
		await expect(page.locator(ribbons)).toHaveCount(1);
		await choice("なし").click();
		await expect(page.locator(ribbons)).toHaveCount(0);
		await expect(page.locator(`${host} canvas`)).toHaveCount(1);
		await page.waitForTimeout(300);
		const none = await look(page, "none");
		await page.waitForTimeout(500);
		expect((await look(page, "none-later")).picture.equals(none.picture)).toBe(
			true,
		);
		await choice("光のリボン").click();
		await choice("豊か").click();
		await expect(page.locator(ribbons)).toHaveCount(1);
		await page.waitForTimeout(2500);
		const rich = await look(page, "joy-rich");
		expect(rich.lit).toBeGreaterThan(none.lit + 1500);
		expect(rich.red).toBeGreaterThan(rich.blue + 25);
		await page.getByText("モデルの表示調整").click();

		// Reduced motion: nothing flows, yet the colour still follows the feeling and then rests.
		await page.emulateMedia({ reducedMotion: "reduce" });
		await scene({ cue: null, phase: "neutral" });
		await page.waitForTimeout(6000);
		const still = await look(page, "reduced-rest");
		await page.waitForTimeout(700);
		expect(
			(await look(page, "reduced-rest-later")).picture.equals(still.picture),
		).toBe(true);
		await speak("joy", "excited", "voice:6");
		await page.waitForTimeout(4000);
		const stillJoy = await look(page, "reduced-joy");
		// The same ribbons in the feeling's colours: the resting teal and blue are gone.
		expect(stillJoy.red).toBeGreaterThan(stillJoy.blue + 25);
		expect(stillJoy.red - stillJoy.blue).toBeGreaterThan(
			still.red - still.blue + 20,
		);
		await page.waitForTimeout(700);
		expect(
			(await look(page, "reduced-joy-later")).picture.equals(stillJoy.picture),
		).toBe(true);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});

const space = `${host} canvas.avatar-space`;
const models = `${host} canvas.avatar-space-models`;

/** With the sky hidden and the stand-in transparent, only the GLBs can light these pixels. */
async function modelPixels(page: Page) {
	const picture = await page.locator(host).screenshot({
		style: `${space}, .avatar-view-controls {visibility:hidden !important} ${host} {background:black !important}`,
	});
	const { data, info } = await sharp(picture)
		.removeAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	let side = 0;
	let below = 0;
	let lastRow = -1;
	let left = info.width;
	let right = 0;
	let middle = 0;
	for (let i = 0; i < data.length; i += 3) {
		if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) < 35) continue;
		const column = (i / 3) % info.width;
		left = Math.min(column, left);
		right = Math.max(column, right);
		const x = column / info.width;
		if (x < 0.3 || x > 0.7) {
			// The ship and the larger model have a band of empty sky between them.
			const row = Math.floor(i / 3 / info.width);
			if (below || (lastRow >= 0 && row - lastRow > 20)) below++;
			else side++;
			lastRow = row;
		} else middle++;
	}
	return { side, below, middle, width: Math.max(0, right - left + 1) };
}

/** The whole area: its mean colour, and how many pixels are lit and how many are all but white. */
async function sky(page: Page, name: string) {
	const picture = await page
		.locator(host)
		.screenshot({ path: `test-results/space-${name}.png` });
	const pixels = await sharp(picture).removeAlpha().raw().toBuffer();
	const sum = [0, 0, 0];
	let lit = 0;
	let white = 0;
	for (let i = 0; i < pixels.length; i += 3) {
		for (let c = 0; c < 3; c++) sum[c]! += pixels[i + c]!;
		if (Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) >= 110) lit++;
		if (Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) >= 245) white++;
	}
	const count = pixels.length / 3;
	return {
		picture,
		lit,
		white: white / count,
		red: sum[0]! / count,
		green: sum[1]! / count,
		blue: sum[2]! / count,
	};
}

test("the voyage through space is a theme of its own: stars and worlds, a jump to another system, never with the ribbons", async ({
	playwright,
}) => {
	// A jump takes six and a half seconds, and each picture waits for its part of it.
	test.setTimeout(180_000);
	const browser = await playwright.chromium.launch({
		args: [
			"--mute-audio",
			"--use-gl=angle",
			process.platform === "darwin"
				? "--use-angle=metal"
				: "--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	});
	const page = await browser.newPage({
		viewport: { width: 1000, height: 700 },
	});
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	const requested: string[] = [];
	try {
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (/^\/backdrops\/[A-Za-z]+\.glb$/.test(path)) {
				requested.push(path);
				return route.fulfill({
					path: resolve("web/public", "." + path),
					contentType: "model/gltf-binary",
				});
			}
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-ribbons.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		// The same voyage every time: its first two systems are known to look different.
		await page.goto("http://127.0.0.1/__avatar_space__?seed=1", {
			waitUntil: "domcontentloaded",
		});
		await page.addStyleTag({
			content: readFileSync(
				join(directory, "avatar-ribbons.fixture.css"),
				"utf8",
			),
		});
		await expect(page.locator(host)).toHaveAttribute(
			"data-avatar-state",
			"ready",
		);
		const scene = (next: Parameters<Window["ribbonScene"]>[0]) =>
			page.evaluate((value) => window.ribbonScene(value), next);
		// A light colour is chosen, with the ribbons over it.
		await scene({ color: "#f4e8d8", theme: "ribbons", strength: "standard" });
		await expect(page.locator(ribbons)).toHaveCount(1);
		const light = await sky(page, "light-colour");
		expect(light.red).toBeGreaterThan(180);
		expect(requested).toEqual([]);
		await expect(page.locator(models)).toHaveCount(0);

		// One theme at a time, chosen in the panel: space takes the ribbons away and covers the colour.
		await page.getByText("モデルの表示調整").click();
		const choice = (name: string) =>
			page
				.getByRole("group", { name: "背景テーマ" })
				.getByRole("button", { name, exact: true });
		await choice("宇宙旅行").click();
		await expect(choice("宇宙旅行")).toHaveAttribute("aria-pressed", "true");
		await expect(
			page.getByRole("group", { name: "光のリボンの強さ" }),
		).toHaveCount(0);
		await expect(page.locator(space)).toHaveCount(1);
		await expect(page.locator(ribbons)).toHaveCount(0);
		await page.getByText("モデルの表示調整").click();
		await page.waitForTimeout(1500);
		await expect(
			page.locator(`${space} + canvas.avatar-space-models`),
		).toHaveCount(1);
		await expect
			.poll(async () => (await modelPixels(page)).side)
			.toBeGreaterThan(1000);
		// At both stops the small ship is below the facility or cruiser.
		const departing = await modelPixels(page);
		expect(departing.below).toBeGreaterThan(100);
		expect(departing.middle).toBe(0);
		expect(requested.slice().sort()).toEqual([
			"/backdrops/Courier.glb",
			"/backdrops/Cruiser.glb",
		]);
		const coasting = await sky(page, "coast");
		// Dark space with a lit world in it, and nothing glaring.
		expect(coasting.red + coasting.green + coasting.blue).toBeLessThan(185);
		expect(coasting.lit).toBeGreaterThan(3000);
		expect(coasting.white).toBeLessThan(0.002);
		// The chosen colour is still the saved one: space only covers it.
		expect(
			await page
				.locator(host)
				.evaluate((element) => (element as HTMLElement).style.background),
		).toContain("244, 232, 216");

		// A jump: the tunnel of pale blue light fills the area, and it is never white.
		await page.evaluate(() => window.spaceJump());
		await page.waitForFunction((selector) => {
			const opacity = Number(
				document.querySelector<HTMLElement>(selector)?.style.opacity,
			);
			return opacity > 0 && opacity < 0.61;
		}, models);
		await sky(page, "charge");
		await expect(page.locator(models)).toHaveCSS("opacity", "0");
		await page.waitForTimeout(1300);
		const tunnel = await sky(page, "tunnel");
		expect(tunnel.blue).toBeGreaterThan(tunnel.red + 25);
		expect(tunnel.blue).toBeGreaterThan(coasting.blue + 50);
		expect(tunnel.white).toBeLessThan(0.002);
		// Then another system: the sky is dark again and the worlds are not the ones left behind.
		await page.waitForFunction(
			(selector) =>
				Number(document.querySelector<HTMLElement>(selector)?.style.opacity) >
				0.35,
			models,
		);
		await sky(page, "arrival");
		await page.waitForTimeout(3000);
		expect(requested.slice(2).sort()).toEqual([
			"/backdrops/Colony.glb",
			"/backdrops/Tug.glb",
		]);
		const fleet = await modelPixels(page);
		expect(fleet.side).toBeGreaterThan(1000);
		expect(fleet.below).toBeGreaterThan(100);
		expect(fleet.middle).toBe(0);
		const arrived = await sky(page, "arrived");
		expect(arrived.blue).toBeLessThan(tunnel.blue - 30);
		expect(Math.abs(arrived.lit - coasting.lit)).toBeGreaterThan(2000);
		expect(arrived.white).toBeLessThan(0.002);

		// With reduced motion one picture stays, and no jump is shown.
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.waitForTimeout(800);
		const still = await sky(page, "reduced");
		await page.evaluate(() => window.spaceJump());
		await page.waitForTimeout(1500);
		expect(
			(await sky(page, "reduced-later")).picture.equals(still.picture),
		).toBe(true);
		await page.emulateMedia({ reducedMotion: "no-preference" });

		// The ribbons take space away; "なし" leaves the model's canvas alone.
		await page.getByText("モデルの表示調整").click();
		await choice("光のリボン").click();
		await expect(page.locator(space)).toHaveCount(0);
		await expect(page.locator(models)).toHaveCount(0);
		await expect(page.locator(ribbons)).toHaveCount(1);
		await expect(choice("標準")).toHaveAttribute("aria-pressed", "true");
		await choice("なし").click();
		await expect(page.locator(ribbons)).toHaveCount(0);
		await expect(page.locator(`${host} canvas`)).toHaveCount(1);
		await page.getByText("モデルの表示調整").click();

		// A different voyage starts with a gate. Its first jump ends beside the collectors.
		await page.evaluate(() => history.replaceState(null, "", "?seed=3"));
		await scene({ theme: "space" });
		await expect
			.poll(async () => (await modelPixels(page)).side)
			.toBeGreaterThan(1000);
		const gate = await modelPixels(page);
		expect(gate.width).toBeLessThan(150);
		expect(gate.middle).toBe(0);
		await page.evaluate(() => window.spaceJump());
		await expect(page.locator(models)).toHaveCSS("opacity", "0");
		await expect
			.poll(async () => (await modelPixels(page)).width)
			.toBeGreaterThan(150);
		await page.waitForTimeout(1800);
		const swarm = await modelPixels(page);
		expect(swarm.middle).toBe(0);
		expect(swarm.width).toBeGreaterThan(160);
		expect(swarm.width).toBeLessThan(205);
		expect(requested.slice(4).sort()).toEqual([
			"/backdrops/Courier.glb",
			"/backdrops/Gate.glb",
			"/backdrops/Swarm.glb",
		]);
		expect((await sky(page, "swarm")).white).toBeLessThan(0.002);
		await scene({ theme: "none" });
		await expect(page.locator(models)).toHaveCount(0);
		await page.evaluate(() => history.replaceState(null, "", "?seed=1"));

		// A failed model download must leave the same sky visible, even with the loop at rest.
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.route("**/backdrops/*.glb", (route) => route.abort());
		await scene({ theme: "space" });
		await expect(page.locator(models)).toHaveCount(1);
		const withoutFleet = await sky(page, "missing-models");
		expect(withoutFleet.blue).toBeLessThan(tunnel.blue - 30);
		expect(withoutFleet.lit).toBeGreaterThan(3000);
		expect(await modelPixels(page)).toEqual({
			side: 0,
			below: 0,
			middle: 0,
			width: 0,
		});
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});

test("a 3D figure stands in front of the ribbons and picks up a little of their light", async ({
	playwright,
}) => {
	test.skip(
		!existsSync("web/public/avatars/maid.glb"),
		"The 3D model is not installed.",
	);
	// A software renderer draws the model slowly, and slower still beside other work on the machine.
	test.setTimeout(300_000);
	const browser = await playwright.chromium.launch({
		args: [
			"--mute-audio",
			"--use-gl=angle",
			process.platform === "darwin"
				? "--use-angle=metal"
				: "--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	});
	// Reduced motion keeps the figure still, so two pictures differ only by the ribbons and their light.
	const page = await browser.newPage({
		viewport: { width: 900, height: 700 },
		reducedMotion: "reduce",
	});
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	try {
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path.startsWith("/avatars/"))
				return route.fulfill({ path: resolve("web/public", "." + path) });
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-ribbons.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__avatar_ribbons__?glb", {
			waitUntil: "domcontentloaded",
		});
		await page.addStyleTag({
			content: readFileSync(
				join(directory, "avatar-ribbons.fixture.css"),
				"utf8",
			),
		});
		await expect(page.locator(host)).toHaveAttribute(
			"data-avatar-state",
			"ready",
			{ timeout: 180_000 },
		);
		const figure = page.locator(`${host} canvas:not(.avatar-ribbons)`);
		const scene = (next: Parameters<Window["ribbonScene"]>[0]) =>
			page.evaluate((value) => window.ribbonScene(value), next);
		/** The apron: opaque, so nothing behind the figure shows through it. */
		const apron = async (name: string) =>
			sharp(
				await page
					.locator(host)
					.screenshot({ path: `test-results/ribbons-glb-${name}.png` }),
			)
				.extract({ left: 420, top: 300, width: 60, height: 80 })
				.raw()
				.toBuffer();
		const red = (pixels: Buffer) => {
			let sum = 0;
			for (let i = 0; i < pixels.length; i += 3) sum += pixels[i]!;
			return sum / (pixels.length / 3);
		};

		await scene({ theme: "none" });
		await page.waitForTimeout(1500);
		await expect(page.locator(ribbons)).toHaveCount(0);
		await expect(figure).toHaveCount(1);
		const plain = await apron("none");

		await scene({
			theme: "ribbons",
			strength: "rich",
			cue: {
				key: "voice:1",
				motion: "speaking",
				speaking: true,
				emotion: "joy",
				tone: "natural",
			} as never,
		});
		await page.waitForTimeout(6000);
		await expect(page.locator(ribbons)).toHaveCount(1);
		// The figure itself is lit a little differently: slightly, never a recolouring.
		const lit = await apron("joy");
		expect(lit.equals(plain)).toBe(false);
		expect(Math.abs(red(lit) - red(plain))).toBeLessThan(12);

		// Without the ribbons the figure is drawn exactly as it was.
		await scene({ theme: "none", cue: null });
		await page.waitForTimeout(1500);
		expect((await apron("none-again")).equals(plain)).toBe(true);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
