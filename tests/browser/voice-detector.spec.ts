import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import react from "@vitejs/plugin-react";
import { build } from "vite";

declare global {
	interface Window {
		voiceDetectorFixtureTracks: MediaStreamTrack[];
	}
}

test.use({
	permissions: ["microphone"],
	launchOptions: {
		args: [
			"--mute-audio",
			"--use-fake-device-for-media-stream",
			"--use-fake-ui-for-media-stream",
		],
	},
});

const origin = "https://voice-detector.test";
const headers = {
	"content-security-policy":
		"default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:",
};
let directory: string;

test.beforeAll(async () => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-voice-detector-"));
	await build({
		configFile: false,
		plugins: [react()],
		logLevel: "error",
		build: {
			outDir: directory,
			rollupOptions: {
				input: resolve("tests/browser/voice-detector.fixture.tsx"),
				output: { entryFileNames: "fixture.js" },
			},
		},
	});
});

test.afterAll(() => rmSync(directory, { recursive: true, force: true }));

for (const failure of [
	{ asset: ".onnx", status: 503, reason: "model_fetch_failed" },
	{ asset: ".wasm", status: 503, reason: "wasm_fetch_failed" },
	{ asset: ".onnx", status: 200, reason: "initialization_failed" },
]) {
	test(`reports ${failure.reason} once and restarts in the same page`, async ({
		context,
		page,
	}) => {
		let unavailable = true;
		await context.route(`${origin}/**`, (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/")
				return route.fulfill({
					contentType: "text/html; charset=utf-8",
					headers,
					body: '<!doctype html><html lang="ja"><div id="root"></div><script type="module" src="/fixture.js"></script></html>',
				});
			if (unavailable && path.endsWith(failure.asset))
				return route.fulfill({
					status: failure.status,
					body: "fixture failure",
				});
			if (path === "/fixture.js" || /^\/assets\/[\w.-]+$/.test(path))
				return route.fulfill({ path: join(directory, path.slice(1)), headers });
			return route.abort();
		});
		await page.addInitScript(() => {
			// Worklet requests bypass Playwright routing. Run the built recorder from its served bytes.
			const addModule = AudioWorklet.prototype.addModule;
			AudioWorklet.prototype.addModule = async function (url, options) {
				const response = await fetch(url);
				const moduleUrl = URL.createObjectURL(await response.blob());
				try {
					await addModule.call(this, moduleUrl, options);
				} finally {
					URL.revokeObjectURL(moduleUrl);
				}
			};
			window.voiceDetectorFixtureTracks = [];
			const getUserMedia = navigator.mediaDevices.getUserMedia.bind(
				navigator.mediaDevices,
			);
			navigator.mediaDevices.getUserMedia = async (constraints) => {
				const stream = await getUserMedia(constraints);
				window.voiceDetectorFixtureTracks.push(...stream.getAudioTracks());
				return stream;
			};
		});
		await page.goto(origin);
		const tracks = () =>
			page.evaluate(() =>
				window.voiceDetectorFixtureTracks.map((track) => track.readyState),
			);
		const start = page.getByRole("button", { name: "音声を開始" });
		const notices = page.getByRole("article", { name: "会話エラー" });
		await start.click();
		await expect(
			notices.filter({ hasText: "音声処理に失敗しました" }),
		).toBeVisible();
		await expect(notices).toHaveCount(1);
		await expect(notices).toContainText("「音声を開始」を押して");
		await expect.poll(tracks).toEqual(["ended"]);
		await notices.getByRole("button", { name: "エラーの詳細" }).click();
		const report = page.getByLabel("エラーレポート本文");
		await expect(report).toContainText(
			"エラーコード: voice_detector_unavailable",
		);
		await expect(report).toContainText(`音声検出の失敗理由: ${failure.reason}`);
		await expect(report).toContainText(/経過時間: \d+ ms/);
		if (failure.status === 503) await expect(report).toContainText("HTTP: 503");
		else await expect(report).not.toContainText("HTTP:");
		await expect(report).not.toContainText("fixture failure");
		await page.keyboard.press("Escape");
		await expect(report).toBeHidden();

		unavailable = false;
		const navigationStart = await page.evaluate(() => performance.timeOrigin);
		await start.click();
		await expect(page.getByTestId("input-phase")).toHaveText("ready");
		await expect(notices).toHaveCount(0);
		expect(await page.evaluate(() => performance.timeOrigin)).toBe(
			navigationStart,
		);
		await page.getByRole("button", { name: "マイクを停止" }).click();
		await expect.poll(tracks).toEqual(["ended", "ended"]);
	});
}
