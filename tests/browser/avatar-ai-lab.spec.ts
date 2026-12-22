import { expect, test } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
import { host, useAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();

async function difference(a: Buffer, b: Buffer, top: number, height: number) {
	const region = (input: Buffer) =>
		sharp(input)
			.removeAlpha()
			.extract({ left: 160, width: 960, top, height })
			.raw()
			.toBuffer();
	const [x, y] = await Promise.all([region(a), region(b)]);
	let delta = 0;
	for (let i = 0; i < x.length; i++) delta += Math.abs(x[i]! - y[i]!);
	return delta / x.length;
}

test("AI lab has its own environment, keeps rain, snow and fog outdoors and releases the view", async ({
	playwright,
}) => {
	test.setTimeout(100_000);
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
		viewport: { width: 1280, height: 720 },
		reducedMotion: "reduce",
	});
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (e) => {
		if (e.type() === "error") errors.push(e.text());
	});
	const requests: string[] = [];
	try {
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/fixture.js" || path === "/fixture.css")
				return route.fulfill({
					path: join(fixture.directory, "avatar-ribbons." + path.slice(1)),
				});
			const worker = fixture.workerAt(path);
			if (worker) return route.fulfill(worker);
			if (path.startsWith("/assets/")) {
				requests.push(path);
				return route.fulfill({
					path: join("web/src/domains/avatar/ai-lab", path),
				});
			}
			if (path === "/avatars/maid.glb")
				return route.fulfill({ path: join("web/public", path) });
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__ai_lab__");
		const stage = page.locator(host);
		const canvas = stage.locator("canvas.avatar-ai-lab");
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");
		expect(requests).toEqual([]);
		const choose = async (name: string) => {
			const menu = page.getByText("背景テーマ");
			await menu.click();
			const choice = page
				.getByRole("group", { name: "背景テーマ" })
				.getByRole("button", { name, exact: true });
			await choice.click();
			await expect(choice).toHaveAttribute("aria-pressed", "true");
			await menu.click();
		};
		await choose("AI研究室");
		await expect(canvas).toHaveAttribute("width", "1280");
		await expect(stage.locator("canvas")).toHaveCount(2);
		const options = page.getByRole("group", { name: "AI研究室の設定" });
		await page.getByText("背景テーマ").click();
		await expect(options).toBeVisible();
		await expect(page.getByRole("radiogroup")).toHaveCount(3);
		const radio = (name: string) =>
			page.getByRole("radio", { name, exact: true });
		const capture = (name: string) =>
			stage.screenshot({
				path: evidencePath(`ai-lab/${name}.png`),
				style: ".avatar-menus{visibility:hidden!important}",
			});
		await radio("冬").check();
		await radio("夜").check();
		await radio("快晴").check();
		const night = await capture("clear-night");
		await radio("雨").check();
		const rain = await capture("rain-night");
		await stage.screenshot({ path: evidencePath("ai-lab/menu.png") });
		await radio("雪").check();
		const snow = await capture("snow-night");
		await radio("霧").check();
		const fogNight = await capture("fog-night");
		await radio("日中").check();
		await radio("晴れ").check();
		const day = await capture("fine-day");
		await radio("夕焼け").check();
		const sunset = await capture("sunset");
		await radio("霧").check();
		const fog = await capture("fog");
		expect(errors).toEqual([]);
		for (const weather of [rain, snow, fogNight]) {
			expect(await difference(night, weather, 40, 330)).toBeGreaterThan(3);
			expect(await difference(night, weather, 520, 185)).toBeLessThan(0.05);
		}
		expect(await difference(rain, snow, 40, 330)).toBeGreaterThan(1);
		expect(await difference(night, day, 40, 330)).toBeGreaterThan(30);
		expect(await difference(day, sunset, 40, 330)).toBeGreaterThan(10);
		expect(await difference(sunset, fog, 200, 190)).toBeGreaterThan(3);
		expect(requests.sort()).toEqual([
			"/assets/day.avif",
			"/assets/night.avif",
			"/assets/outlook.glb",
		]);
		expect((await capture("still")).equals(fog)).toBe(true);
		await page.keyboard.press("Escape");
		await choose("車窓");
		await expect(canvas).toHaveCount(0);
		await page.getByText("背景テーマ").click();
		await expect(options).toHaveCount(0);
		await page.keyboard.press("Escape");
		await choose("AI研究室");
		await expect(canvas).toHaveAttribute("width", "1280");
		await page.getByText("背景テーマ").click();
		await expect(radio("霧")).toBeChecked();
		await page.getByRole("button", { name: "自動に戻す" }).click();
		await expect(radio("晴れ")).toBeChecked();
		await expect(
			page
				.getByRole("radiogroup", { name: "時刻" })
				.getByRole("radio", { name: "自動" }),
		).toBeChecked();
		await page.keyboard.press("Escape");
		await page.emulateMedia({ reducedMotion: "no-preference" });
		const first = await capture("moving");
		await page.waitForTimeout(700);
		expect((await capture("later")).equals(first)).toBe(false);
		await choose("なし");
		await expect(stage.locator("canvas")).toHaveCount(1);
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.goto("http://127.0.0.1/__ai_lab__?glb");
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");
		await page.evaluate(() =>
			window.ribbonScene({
				theme: "ai-lab",
				aiLab: { time: "night", season: "winter", weather: "fine" },
			}),
		);
		await expect(canvas).toHaveAttribute("width", "1280");
		await capture("with-avatar");
		// Keep the lab independent of the user's saved framing. Check a view beside the desk too.
		const adjust = page.getByText("モデルの表示調整");
		await adjust.click();
		await page.getByLabel("ズーム", { exact: true }).fill("59");
		await page.getByLabel("左右の位置", { exact: true }).fill("32");
		await page.getByLabel("上下の位置", { exact: true }).fill("5");
		await adjust.click();
		await capture("beside-desk");
		await adjust.click();
		await page.getByRole("button", { name: "全身", exact: true }).click();
		await adjust.click();
		await page.setViewportSize({ width: 420, height: 820 });
		await expect(canvas).toHaveAttribute("width", "420");
		await capture("portrait");
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
