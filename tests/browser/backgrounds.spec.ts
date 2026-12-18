import { expect, test } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFixture } from "./fixture";
import { closeArtifact, openSettings, saveSettings } from "./artifact-launcher";

test.use({
	launchOptions: {
		args: [
			"--mute-audio",
			process.platform === "darwin"
				? "--use-angle=metal"
				: "--use-angle=swiftshader",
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

test("the AI maid is the default and switching both ways persists and releases the previous canvas", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const maidName = "AIメイドさん（3D）";
	const choices = [maidName, "Midnight（3D）", "Spatial"];
	const maid = page.locator(".avatar-background");
	const spatial = page.locator(".spatial-background");
	let live2dRequests = 0;
	const models: string[] = [];
	page.on("request", (request) => {
		const path = new URL(request.url()).pathname;
		if (path.startsWith("/avatars/")) models.push(path);
		if (path.startsWith("/live2d/")) live2dRequests++;
	});

	await page.goto(`http://127.0.0.1:${webPort}/`);
	await expect(maid).toHaveAttribute("data-avatar-state", "ready");
	const menu = page.getByRole("combobox", { name: "会話の背景" });
	await expect(menu).toContainText(maidName);
	const maidCanvas = await maid
		.locator("canvas:not(.avatar-ribbons)")
		.elementHandle();
	expect(maidCanvas).toBeTruthy();
	await openSettings(page, "表示");
	const options = page.getByRole("group", { name: "会話の背景" });
	await expect(options.getByRole("button")).toHaveText(choices);
	await expect(options.getByRole("button", { name: maidName })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await options.getByRole("button", { name: "Spatial" }).click();
	await saveSettings(page);
	await closeArtifact(page, "表示");
	await closeArtifact(page, "設定");
	await expect(spatial).toHaveAttribute("data-background-state", "ready");
	await expect(spatial.locator("canvas")).toBeVisible();
	expect(await maidCanvas!.evaluate((canvas) => canvas.isConnected)).toBe(
		false,
	);
	await expect(maid).toHaveCount(0);
	await expect(page.getByRole("button", { name: "状態を見る" })).toHaveCount(0);
	await expect(page.getByRole("combobox", { name: "会話モデル" })).toHaveCount(
		0,
	);
	await expect(spatial).toHaveAttribute("data-model-count", "14");
	await expect(page.getByRole("textbox", { name: "メッセージ" })).toBeVisible();
	await page.screenshot({ path: "test-results/spatial-background.png" });
	expect(live2dRequests).toBe(0);
	await page.reload();
	await expect(spatial).toHaveAttribute("data-background-state", "ready");
	await expect(menu).toContainText("Spatial");
	expect(live2dRequests).toBe(0);
	expect(models).toEqual(["/avatars/maid.glb"]);
	const spatialCanvas = await spatial.locator("canvas").elementHandle();
	await menu.click();
	await expect(page.getByRole("listbox").getByRole("option")).toHaveText(
		choices,
	);
	await page.getByRole("option", { name: maidName }).click();
	await expect(maid).toHaveAttribute("data-avatar-state", "ready");
	await expect(spatial).toHaveCount(0);
	expect(await spatialCanvas!.evaluate((canvas) => canvas.isConnected)).toBe(
		false,
	);
	await page.reload();
	await expect(maid).toHaveAttribute("data-avatar-state", "ready");
	await expect(menu).toContainText(maidName);
	expect(live2dRequests).toBe(0);
});
