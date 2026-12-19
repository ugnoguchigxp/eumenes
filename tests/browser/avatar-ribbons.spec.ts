import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";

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
const train = `${host} canvas.avatar-train`;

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
			if (below || (lastRow >= 0 && row - lastRow > 4)) below++;
			else side++;
			lastRow = row;
		} else middle++;
	}
	return {
		side,
		below,
		middle,
		width: Math.max(0, right - left + 1),
		main: largestWidth(data, info.width, info.height),
	};
}

/**
 * The width of the largest craft in the picture: the lit pixels in blocks of 4, joined across
 * gaps of up to one block (the collectors of a swarm stand apart), the most pixels winning. The
 * ships and the facilities further off are smaller and stand well apart from it.
 */
function largestWidth(data: Buffer, width: number, height: number) {
	const size = 4;
	const across = Math.ceil(width / size);
	const down = Math.ceil(height / size);
	const lit = new Int32Array(across * down);
	for (let i = 0; i < data.length; i += 3) {
		if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) < 35) continue;
		const pixel = i / 3;
		const block =
			Math.floor(pixel / width / size) * across +
			Math.floor((pixel % width) / size);
		lit[block]!++;
	}
	const seen = new Uint8Array(lit.length);
	let best = { count: 0, width: 0 };
	for (let start = 0; start < lit.length; start++) {
		if (!lit[start] || seen[start]) continue;
		seen[start] = 1;
		const queue = [start];
		let count = 0;
		let left = across;
		let right = -1;
		while (queue.length) {
			const block = queue.pop()!;
			const x = block % across;
			const y = Math.floor(block / across);
			count += lit[block]!;
			left = Math.min(left, x);
			right = Math.max(right, x);
			for (let dy = -2; dy <= 2; dy++) {
				for (let dx = -2; dx <= 2; dx++) {
					const nx = x + dx;
					const ny = y + dy;
					if (nx < 0 || ny < 0 || nx >= across || ny >= down) continue;
					const next = ny * across + nx;
					if (!lit[next] || seen[next]) continue;
					seen[next] = 1;
					queue.push(next);
				}
			}
		}
		if (count > best.count) best = { count, width: (right - left + 1) * size };
	}
	return best.width;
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
			// Nothing of the voyage is a file: any model asked for is a mistake.
			if (path.endsWith(".glb")) {
				requested.push(path);
				return route.abort();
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
		// The cruiser and the courier are built in the page: no file is fetched for them.
		expect(requested).toEqual([]);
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
		expect(requested).toEqual([]);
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
		// Other craft of the system are about too: the gate is the largest of them.
		await expect
			.poll(async () => {
				const { side, below } = await modelPixels(page);
				return side + below;
			})
			.toBeGreaterThan(1000);
		const gate = await modelPixels(page);
		expect(gate.main).toBeLessThan(150);
		expect(gate.middle).toBe(0);
		await page.evaluate(() => window.spaceJump());
		await expect(page.locator(models)).toHaveCSS("opacity", "0");
		// Close by, the swarm is several times wider than it is far off (about 36 pixels). Only its
		// collectors in one piece are measured: a few stand apart, beside ships of the system.
		await expect
			.poll(async () => (await modelPixels(page)).main)
			.toBeGreaterThan(90);
		await page.waitForTimeout(1800);
		const swarm = await modelPixels(page);
		expect(swarm.middle).toBe(0);
		// The collectors lie a little inside the swarm's outer edge: narrower than its full span.
		expect(swarm.main).toBeGreaterThan(90);
		expect(swarm.main).toBeLessThan(205);
		// Every facility and ship, the swarm too, is built in the page: no file is fetched.
		expect(requested).toEqual([]);
		expect((await sky(page, "swarm")).white).toBeLessThan(0.002);
		await scene({ theme: "none" });
		await expect(page.locator(models)).toHaveCount(0);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});

test("the train window is a theme of its own: a town passing under the local sky, never with the ribbons", async ({
	playwright,
}) => {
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
			if (new URL(route.request().url()).pathname === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-ribbons.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		// Noon in the middle of a town on a known line.
		await page.goto("http://127.0.0.1/__avatar_train__?hour=12&start=4400", {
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
		await page.getByText("モデルの表示調整").click();
		const choice = (name: string) =>
			page
				.getByRole("group", { name: "背景テーマ" })
				.getByRole("button", { name, exact: true });
		await choice("車窓").click();
		await expect(choice("車窓")).toHaveAttribute("aria-pressed", "true");
		await expect(page.locator(train)).toHaveCount(1);
		await expect(page.locator(ribbons)).toHaveCount(0);
		await expect(page.locator(space)).toHaveCount(0);
		await page.getByText("モデルの表示調整").click();
		await page.waitForTimeout(1500);
		const noon = await sky(page, "train-noon");
		// A lit town, in muted colours: nothing glaring. Tall buildings near the line hide much of
		// the sky, so the town is not as bright as an open view.
		expect(noon.lit).toBeGreaterThan(10_000);
		expect((noon.red + noon.green + noon.blue) / 3).toBeGreaterThan(62);
		expect(noon.white).toBeLessThan(0.002);
		expect(Math.max(noon.red, noon.green, noon.blue)).toBeLessThan(200);
		// The town passes the window.
		await page.waitForTimeout(600);
		const later = await sky(page, "train-noon-later");
		expect(later.picture.equals(noon.picture)).toBe(false);

		// The passenger's own time and weather: night chosen at noon turns the window dark over a
		// few seconds, and back to the clock's own light from the panel.
		const controls = page.getByRole("button", {
			name: "車窓の時刻・季節・天候",
		});
		await controls.click();
		await page.screenshot({
			path: evidencePath(
				"avatar-train-landscape-2026-12-18/train-controls.png",
			),
		});
		await page.getByRole("radio", { name: "夜", exact: true }).check();
		await page.getByRole("radio", { name: "雨", exact: true }).check();
		await page.waitForTimeout(7000);
		const chosen = await sky(page, "train-chosen-night-rain");
		expect(chosen.red + chosen.green + chosen.blue).toBeLessThan(
			(noon.red + noon.green + noon.blue) * 0.65,
		);
		await page.getByRole("button", { name: "自動に戻す" }).click();
		await controls.click();
		await page.waitForTimeout(7000);
		const back = await sky(page, "train-chosen-back");
		expect(back.red + back.green + back.blue).toBeGreaterThan(
			(chosen.red + chosen.green + chosen.blue) * 1.3,
		);

		// At night the same town is dark, with lit windows in it.
		await page.evaluate(() =>
			history.replaceState(null, "", "?hour=21&start=19200"),
		);
		const scene = (next: Parameters<Window["ribbonScene"]>[0]) =>
			page.evaluate((value) => window.ribbonScene(value), next);
		await scene({ theme: "none" });
		await expect(page.locator(train)).toHaveCount(0);
		await scene({ theme: "train" });
		await page.waitForTimeout(1500);
		const night = await sky(page, "train-night");
		expect(night.red + night.green + night.blue).toBeLessThan(
			(noon.red + noon.green + noon.blue) * 0.65,
		);
		expect(night.lit).toBeGreaterThan(2000);
		expect(night.white).toBeLessThan(0.002);

		// With reduced motion one picture stays.
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.waitForTimeout(800);
		const still = await sky(page, "train-reduced");
		await page.waitForTimeout(1200);
		expect(
			(await sky(page, "train-reduced-later")).picture.equals(still.picture),
		).toBe(true);
		// Chosen with reduced motion from the start, the one picture still shows the lit town.
		await scene({ theme: "none" });
		await expect(page.locator(train)).toHaveCount(0);
		await scene({ theme: "train" });
		await page.waitForTimeout(1500);
		const fresh = await sky(page, "train-reduced-fresh");
		expect(fresh.lit).toBeGreaterThan(2000);
		expect(Math.abs(fresh.lit - night.lit)).toBeLessThan(night.lit * 0.5);
		await page.emulateMedia({ reducedMotion: "no-preference" });

		// The ribbons take the window away.
		await page.getByText("モデルの表示調整").click();
		await choice("光のリボン").click();
		await expect(page.locator(train)).toHaveCount(0);
		await expect(page.locator(ribbons)).toHaveCount(1);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});

test("snow globe reveals the hall, keeps its season and stops taking gestures over chat", async ({
	playwright,
}) => {
	test.setTimeout(60_000);
	const browser = await playwright.chromium.launch({
		args: ["--mute-audio", "--enable-unsafe-swiftshader"],
	});
	const page = await browser.newPage({
		viewport: { width: 960, height: 608 },
		reducedMotion: "reduce",
	});
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	try {
		await page.route("http://127.0.0.1/**", (route) => {
			if (new URL(route.request().url()).pathname === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript",
					body: readFileSync(join(directory, "avatar-ribbons.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html",
				body: '<body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__avatar_globe__");
		await page.addStyleTag({
			content: readFileSync(
				join(directory, "avatar-ribbons.fixture.css"),
				"utf8",
			),
		});
		const globe = page.locator(host + " canvas.avatar-snow-globe");
		const toggle = page.getByText("モデルの表示調整");
		const controls = page.locator(".snow-globe-controls summary");
		const button = (name: string) =>
			page.getByRole("button", { name, exact: true });
		const snapshot = (name: string) =>
			page.locator(host).screenshot({
				path: evidencePath("avatar-snow-globe/" + name + ".png"),
			});
		const scene = (next: Parameters<Window["ribbonScene"]>[0]) =>
			page.evaluate((value) => window.ribbonScene(value), next);
		await toggle.click();
		await button("スノードーム").click();
		await expect(button("スノードーム")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		await expect(globe).toHaveCount(1);
		await expect(page.locator(ribbons)).toHaveCount(0);
		await expect(controls).toHaveCount(0);
		await toggle.click();
		await expect(globe).toHaveCSS("pointer-events", "auto");
		// A bright amber tower and its reflection, without the former horizontal band of snow.
		const sample = () =>
			globe.evaluate((element) => {
				const ctx = (element as HTMLCanvasElement).getContext("2d")!;
				const tower = ctx.getImageData(406, 180, 17, 200).data;
				const shore = ctx.getImageData(504, 481, 74, 7).data;
				let warm = 0,
					grey = 0;
				for (let i = 0; i < tower.length; i += 4)
					if (tower[i]! > 155 && tower[i + 2]! < 95) warm++;
				for (let i = 0; i < shore.length; i += 4)
					if (shore[i + 1]! > 90) grey++;
				return { warm, grey };
			});
		await expect.poll(async () => (await sample()).warm).toBeGreaterThan(250);
		expect((await sample()).grey).toBeLessThan(75);
		const city = await snapshot("winter");
		await page.waitForTimeout(240);
		expect((await snapshot("still")).equals(city)).toBe(true);
		const pullBack = button("視点を引く");
		await expect(pullBack).toBeInViewport();
		// With reduced motion a shake redistributes the snow but keeps the camera still.
		await globe.click({ position: { x: 210, y: 180 } });
		await page.waitForTimeout(160);
		expect((await snapshot("winter-shaken")).equals(city)).toBe(false);
		await expect(pullBack).toBeVisible();
		expect((await sample()).warm).toBeGreaterThan(250);
		// The lower edge works even to the side of the button.
		await globe.click({ position: { x: 751, y: 584 } });
		await expect(pullBack).toHaveCount(0);
		await expect.poll(async () => (await sample()).warm).toBeLessThan(250);
		const hall = await snapshot("winter-hall");
		await globe.click({ position: { x: 90, y: 240 } });
		await page.waitForTimeout(160);
		expect((await snapshot("hall-shaken")).equals(hall)).toBe(false);
		await expect(pullBack).toHaveCount(0);
		// On the shadow, outside the actual base.
		await globe.click({ position: { x: 480, y: 591 } });
		await page.waitForTimeout(160);
		await expect(pullBack).toHaveCount(0);
		await globe.click({ position: { x: 480, y: 278 } });
		await expect(pullBack).toBeVisible();
		await pullBack.click();
		await expect(pullBack).toHaveCount(0);
		await page.waitForTimeout(160);
		// In the brass and wood, below and to the side of the glass sphere.
		await globe.click({ position: { x: 640, y: 551 } });
		await expect(pullBack).toBeVisible();
		await pullBack.click();
		await controls.click();
		await expect(button("街へ戻る")).toBeVisible();
		await expect(button("冬の雪")).toHaveAttribute("aria-pressed", "true");
		await button("春の桜").click();
		await expect(button("春の桜")).toHaveAttribute("aria-pressed", "true");
		await snapshot("spring-controls");
		await page.keyboard.press("Escape");
		const spring = await snapshot("spring");
		expect(spring.equals(city)).toBe(false);
		await page.mouse.move(150, 230);
		await page.mouse.down();
		await page.mouse.move(500, 230, { steps: 3 });
		await page.mouse.up();
		await page.waitForTimeout(170);
		expect((await snapshot("turned")).equals(spring)).toBe(false);
		await controls.click();
		await expect(button("街へ戻る")).toBeVisible();
		await button("街へ戻る").click();
		await button("夏の蛍").click();
		await button("秋の落ち葉").click();
		await page.emulateMedia({ reducedMotion: "no-preference" });
		await button("揺らす").click();
		const moving = await snapshot("shaken");
		await page.waitForTimeout(340);
		expect((await snapshot("flying")).equals(moving)).toBe(false);
		await button("一時停止").click();
		await expect(button("再生")).toBeVisible();
		await page.waitForTimeout(160);
		const paused = await snapshot("paused");
		await page.waitForTimeout(240);
		expect((await snapshot("paused-later")).equals(paused)).toBe(true);
		await button("視点を引く").click();
		await scene({ interactive: false });
		await expect(controls).toHaveCount(0);
		await expect(pullBack).toHaveCount(0);
		await expect(globe).toHaveCSS("pointer-events", "none");
		await scene({ theme: "none" });
		await expect(globe).toHaveCount(0);
		await page.setViewportSize({ width: 360, height: 720 });
		await scene({ theme: "snow-globe", interactive: true });
		await controls.click();
		await expect(button("秋の落ち葉")).toHaveAttribute("aria-pressed", "true");
		await expect(button("街へ戻る")).toBeInViewport();
		await snapshot("portrait");
		await page.keyboard.press("Escape");
		await globe.click({ position: { x: 180, y: 90 } });
		await page.waitForTimeout(160);
		await expect(pullBack).toHaveCount(0);
		await globe.click({ position: { x: 180, y: 360 } });
		await expect(pullBack).toBeInViewport();
		await snapshot("portrait-city");
		await scene({ theme: "ribbons" });
		await expect(globe).toHaveCount(0);
		await expect(page.locator(ribbons)).toHaveCount(1);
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
		await scene({ theme: "snow-globe" });
		await expect(page.locator(host + " canvas.avatar-snow-globe")).toHaveCount(
			1,
		);
		await page.waitForTimeout(1000);
		const withGlobe = await page
			.locator(host)
			.screenshot({ path: evidencePath("avatar-snow-globe/figure.png") });
		const foreground = await sharp(withGlobe)
			.extract({ left: 420, top: 300, width: 60, height: 80 })
			.raw()
			.toBuffer();
		expect(foreground.equals(plain)).toBe(true);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
