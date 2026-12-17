import {
	expect,
	test,
	type BrowserContext,
	type BrowserType,
	type Page,
} from "@playwright/test";
import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import type {} from "./avatar-view.fixture";

let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-view-"));
	// This framing fixture never opens audio input/output; playback has its own real-worklet spec.
	execFileSync(
		"bun",
		[
			"--eval",
			`
 const result = await Bun.build({entrypoints:["tests/browser/avatar-view.fixture.tsx"],outdir:${JSON.stringify(directory)},target:"browser",format:"esm",define:{"process.env.NODE_ENV":JSON.stringify("development")},plugins:[{name:"unused-audio-workers",setup(b){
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

test("background mode adjusts real WebGL framing, keeps it across chat toggles, and works on mobile with reduced motion", async ({
	playwright,
}) => {
	test.skip(
		!existsSync("web/public/live2d/hiyori/Hiyori.moc3"),
		"The local model is not installed.",
	);
	const browser = await playwright.chromium.launch({
		args: [
			"--mute-audio",
			"--use-gl=angle",
			"--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	});
	const page = await browser.newPage({
		viewport: { width: 1000, height: 800 },
		reducedMotion: "reduce",
	});
	const errors: string[] = [];
	const requests: string[] = [];
	const coreRequestPriorities: string[] = [];
	const shaderPaths = readdirSync("web/public/live2d/shaders")
		.filter((name) => name.endsWith(".frag") || name.endsWith(".vert"))
		.map((name) => `/live2d/shaders/${name}`)
		.sort();
	const shaderRequests = () =>
		requests.filter((path) => path.startsWith("/live2d/shaders/")).sort();
	const { promise: textureGate, resolve: releaseTexture } =
		Promise.withResolvers<void>();
	const { promise: shaderGate, resolve: releaseShader } =
		Promise.withResolvers<void>();
	page.on("pageerror", (error) => {
		errors.push(error.message);
		console.error(error.message);
	});
	page.on("request", (request) =>
		requests.push(new URL(request.url()).pathname),
	);
	try {
		const session = await page.context().newCDPSession(page);
		await session.send("Network.enable");
		session.on("Network.requestWillBeSent", ({ request }) => {
			if (new URL(request.url).pathname === "/live2d/live2dcubismcore.min.js")
				coreRequestPriorities.push(request.initialPriority);
		});
		await page.route("http://127.0.0.1/**", async (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path.endsWith("/texture_01.png")) await textureGate;
			if (path === shaderPaths[0]) await shaderGate;
			if (path.startsWith("/live2d/"))
				return route.fulfill({
					path: resolve("web/public", "." + path),
					headers: { "Cache-Control": "no-cache" },
				});
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-view.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body><div id="root"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__avatar_view__", {
			waitUntil: "domcontentloaded",
		});
		await page.addStyleTag({
			content: readFileSync(join(directory, "avatar-view.fixture.css"), "utf8"),
		});
		await expect.poll(shaderRequests).toEqual(shaderPaths);
		await expect(page.locator(".hiyori-avatar-background canvas")).toHaveCount(
			0,
		);
		releaseTexture();
		await expect(page.locator(".hiyori-avatar-background canvas")).toHaveCount(
			1,
		);
		await expect(page.locator(".hiyori-avatar-background")).toHaveAttribute(
			"data-avatar-state",
			"loading",
		);
		releaseShader();
		await expect(page.locator(".hiyori-avatar-background")).toHaveAttribute(
			"data-avatar-state",
			"ready",
		);
		// Chromium must schedule the Core alongside the other startup requests.
		expect(coreRequestPriorities).toEqual(["High"]);
		const manifestInitiator = await page.evaluate(() =>
			performance
				.getEntriesByType("resource")
				.filter((entry) => entry.name.endsWith("Hiyori.model3.json"))
				.map((entry) => (entry as PerformanceResourceTiming).initiatorType),
		);
		expect(manifestInitiator).toEqual(["link"]);
		await expect(page.getByText("モデルの表示調整")).toHaveCount(0);
		await page.getByRole("button", { name: "チャットを隠す" }).click();
		await expect(page.getByText("会話の履歴")).toBeHidden();
		await page.getByText("モデルの表示調整").click();
		const matrix = () => page.evaluate(() => window.avatarViewMatrix());
		const original = await matrix();
		expect(original).toHaveLength(16);
		const canvas = page.locator("canvas");
		const before = await canvas.screenshot();
		await page.getByRole("button", { name: "上半身", exact: true }).click();
		await expect
			.poll(async () => (await matrix())[0]! / original[0]!)
			.toBeCloseTo(2.2);
		const after = await canvas.screenshot({
			path: "test-results/hiyori-view-upper-body-canvas.png",
		});
		const beforePixels = await sharp(before).raw().toBuffer();
		const afterPixels = await sharp(after).raw().toBuffer();
		expect(afterPixels.length).toBe(beforePixels.length);
		let changed = 0;
		for (let i = 0; i < beforePixels.length; i++)
			if (Math.abs(beforePixels[i]! - afterPixels[i]!) > 20) changed++;
		expect(changed / beforePixels.length).toBeGreaterThan(0.1);
		await page.screenshot({ path: "test-results/hiyori-view-desktop.png" });
		const zoom = page.getByRole("slider", { name: "ズーム", exact: true });
		await zoom.fill("250");
		await page
			.getByRole("slider", { name: "左右の位置", exact: true })
			.fill("10");
		await page
			.getByRole("slider", { name: "上下の位置", exact: true })
			.fill("5");
		await expect
			.poll(async () => (await matrix())[0]! / original[0]!)
			.toBeCloseTo(2.5);
		await expect.poll(async () => (await matrix())[12]).toBeCloseTo(0.2);
		await expect
			.poll(async () => (await matrix())[13])
			.toBeCloseTo(0.8 * (1 - 2.5) - 0.1);
		const adjusted = await matrix();
		await page.getByRole("button", { name: "チャットを表示" }).click();
		await expect(page.getByText("モデルの表示調整")).toHaveCount(0);
		await expect(page.getByText("会話の履歴")).toBeVisible();
		expect(await matrix()).toEqual(adjusted);
		await page.getByRole("button", { name: "チャットを隠す" }).click();
		await page.getByText("モデルの表示調整").click();
		await expect(zoom).toHaveValue("250");
		await page.getByRole("button", { name: "リセット", exact: true }).click();
		await expect.poll(matrix).toEqual(original);
		await zoom.focus();
		await page.keyboard.press("ArrowRight");
		await expect(zoom).toHaveValue("101");
		await page.setViewportSize({ width: 390, height: 740 });
		await page.getByRole("button", { name: "上半身", exact: true }).click();
		await expect
			.poll(async () => (await matrix())[0]! / (await matrix())[5]!)
			.toBeCloseTo((await canvas.boundingBox())!.height / 390);
		const controls = await page.locator(".hiyori-view-controls").boundingBox();
		expect(controls!.x).toBeGreaterThanOrEqual(0);
		expect(controls!.x + controls!.width).toBeLessThanOrEqual(390);
		await page.screenshot({ path: "test-results/hiyori-view-mobile.png" });
		await page.getByText("モデルの表示調整").click();
		await expect(zoom).toBeHidden();
		await page.screenshot({
			path: "test-results/hiyori-view-mobile-collapsed.png",
		});
		expect(
			requests.filter((path) => path.endsWith("Hiyori.model3.json")),
		).toHaveLength(1);
		expect(shaderRequests()).toEqual(shaderPaths);
		await expect(canvas).toHaveCount(1);
		expect(errors).toEqual([]);
	} finally {
		releaseTexture();
		releaseShader();
		await browser.close();
	}
});

/** One test-only browser profile that can be closed and relaunched like a browser restart. */
function persistent(
	playwright: { chromium: BrowserType },
	profile: string,
	errors: string[],
) {
	let context: BrowserContext | undefined;
	const ready = async (page: Page) => {
		await page.addStyleTag({
			content: readFileSync(join(directory, "avatar-view.fixture.css"), "utf8"),
		});
		await expect(page.locator(".hiyori-avatar-background")).toHaveAttribute(
			"data-avatar-state",
			"ready",
		);
	};
	const launch = async () => {
		context = await playwright.chromium.launchPersistentContext(profile, {
			headless: true,
			reducedMotion: "reduce",
			viewport: { width: 1000, height: 800 },
			args: [
				"--mute-audio",
				"--use-gl=angle",
				"--use-angle=swiftshader",
				"--enable-unsafe-swiftshader",
			],
		});
		await context.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path.startsWith("/live2d/"))
				return route.fulfill({ path: resolve("web/public", "." + path) });
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-view.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body><div id="root"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		const page = await context.newPage();
		page.on("pageerror", (error) => errors.push(error.message));
		await page.goto("http://127.0.0.1/__avatar_view__");
		await ready(page);
		return page;
	};
	const close = async () => {
		await context?.close();
		context = undefined;
	};
	return { ready, launch, close };
}

test("framing and reset survive reload, background changes and a real browser restart", async ({
	playwright,
}) => {
	test.skip(
		!existsSync("web/public/live2d/hiyori/Hiyori.moc3"),
		"The local model is not installed.",
	);
	const profile = mkdtempSync(join(tmpdir(), "eumenes-avatar-view-profile-"));
	const errors: string[] = [];
	const { ready, launch, close } = persistent(playwright, profile, errors);
	try {
		let page = await launch();
		const original = await page.evaluate(() => window.avatarViewMatrix());
		await page.getByRole("button", { name: "チャットを隠す" }).click();
		await page.getByText("モデルの表示調整").click();
		await page.getByRole("slider", { name: "ズーム", exact: true }).fill("245");
		await page
			.getByRole("slider", { name: "左右の位置", exact: true })
			.fill("-17");
		await page
			.getByRole("slider", { name: "上下の位置", exact: true })
			.fill("9");
		await expect
			.poll(
				async () => (await page.evaluate(() => window.avatarViewMatrix()))[13],
			)
			.toBeCloseTo(0.8 * (1 - 2.45) - 0.18);
		const adjusted = await page.evaluate(() => window.avatarViewMatrix());
		await page.getByRole("button", { name: "背景を切り替える" }).click();
		await expect(page.locator("canvas")).toHaveCount(0);
		await page.getByRole("button", { name: "背景を切り替える" }).click();
		await ready(page);
		expect(await page.evaluate(() => window.avatarViewMatrix())).toEqual(
			adjusted,
		);
		await page.reload();
		await ready(page);
		expect(await page.evaluate(() => window.avatarViewMatrix())).toEqual(
			adjusted,
		);
		await close();
		page = await launch();
		expect(await page.evaluate(() => window.avatarViewMatrix())).toEqual(
			adjusted,
		);
		await page.getByRole("button", { name: "チャットを隠す" }).click();
		await page.getByText("モデルの表示調整").click();
		await expect(
			page.getByRole("slider", { name: "ズーム", exact: true }),
		).toHaveValue("245");
		await expect(
			page.getByRole("slider", { name: "左右の位置", exact: true }),
		).toHaveValue("-17");
		await expect(
			page.getByRole("slider", { name: "上下の位置", exact: true }),
		).toHaveValue("9");
		await page.getByRole("button", { name: "リセット", exact: true }).click();
		await expect
			.poll(() => page.evaluate(() => window.avatarViewMatrix()))
			.toEqual(original);
		await close();
		page = await launch();
		expect(await page.evaluate(() => window.avatarViewMatrix())).toEqual(
			original,
		);
		expect(errors).toEqual([]);
	} finally {
		await close();
		rmSync(profile, { recursive: true, force: true });
	}
});

test("the chosen drawing-area colour shows behind the real model, stays apart from framing and survives restarts", async ({
	playwright,
}) => {
	test.skip(
		!existsSync("web/public/live2d/hiyori/Hiyori.moc3"),
		"The local model is not installed.",
	);
	const profile = mkdtempSync(join(tmpdir(), "eumenes-avatar-bg-profile-"));
	const errors: string[] = [];
	const { ready, launch, close } = persistent(playwright, profile, errors);
	/** The drawing area's top-right corner stays clear of the model, chat text and credit. */
	const corner = async (page: Page) => {
		const box = (await page
			.locator(".hiyori-avatar-background")
			.boundingBox())!;
		const image = await page.screenshot({
			clip: { x: box.x + box.width - 12, y: box.y + 4, width: 8, height: 8 },
		});
		const pixels = await sharp(image).raw().toBuffer();
		return [pixels[0]!, pixels[1]!, pixels[2]!];
	};
	const open = async (page: Page) => {
		await page.getByRole("button", { name: "チャットを隠す" }).click();
		await page.getByText("モデルの表示調整").click();
	};
	const near = (actual: number[], expected: number[]) =>
		actual.every((value, i) => Math.abs(value - expected[i]!) <= 3);
	try {
		let page = await launch();
		const gradient = await corner(page);
		await open(page);
		const color = page.getByLabel("背景色", { exact: true });
		await expect(color).toHaveValue("#293347");
		await expect(
			page.getByRole("button", { name: "既定の背景", exact: true }),
		).toBeDisabled();
		await page.getByRole("button", { name: "上半身", exact: true }).click();
		const framed = await page.evaluate(() => window.avatarViewMatrix());
		const canvas = page.locator("canvas");
		const before = await sharp(await canvas.screenshot())
			.raw()
			.toBuffer();
		await color.fill("#f0e6d2");
		await expect.poll(() => corner(page)).toEqual([240, 230, 210]);
		const painted = await sharp(
			await canvas.screenshot({
				path: "test-results/hiyori-background-color-canvas.png",
			}),
		)
			.raw()
			.toBuffer();
		let background = 0;
		let model = 0;
		for (let i = 0; i < painted.length; i += 3) {
			const pixel = [painted[i]!, painted[i + 1]!, painted[i + 2]!];
			if (near(pixel, [240, 230, 210])) background++;
			else if (
				Math.abs(painted[i]! - before[i]!) +
					Math.abs(painted[i + 1]! - before[i + 1]!) +
					Math.abs(painted[i + 2]! - before[i + 2]!) <=
				9
			)
				model++;
		}
		// The colour fills the empty area while the opaque model pixels draw unchanged above it.
		expect(background / (painted.length / 3)).toBeGreaterThan(0.2);
		expect(model / (painted.length / 3)).toBeGreaterThan(0.1);
		expect(await page.evaluate(() => window.avatarViewMatrix())).toEqual(
			framed,
		);
		await page.screenshot({ path: "test-results/hiyori-background-color.png" });
		await page.getByRole("button", { name: "リセット", exact: true }).click();
		const reset = await page.evaluate(() => window.avatarViewMatrix());
		expect(reset).not.toEqual(framed);
		expect(await corner(page)).toEqual([240, 230, 210]);
		await page.getByRole("button", { name: "背景を切り替える" }).click();
		await expect(page.locator("canvas")).toHaveCount(0);
		await page.getByRole("button", { name: "背景を切り替える" }).click();
		await ready(page);
		expect(await corner(page)).toEqual([240, 230, 210]);
		await page.reload();
		await ready(page);
		expect(await corner(page)).toEqual([240, 230, 210]);
		await close();
		page = await launch();
		expect(await corner(page)).toEqual([240, 230, 210]);
		await open(page);
		await expect(page.getByLabel("背景色", { exact: true })).toHaveValue(
			"#f0e6d2",
		);
		await page.getByRole("button", { name: "上半身", exact: true }).click();
		const kept = await page.evaluate(() => window.avatarViewMatrix());
		await page.getByRole("button", { name: "既定の背景", exact: true }).click();
		await expect.poll(() => corner(page)).toEqual(gradient);
		expect(await page.evaluate(() => window.avatarViewMatrix())).toEqual(kept);
		await close();
		page = await launch();
		expect(await corner(page)).toEqual(gradient);
		expect(await page.evaluate(() => window.avatarViewMatrix())).toEqual(kept);
		expect(errors).toEqual([]);
	} finally {
		await close();
		rmSync(profile, { recursive: true, force: true });
	}
});

test("a chosen image fills the area behind the real model, and an unreadable one leaves the colour showing", async ({
	playwright,
}) => {
	test.skip(
		!existsSync("web/public/live2d/hiyori/Hiyori.moc3"),
		"The local model is not installed.",
	);
	const profile = mkdtempSync(join(tmpdir(), "eumenes-avatar-image-profile-"));
	const errors: string[] = [];
	const { launch, close } = persistent(playwright, profile, errors);
	const corner = async (page: Page) => {
		const box = (await page
			.locator(".hiyori-avatar-background")
			.boundingBox())!;
		const image = await page.screenshot({
			clip: { x: box.x + box.width - 12, y: box.y + 4, width: 8, height: 8 },
		});
		const pixels = await sharp(image).raw().toBuffer();
		return [pixels[0]!, pixels[1]!, pixels[2]!];
	};
	const button = (page: Page, name: string) =>
		page.getByRole("button", { name, exact: true });
	try {
		const page = await launch();
		// A square image on a wide area: it must cover the corners, not letterbox.
		const square = await sharp({
			create: {
				width: 64,
				height: 64,
				channels: 3,
				background: { r: 200, g: 40, b: 120 },
			},
		})
			.png()
			.toBuffer();
		await page.route("**/backdrop.png", (route) =>
			route.fulfill({ contentType: "image/png", body: square }),
		);
		await page.route("**/missing.png", (route) =>
			route.fulfill({ status: 404, body: "" }),
		);
		const gradient = await corner(page);
		await button(page, "チャットを隠す").click();
		await page.getByText("モデルの表示調整").click();
		await expect(button(page, "画像を外す")).toBeDisabled();
		await button(page, "上半身").click();
		const canvas = page.locator("canvas");
		const before = await sharp(await canvas.screenshot())
			.raw()
			.toBuffer();
		const framed = await page.evaluate(() => window.avatarViewMatrix());
		await button(page, "画像を選ぶ").click();
		await expect.poll(() => corner(page)).toEqual([200, 40, 120]);
		const painted = await sharp(
			await canvas.screenshot({
				path: "test-results/hiyori-backdrop-image-canvas.png",
			}),
		)
			.raw()
			.toBuffer();
		let image = 0;
		let model = 0;
		for (let i = 0; i < painted.length; i += 3) {
			if (
				Math.abs(painted[i]! - 200) <= 3 &&
				Math.abs(painted[i + 1]! - 40) <= 3 &&
				Math.abs(painted[i + 2]! - 120) <= 3
			)
				image++;
			else if (
				Math.abs(painted[i]! - before[i]!) +
					Math.abs(painted[i + 1]! - before[i + 1]!) +
					Math.abs(painted[i + 2]! - before[i + 2]!) <=
				9
			)
				model++;
		}
		// The image fills the empty area while the opaque model pixels draw unchanged above it.
		expect(image / (painted.length / 3)).toBeGreaterThan(0.2);
		expect(model / (painted.length / 3)).toBeGreaterThan(0.1);
		expect(await page.evaluate(() => window.avatarViewMatrix())).toEqual(
			framed,
		);
		await page.screenshot({ path: "test-results/hiyori-backdrop-image.png" });

		await button(page, "画像を外す").click();
		await expect.poll(() => corner(page)).toEqual(gradient);
		await page.getByLabel("背景色", { exact: true }).fill("#f0e6d2");
		await expect.poll(() => corner(page)).toEqual([240, 230, 210]);
		await page.evaluate(() => {
			window.avatarBackdropUrl = "/missing.png";
		});
		const missing = page.waitForResponse("**/missing.png");
		await button(page, "画像を選ぶ").click();
		await missing;
		await expect(page.locator(".hiyori-avatar-backdrop")).toHaveCount(1);
		expect(await corner(page)).toEqual([240, 230, 210]);
		await button(page, "既定の背景").click();
		await expect(page.locator(".hiyori-avatar-backdrop")).toHaveCount(0);
		await expect.poll(() => corner(page)).toEqual(gradient);
		expect(errors).toEqual([]);
	} finally {
		await close();
		rmSync(profile, { recursive: true, force: true });
	}
});

test("3D chat backgrounds load only the chosen GLB, share framing controls and release the old canvas", async ({
	playwright,
}) => {
	test.setTimeout(180000);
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
	try {
		const page = await browser.newPage({
			viewport: { width: 720, height: 850 },
			reducedMotion: "reduce",
		});
		const assets: string[] = [],
			errors: string[] = [];
		page.on("pageerror", (e) => errors.push(e.message));
		page.on("console", (e) => {
			if (e.type() === "error") errors.push(e.text());
		});
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path.startsWith("/live2d/") || path.startsWith("/avatars/")) {
				assets.push(path);
				return route.fulfill({ path: resolve("web/public", "." + path) });
			}
			if (path === "/fixture.js")
				return route.fulfill({
					path: join(directory, "avatar-view.fixture.js"),
					contentType: "text/javascript; charset=utf-8",
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body><div id="root"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		const open = async () => {
			await page.goto("http://127.0.0.1/__avatar_view__?glb");
			await page.addStyleTag({
				content: readFileSync(
					join(directory, "avatar-view.fixture.css"),
					"utf8",
				),
			});
		};
		await open();
		await expect(page.getByText("ほかの背景")).toBeVisible();
		expect(assets).toEqual([]);
		const expected: string[] = [];
		const standard = page.getByRole("button", { name: "標準", exact: true });
		const anime = page.getByRole("button", { name: "アニメ", exact: true });
		const plush = page.getByRole("button", { name: "ぬいぐるみ", exact: true });
		const impressionist = page.getByRole("button", {
			name: "印象派",
			exact: true,
		});
		const manga = page.getByRole("button", { name: "漫画", exact: true });
		const hologram = page.getByRole("button", {
			name: "ホログラム",
			exact: true,
		});
		const chestPixels = async () =>
			sharp(await page.locator("canvas").screenshot())
				.extract({ left: 340, top: 390, width: 40, height: 40 })
				.raw()
				.toBuffer();
		const checkTint = async (neutral: Buffer) => {
			await page.getByLabel("背景色", { exact: true }).fill("#0044ff");
			await expect
				.poll(async () => (await chestPixels()).equals(neutral))
				.toBe(false);
			// On blue, the outer edge of the dark right sleeve can be measured
			// independently of highlights and the controls on the left.
			const sleeve = await sharp(await page.locator("canvas").screenshot())
				.extract({ left: 360, top: 450, width: 360, height: 200 })
				.extractChannel("blue")
				.raw()
				.toBuffer();
			const outline = Array.from({ length: 200 }, (_, row) =>
				sleeve
					.subarray(row * 360, (row + 1) * 360)
					.findLastIndex((b) => b < 245),
			);
			await page.getByRole("button", { name: "既定の背景" }).click();
			await expect
				.poll(async () => (await chestPixels()).equals(neutral))
				.toBe(true);
			return outline;
		};
		let maidAnime: Buffer | undefined;
		let maidPlush: Buffer | undefined;
		let maidImpressionist: Buffer | undefined;
		for (const name of ["midnight", "maid"]) {
			await page.getByRole("button", { name: "glb-" + name }).click();
			const host = page.locator(`[data-avatar-kind="glb-${name}"]`);
			await expect(host).toHaveAttribute("data-avatar-state", "ready", {
				timeout: 35000,
			});
			expected.push("/avatars/" + name + ".glb");
			expect(assets).toEqual(expected);
			await expect(page.locator("canvas")).toHaveCount(1);
			await expect(page.locator(".hiyori-avatar-credit")).toHaveCount(0);
			await expect(page.getByText("モデルの表示調整")).toHaveCount(0);
			const canvas = host.locator("canvas");
			const full = await canvas.screenshot({
				path: `test-results/${name}-full.png`,
			});
			const footShadow = () =>
				canvas.evaluate((element) => getComputedStyle(element).backgroundImage);
			const fullShadow = await footShadow();
			expect(fullShadow).toContain("radial-gradient");
			await page.getByText("チャットを隠す").click();
			await page.getByText("モデルの表示調整").click();
			await expect(page.getByRole("button", { name: "全身" })).toHaveAttribute(
				"aria-pressed",
				"true",
			);
			await page.getByRole("button", { name: "胸上" }).click();
			await expect.poll(footShadow).not.toBe(fullShadow);
			// The centre of the chest-up portrait is opaque on both models.
			// Check reflected light, independently of the background pixels.
			await expect(standard).toHaveAttribute("aria-pressed", "true");
			const neutral = await chestPixels();
			const bare = await checkTint(neutral);
			const originalCanvas = await canvas.evaluateHandle((element) => element);
			await anime.click();
			await expect(anime).toHaveAttribute("aria-pressed", "true");
			await expect
				.poll(async () => (await chestPixels()).equals(neutral))
				.toBe(false);
			const painted = await chestPixels();
			await checkTint(painted);
			await plush.click();
			await expect(plush).toHaveAttribute("aria-pressed", "true");
			await expect
				.poll(async () => (await chestPixels()).equals(painted))
				.toBe(false);
			const fabric = await chestPixels();
			expect(fabric.equals(neutral)).toBe(false);
			const fuzzy = await checkTint(fabric);
			expect(fuzzy.filter((x, y) => x > bare[y]! + 1).length).toBeGreaterThan(
				10,
			);
			await page.getByRole("button", { name: "全身" }).click();
			await expect.poll(footShadow).toContain("radial-gradient");
			await expect.poll(footShadow).not.toBe(fullShadow);
			await page.getByRole("button", { name: "胸上" }).click();
			await expect.poll(chestPixels).toEqual(fabric);
			if (name === "maid") maidPlush = fabric;
			await impressionist.click();
			await expect(impressionist).toHaveAttribute("aria-pressed", "true");
			await expect
				.poll(async () => (await chestPixels()).equals(fabric))
				.toBe(false);
			const oil = await chestPixels();
			expect(oil.equals(neutral)).toBe(false);
			expect(oil.equals(painted)).toBe(false);
			await checkTint(oil);
			await page.getByRole("button", { name: "全身" }).click();
			await expect.poll(footShadow).toContain("radial-gradient");
			await expect.poll(footShadow).not.toBe(fullShadow);
			await page.getByRole("button", { name: "胸上" }).click();
			await expect.poll(chestPixels).toEqual(oil);
			if (name === "maid") maidImpressionist = oil;
			await anime.click();
			await expect.poll(chestPixels).toEqual(painted);
			await standard.click();
			await expect
				.poll(async () => (await chestPixels()).equals(neutral))
				.toBe(true);
			expect(await checkTint(neutral)).toEqual(bare);
			await page.getByRole("button", { name: "全身" }).click();
			await expect.poll(footShadow).toBe(fullShadow);
			await page.getByRole("button", { name: "胸上" }).click();
			await page.getByText("チャットを表示").click();
			const chest = await canvas.screenshot({
				path: `test-results/${name}-chest.png`,
			});
			expect(chest.equals(full)).toBe(false);
			expect(assets).toEqual(expected);
			await page.emulateMedia({ reducedMotion: "no-preference" });
			await expect
				.poll(async () => (await canvas.screenshot()).equals(chest))
				.toBe(false);
			await page.getByText("チャットを隠す").click();
			await page.getByText("モデルの表示調整").click();
			await anime.click();
			await expect(anime).toHaveAttribute("aria-pressed", "true");
			const moving = await canvas.screenshot();
			await expect
				.poll(async () => (await canvas.screenshot()).equals(moving))
				.toBe(false);
			await plush.click();
			await expect(plush).toHaveAttribute("aria-pressed", "true");
			const movingPlush = await canvas.screenshot();
			await expect
				.poll(async () => (await canvas.screenshot()).equals(movingPlush))
				.toBe(false);
			await manga.click();
			await expect(manga).toHaveAttribute("aria-pressed", "true");
			const movingManga = await canvas.screenshot();
			await expect
				.poll(async () => (await canvas.screenshot()).equals(movingManga))
				.toBe(false);
			await impressionist.click();
			await expect(impressionist).toHaveAttribute("aria-pressed", "true");
			const movingOil = await canvas.screenshot();
			await expect
				.poll(async () => (await canvas.screenshot()).equals(movingOil))
				.toBe(false);
			await hologram.click();
			await expect(hologram).toHaveAttribute("aria-pressed", "true");
			const movingHolo = await canvas.screenshot();
			await expect
				.poll(async () => (await canvas.screenshot()).equals(movingHolo))
				.toBe(false);
			await plush.click();
			await expect(plush).toHaveAttribute("aria-pressed", "true");
			await page.emulateMedia({ reducedMotion: "reduce" });
			await expect.poll(chestPixels).toEqual(fabric);
			await page.getByText("チャットを表示").click();
			await canvas.screenshot({ path: `test-results/${name}-plush.png` });
			await page.getByText("チャットを隠す").click();
			await page.getByText("モデルの表示調整").click();
			await impressionist.click();
			await expect(impressionist).toHaveAttribute("aria-pressed", "true");
			await expect.poll(chestPixels).toEqual(oil);
			await page.getByText("チャットを表示").click();
			await canvas.screenshot({
				path: `test-results/${name}-impressionist.png`,
			});
			await page.getByText("チャットを隠す").click();
			await page.getByText("モデルの表示調整").click();
			await manga.click();
			await expect(manga).toHaveAttribute("aria-pressed", "true");
			await expect
				.poll(async () => (await chestPixels()).equals(oil))
				.toBe(false);
			const inked = await chestPixels();
			expect(inked.equals(neutral)).toBe(false);
			expect(inked.equals(painted)).toBe(false);
			expect(inked.equals(fabric)).toBe(false);
			expect(inked.equals(oil)).toBe(false);
			await checkTint(inked);
			await page.getByRole("button", { name: "全身" }).click();
			await expect.poll(footShadow).toContain("radial-gradient");
			await page.getByText("チャットを表示").click();
			await canvas.screenshot({ path: `test-results/${name}-manga-full.png` });
			await page.getByText("チャットを隠す").click();
			await page.getByText("モデルの表示調整").click();
			await page.getByRole("button", { name: "胸上" }).click();
			await expect.poll(chestPixels).toEqual(inked);
			await page.getByText("チャットを表示").click();
			await canvas.screenshot({ path: `test-results/${name}-manga.png` });
			await page.getByText("チャットを隠す").click();
			await page.getByText("モデルの表示調整").click();
			await hologram.click();
			await expect(hologram).toHaveAttribute("aria-pressed", "true");
			await expect
				.poll(async () => (await chestPixels()).equals(inked))
				.toBe(false);
			const holo = await chestPixels();
			expect(holo.equals(neutral)).toBe(false);
			expect(holo.equals(painted)).toBe(false);
			await checkTint(holo);
			await page.getByRole("button", { name: "全身" }).click();
			await expect.poll(footShadow).toContain("124, 238, 255");
			await page.getByText("チャットを表示").click();
			await canvas.screenshot({
				path: `test-results/${name}-hologram-full.png`,
			});
			await page.getByText("チャットを隠す").click();
			await page.getByText("モデルの表示調整").click();
			await page.getByRole("button", { name: "胸上" }).click();
			await expect.poll(chestPixels).toEqual(holo);
			await page.getByText("チャットを表示").click();
			await canvas.screenshot({ path: `test-results/${name}-hologram.png` });
			await page.getByText("チャットを隠す").click();
			await page.getByText("モデルの表示調整").click();
			await anime.click();
			await expect(host).toHaveAttribute("data-avatar-state", "ready");
			await expect
				.poll(async () => (await chestPixels()).equals(painted))
				.toBe(true);
			await page.getByText("チャットを表示").click();
			await canvas.screenshot({ path: `test-results/${name}-anime.png` });
			expect(
				await originalCanvas.evaluate((element) => element.isConnected),
			).toBe(true);
			expect(assets).toEqual(expected);
			if (name === "maid") maidAnime = painted;
		}
		await page.getByText("背景を切り替える").click();
		await expect(page.locator("canvas")).toHaveCount(0);
		await open();
		await page.getByRole("button", { name: "glb-maid" }).click();
		await expect(page.locator('[data-avatar-kind="glb-maid"]')).toHaveAttribute(
			"data-avatar-state",
			"ready",
			{ timeout: 35000 },
		);
		expect(await chestPixels()).toEqual(maidAnime);
		await page.getByText("チャットを隠す").click();
		await page.getByText("モデルの表示調整").click();
		await expect(anime).toHaveAttribute("aria-pressed", "true");
		await expect(page.getByRole("button", { name: "胸上" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		expect(assets).toEqual([...expected, "/avatars/maid.glb"]);
		await plush.click();
		await expect.poll(chestPixels).toEqual(maidPlush);
		await open();
		await page.getByRole("button", { name: "glb-maid" }).click();
		await expect(page.locator('[data-avatar-kind="glb-maid"]')).toHaveAttribute(
			"data-avatar-state",
			"ready",
			{ timeout: 35000 },
		);
		expect(await chestPixels()).toEqual(maidPlush);
		await page.getByText("チャットを隠す").click();
		await page.getByText("モデルの表示調整").click();
		await expect(plush).toHaveAttribute("aria-pressed", "true");
		await impressionist.click();
		await expect.poll(chestPixels).toEqual(maidImpressionist);
		await open();
		await page.getByRole("button", { name: "glb-maid" }).click();
		await expect(page.locator('[data-avatar-kind="glb-maid"]')).toHaveAttribute(
			"data-avatar-state",
			"ready",
			{ timeout: 35000 },
		);
		expect(await chestPixels()).toEqual(maidImpressionist);
		await page.getByText("チャットを隠す").click();
		await page.getByText("モデルの表示調整").click();
		await expect(impressionist).toHaveAttribute("aria-pressed", "true");
		await page.setViewportSize({ width: 390, height: 740 });
		const controls = await page.locator(".hiyori-view-controls").boundingBox();
		expect(controls!.x).toBeGreaterThanOrEqual(0);
		expect(controls!.x + controls!.width).toBeLessThanOrEqual(390);
		for (const button of [
			standard,
			anime,
			plush,
			impressionist,
			manga,
			hologram,
		]) {
			const box = await button.boundingBox();
			expect(box!.x).toBeGreaterThanOrEqual(controls!.x);
			expect(box!.x + box!.width).toBeLessThanOrEqual(
				controls!.x + controls!.width,
			);
		}
		expect(assets).toEqual([
			...expected,
			"/avatars/maid.glb",
			"/avatars/maid.glb",
			"/avatars/maid.glb",
		]);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
