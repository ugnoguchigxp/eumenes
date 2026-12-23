import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {} from "./avatar-control.fixture";
import type {} from "./avatar-replay.fixture";
import sharp from "sharp";
const stageCss = readFileSync(
	"web/src/components/domains/conversation/avatar-stage.css",
	"utf8",
);
let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-control-"));
	execFileSync(
		"bun",
		[
			"--eval",
			`
 const worklet = await Bun.build({entrypoints:["web/src/domains/audio/worklet/recorder.worklet.ts"],outdir:${JSON.stringify(directory)},target:"browser"});if(!worklet.success)throw new Error(worklet.logs.join("\\n"));
 const source = await Bun.file(${JSON.stringify(directory)}+"/recorder.worklet.js").text();
 const result = await Bun.build({entrypoints:["tests/browser/avatar-control.fixture.ts", "tests/browser/avatar-lifecycle.fixture.tsx", "tests/browser/avatar-replay.fixture.tsx"],outdir:${JSON.stringify(directory)},target:"browser",format:"esm",define:{"process.env.NODE_ENV":JSON.stringify("production")},plugins:[{name:"worklet-url",setup(b){
 b.onResolve({filter:/recorder.worklet.ts\\?worker&url$/},()=>({path:"recorder-url",namespace:"worklet-url"}));
 b.onResolve({filter:/vad.worker.ts\\?worker$/},()=>({path:"vad-worker",namespace:"vad-worker"}));
 b.onLoad({filter:/.*/,namespace:"vad-worker"},()=>({contents:'export default class extends Worker { constructor(){super("/unused-vad.js");} }',loader:"js"}));
 b.onLoad({filter:/.*/,namespace:"worklet-url"},()=>({contents:'export default URL.createObjectURL(new Blob(['+JSON.stringify(source)+'],{type:"text/javascript"}));',loader:"js"}));
 }}]});if(!result.success)throw new Error(result.logs.join("\\n"));
	`,
		],
		{ stdio: "pipe" },
	);
});
test.afterAll(() => {
	if (directory) rmSync(directory, { recursive: true, force: true });
});

test("new messages and replay drive the real face and mouth, then return to the conversation phase", async ({
	playwright,
}) => {
	test.setTimeout(150_000);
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
	const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	try {
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/avatars/maid.glb")
				return route.fulfill({ path: resolve("web/public", "." + path) });
			if (path === "/api/voice/replay/sentences")
				return route.fulfill({ json: { sentences: ["確認用の発話です。"] } });
			if (path === "/api/voice/replay/audio")
				return route.fulfill({
					path: resolve(
						"web/src/domains/settings/sounds/task-completed-en-male.wav",
					),
					contentType: "audio/wav",
					headers: { "X-Avatar-Motion": "joyful", "X-Avatar-Emotion": "joy" },
				});
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-replay.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body><div id="root"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__avatar_replay__");
		await page.addStyleTag({
			content: stageCss,
		});
		await expect(page.locator(".avatar-background")).toHaveAttribute(
			"data-avatar-state",
			"ready",
		);
		const stats = () => page.evaluate(() => window.avatarReplayStats());
		await expect
			.poll(async () => (await stats()).weights.motion_curious)
			.toBeGreaterThan(0.2);
		await expect(page.getByRole("img", { name: "喜び" })).toHaveCount(1);
		await expect(page.getByLabel("会話の表情")).toHaveText("idle");
		await page.getByRole("button", { name: "新しい発言を受け取る" }).click();
		await expect(page.getByRole("img", { name: "喜び" })).toHaveCount(2);
		await expect(page.getByLabel("会話の表情")).toHaveText("joy");
		await expect
			.poll(async () => (await stats()).weights.emotion_enjoyment)
			.toBeGreaterThan(0.25);
		expect((await stats()).mouthOpen).toBe(0);
		await expect(page.getByLabel("会話の表情")).toHaveText("idle");
		await page.getByRole("button", { name: "読み上げる", exact: true }).click();
		await expect(page.getByLabel("発話の状態")).toHaveText("joyful");
		await expect(page.getByLabel("会話の表情")).toHaveText("joy");
		await expect
			.poll(async () => (await stats()).mouthOpen, { intervals: [50] })
			.toBeGreaterThan(0.1);
		await expect
			.poll(async () => (await stats()).weights.emotion_enjoyment, {
				intervals: [50],
			})
			.toBeGreaterThan(0.3);
		await page.screenshot({ path: "test-results/maid-replay-speaking.png" });
		await page
			.getByRole("button", { name: "読み上げを止める", exact: true })
			.click();
		await expect.poll(async () => (await stats()).mouthOpen).toBe(0);
		await expect
			.poll(async () => (await stats()).weights.emotion_enjoyment)
			.toBeLessThan(0.01);
		await expect
			.poll(async () => (await stats()).weights.motion_curious)
			.toBeGreaterThan(0.2);
		await page.getByRole("button", { name: "読み上げる", exact: true }).click();
		await expect(page.getByLabel("発話の状態")).toHaveText("joyful");
		await expect(page.getByLabel("発話の状態")).toHaveText("idle");
		await expect.poll(async () => (await stats()).mouthOpen).toBe(0);
		await page.getByRole("button", { name: "待機する", exact: true }).click();
		await expect
			.poll(async () => (await stats()).weights.motion_neutral)
			.toBeGreaterThan(0.9);
		const before = await stats();
		expect(before.matrix).toHaveLength(16);
		await expect
			.poll(async () => Math.abs((await stats()).head - before.head))
			.toBeGreaterThan(0.0001);
		expect((await stats()).matrix).toEqual(before.matrix);
		expect((await stats()).mouthOpen).toBe(0);
		await page.screenshot({ path: "test-results/maid-idle-after.png" });
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});

test("the 3D maid follows TTS and Live playback only, closes and survives remounts", async ({
	playwright,
}) => {
	test.setTimeout(150_000);
	const browser = await playwright.chromium.launch({
		args: [
			"--mute-audio",
			"--autoplay-policy=no-user-gesture-required",
			"--use-gl=angle",
			process.platform === "darwin"
				? "--use-angle=metal"
				: "--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	});
	const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	try {
		await page.route("http://127.0.0.1/**", async (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/avatars/maid.glb")
				return route.fulfill({ path: resolve("web/public", "." + path) });
			if (path === "/recorder.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "recorder.worklet.js")),
				});
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-control.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body style="margin:0;background:#182030"><div id="avatar" style="position:relative;isolation:isolate;width:900px;height:700px"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__avatar_fixture__");
		await page.addStyleTag({
			content: stageCss,
		});
		await expect
			.poll(() =>
				page.evaluate(
					() => document.body.dataset.error ?? document.body.dataset.ready,
				),
			)
			.toBe("true");
		await expect
			.poll(() => page.evaluate(() => window.avatarTest.stats().mouthOpen))
			.toBe(0);
		await page.evaluate(() => window.avatarTest.music(true));
		await page.waitForTimeout(200);
		expect(await page.evaluate(() => window.avatarTest.stats().mouthOpen)).toBe(
			0,
		);
		await page.evaluate(() => window.avatarTest.tts(0.3, 0));
		await page.waitForTimeout(150);
		expect(await page.evaluate(() => window.avatarTest.stats().mouthOpen)).toBe(
			0,
		);
		await page.evaluate(() => window.avatarTest.tts(1));
		await expect
			.poll(() => page.evaluate(() => window.avatarTest.stats().mouthOpen))
			.toBeGreaterThan(0.1);
		await page.evaluate(() => window.avatarTest.expression("joyful"));
		const screenshot = await page.screenshot({
			path: "test-results/maid-speaking.png",
		});
		const { data, info } = await sharp(screenshot)
			.removeAlpha()
			.raw()
			.toBuffer({ resolveWithObject: true });
		let painted = 0,
			white = 0;
		for (let i = 0; i < data.length; i += info.channels) {
			if (data[i]! > 80) painted++;
			if (data[i]! > 250 && data[i + 1]! > 250 && data[i + 2]! > 250) white++;
		}
		expect(painted / (info.width * info.height)).toBeGreaterThan(0.01);
		expect(white / (info.width * info.height)).toBeLessThan(0.03);
		await page.evaluate(() => window.avatarTest.stop());
		await expect
			.poll(() => page.evaluate(() => window.avatarTest.stats().mouthOpen))
			.toBe(0);
		await page.evaluate(() => window.avatarTest.tts(0.4, 0.15, false));
		await page.waitForTimeout(200);
		expect(await page.evaluate(() => window.avatarTest.stats().mouthOpen)).toBe(
			0,
		);
		await page.evaluate(() => window.avatarTest.live());
		await expect
			.poll(() => page.evaluate(() => window.avatarTest.stats().mouthOpen))
			.toBeGreaterThan(0.1);
		await expect
			.poll(() => page.evaluate(() => window.avatarTest.stats().mouthOpen))
			.toBe(0);
		for (let i = 0; i < 3; i++) {
			await page.evaluate(() => window.avatarTest.live(1));
			await expect
				.poll(() => page.evaluate(() => window.avatarTest.stats().mouthOpen))
				.toBeGreaterThan(0.1);
			await page.evaluate(() => window.avatarTest.closeLive());
			await expect
				.poll(() => page.evaluate(() => window.avatarTest.stats().mouthOpen))
				.toBe(0);
			await page.evaluate(() => window.avatarTest.remount());
			expect(
				await page.evaluate(() => window.avatarTest.stats().canvases),
			).toBe(1);
		}
		await expect(page.locator('script[src*="/live2d/"]')).toHaveCount(0);
		expect(errors).toEqual([]);
		await page.evaluate(() => window.avatarTest.close());
		expect(await page.locator("canvas").count()).toBe(0);
	} finally {
		await browser.close();
	}
});

test("missing model files never prevent startup, conversation controls or switching backgrounds", async ({
	playwright,
}) => {
	const browser = await playwright.chromium.launch({ args: ["--mute-audio"] });
	const page = await browser.newPage();
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	try {
		await page.route("http://127.0.0.1/**", async (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/avatars/maid.glb")
				return route.fulfill({ status: 404, body: "missing" });
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-lifecycle.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body><div id="root"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__avatar_missing__");
		await page.addStyleTag({
			content: stageCss,
		});
		await expect(page.locator(".avatar-background")).toHaveAttribute(
			"data-avatar-state",
			"load-failed",
		);
		await expect(page.locator(".avatar-unavailable")).toContainText(
			"引き続き利用できます",
		);
		await page
			.getByRole("textbox", { name: "メッセージ" })
			.fill("モデルがなくても入力できる");
		await page.getByRole("button", { name: "会話を続ける" }).click();
		await expect(page.getByLabel("会話の操作回数")).toHaveText("1");
		for (let i = 0; i < 3; i++) {
			await page.getByRole("button", { name: "背景を切り替える" }).click();
			await expect(page.getByText("ほかの背景")).toBeVisible();
			await page.getByRole("button", { name: "背景を切り替える" }).click();
			await expect(page.locator(".avatar-background")).toHaveAttribute(
				"data-avatar-state",
				"load-failed",
			);
		}
		expect(errors).toEqual([]);
		expect(await page.locator("canvas").count()).toBe(0);
	} finally {
		await browser.close();
	}
});

declare global {
	interface Window {
		avatarFrameCount: () => number;
	}
}

test("the installed background works with the production content policy and owns one cancellable draw loop", async ({
	playwright,
}) => {
	test.setTimeout(150_000);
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
	const page = await browser.newPage();
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	try {
		await page.addInitScript(() => {
			const pending = new Set<number>();
			const request = window.requestAnimationFrame.bind(window),
				cancel = window.cancelAnimationFrame.bind(window);
			window.requestAnimationFrame = (callback) => {
				const id = request((time) => {
					pending.delete(id);
					callback(time);
				});
				pending.add(id);
				return id;
			};
			window.cancelAnimationFrame = (id) => {
				pending.delete(id);
				cancel(id);
			};
			window.avatarFrameCount = () => pending.size;
		});
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/avatars/maid.glb")
				return route.fulfill({ path: resolve("web/public", "." + path) });
			if (path === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(join(directory, "avatar-lifecycle.fixture.js")),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				headers: {
					"Content-Security-Policy":
						"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'",
				},
				body: '<body><div id="root"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__avatar_policy__");
		await page.addStyleTag({
			content: stageCss,
		});
		await expect(page.locator(".avatar-background")).toHaveAttribute(
			"data-avatar-state",
			"ready",
		);
		await expect
			.poll(() => page.evaluate(() => window.avatarFrameCount()))
			.toBe(1);
		await page.emulateMedia({ reducedMotion: "reduce" });
		await expect
			.poll(() => page.evaluate(() => window.avatarFrameCount()))
			.toBe(0);
		await page.emulateMedia({ reducedMotion: "no-preference" });
		await expect
			.poll(() => page.evaluate(() => window.avatarFrameCount()))
			.toBe(1);
		for (let i = 0; i < 3; i++) {
			await page.getByRole("button", { name: "背景を切り替える" }).click();
			await expect(page.locator("canvas")).toHaveCount(0);
			await expect
				.poll(() => page.evaluate(() => window.avatarFrameCount()))
				.toBe(0);
			await page.getByRole("button", { name: "背景を切り替える" }).click();
			await expect(page.locator(".avatar-background")).toHaveAttribute(
				"data-avatar-state",
				"ready",
			);
			await expect(page.locator("canvas")).toHaveCount(1);
			await expect
				.poll(() => page.evaluate(() => window.avatarFrameCount()))
				.toBe(1);
		}
		await expect(page.locator('script[src*="/live2d/"]')).toHaveCount(0);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
