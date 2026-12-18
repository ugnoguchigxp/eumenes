import { expect, test } from "@playwright/test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFixture } from "./fixture";
import { closeArtifact, openSettings, saveSettings } from "./artifact-launcher";

test.use({
	launchOptions: {
		args: [
			"--mute-audio",
			"--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	},
});

const fixture = createFixture();
let webPort: number;
let dir: string;
test.beforeAll(async () => {
	const apiPort = await fixture.port();
	webPort = await fixture.port();
	dir = mkdtempSync(join(tmpdir(), "eumenes-background-"));
	await fixture.launch(
		["scripts/toolchain-fixture-server.ts"],
		{
			EUMENES_PORT: String(apiPort),
			EUMENES_ORIGIN: `http://127.0.0.1:${webPort}`,
		},
		{ ports: [apiPort] },
	);
	await fixture.launchWeb({
		webPort,
		apiPort,
		token: "fixture-token-for-toolchain-browser",
		cacheDir: join(dir, "vite-cache"),
	});
	await fixture.waitUntil(
		async () => (await fetch(`http://127.0.0.1:${webPort}`)).ok,
		{ message: "background fixture unavailable" },
	);
});
test.afterAll(async () => {
	await fixture.stopAll();
	rmSync(dir, { recursive: true, force: true });
});

test("Live2D is the default and switching both ways persists and releases the previous canvas", async ({
	page,
}) => {
	const hiyoriName = "桃瀬ひより（Live2D）";
	const modelInstalled = existsSync(
		"web/public/live2d/hiyori/Hiyori.model3.json",
	);
	const hiyoriState = modelInstalled ? "ready" : "load-failed";
	const hiyori = page.locator(".hiyori-avatar-background");
	const spatial = page.locator(".spatial-background");
	let live2dRequests = 0;
	await page.route("**/live2d/**", (route) => route.continue());
	page.on("request", (request) => {
		if (new URL(request.url()).pathname.startsWith("/live2d/"))
			live2dRequests++;
	});

	await page.goto(`http://127.0.0.1:${webPort}/`);
	await expect(hiyori).toHaveAttribute("data-avatar-state", hiyoriState);
	const menu = page.getByRole("combobox", { name: "会話の背景" });
	await expect(menu).toContainText(hiyoriName);
	const hiyoriCanvas = modelInstalled
		? // The model's own canvas: the ribbons of light have theirs beside it.
			await hiyori.locator("canvas:not(.avatar-ribbons)").elementHandle()
		: null;
	if (!modelInstalled)
		await expect(hiyori.locator(".hiyori-avatar-unavailable")).toBeVisible();
	await openSettings(page, "表示");
	const options = page.getByRole("group", { name: "会話の背景" });
	await expect(options.getByRole("button")).toHaveText([hiyoriName, "Spatial"]);
	await expect(
		options.getByRole("button", { name: hiyoriName }),
	).toHaveAttribute("aria-pressed", "true");
	await options.getByRole("button", { name: "Spatial" }).click();
	await saveSettings(page);
	await closeArtifact(page, "表示");
	await closeArtifact(page, "設定");
	await expect(spatial).toHaveAttribute("data-background-state", "ready");
	await expect(spatial.locator("canvas")).toBeVisible();
	if (hiyoriCanvas)
		expect(await hiyoriCanvas.evaluate((canvas) => canvas.isConnected)).toBe(
			false,
		);
	await expect(hiyori).toHaveCount(0);
	await expect(page.getByRole("button", { name: "状態を見る" })).toHaveCount(0);
	await expect(page.getByRole("combobox", { name: "会話モデル" })).toHaveCount(
		0,
	);
	await expect(spatial).toHaveAttribute("data-model-count", "14");
	await expect(page.getByRole("textbox", { name: "メッセージ" })).toBeVisible();
	await page.screenshot({ path: "test-results/spatial-background.png" });
	live2dRequests = 0;
	await page.reload();
	await expect(spatial).toHaveAttribute("data-background-state", "ready");
	await expect(menu).toContainText("Spatial");
	expect(live2dRequests).toBe(0);
	const spatialCanvas = await spatial.locator("canvas").elementHandle();
	await menu.click();
	await expect(page.getByRole("listbox").getByRole("option")).toHaveText([
		hiyoriName,
		"Spatial",
	]);
	await page.getByRole("option", { name: hiyoriName }).click();
	await expect(hiyori).toHaveAttribute("data-avatar-state", hiyoriState);
	await expect(spatial).toHaveCount(0);
	expect(await spatialCanvas!.evaluate((canvas) => canvas.isConnected)).toBe(
		false,
	);
	await page.reload();
	await expect(hiyori).toHaveAttribute("data-avatar-state", hiyoriState);
	await expect(menu).toContainText(hiyoriName);
});
