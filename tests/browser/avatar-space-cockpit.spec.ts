import { expect, test } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
import { host, useAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();
const folder = "avatar-space-overhaul-2026-12-22/cockpit/";
const noControls = ".avatar-menus {visibility:hidden !important}";

async function foreground(picture: Buffer) {
	const {
		data,
		info: { width, height },
	} = await sharp(picture)
		.removeAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	let left = 0,
		right = 0,
		beam = 0,
		speaker = 0;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 3;
			const r = data[i]!,
				g = data[i + 1]!,
				b = data[i + 2]!;
			if (y > height * 0.65 && Math.max(r, g, b) > 45) {
				if (x < width * 0.36) left++;
				if (x > width * 0.73) right++;
			}
			if (
				b > r + 45 &&
				g > r + 28 &&
				b > 90 &&
				x > width * 0.43 &&
				x < width * 0.77
			) {
				if (y > height * 0.79) beam++;
				if (y < height * 0.58) speaker++;
			}
		}
	}
	return { left, right, beam, speaker };
}

test("choosing space with the maid seats the pilot and projects the speaker through a jump", async ({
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
			if (path.startsWith("/avatars/")) {
				requests.push(path);
				return route.fulfill({ path: join("web/public", path) });
			}
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__flight__?glb&seed=54");
		const stage = page.locator(host);
		const picture = (name: string) =>
			stage.screenshot({
				path: evidencePath(folder + name + ".png"),
				style: noControls,
			});
		const region = async () =>
			foreground(
				await stage.screenshot({
					style:
						noControls +
						".avatar-space {visibility:hidden !important} .avatar-background {background:black !important}",
				}),
			);
		const panel = page.getByText("モデルの表示調整");
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");
		expect(requests).toEqual(["/avatars/maid.glb"]);
		const menu = page.getByText("背景テーマ");
		await menu.click();
		await page
			.getByRole("group", { name: "背景テーマ" })
			.getByRole("button", { name: "宇宙旅行", exact: true })
			.click();
		await menu.click();
		await expect(stage.locator("canvas")).toHaveCount(2);
		await expect
			.poll(() => requests.filter((p) => p.endsWith("cockpit.glb")).length)
			.toBe(1);
		await expect.poll(async () => (await region()).left).toBeGreaterThan(10000);
		await picture("desktop-cruise");
		const still = await region();
		expect(still.right).toBe(0);
		expect(still.beam).toBeGreaterThan(400);
		expect(still.speaker).toBeGreaterThan(2000);
		expect(await region()).toEqual(still);
		await page.setViewportSize({ width: 420, height: 820 });
		await picture("portrait");
		expect((await region()).left).toBeGreaterThan(5000);
		await page.setViewportSize({ width: 800, height: 800 });
		await picture("square");
		await page.setViewportSize({ width: 1280, height: 720 });
		await panel.click();
		const shaders = page.getByRole("group", {
			name: "シェーダー",
			exact: true,
		});
		await expect(
			shaders.getByRole("button", { name: "ホログラム", exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		for (const name of [
			"アニメ",
			"ぬいぐるみ",
			"漫画",
			"錆",
			"メタル",
			"火",
			"水",
			"土",
			"風",
			"雷",
			"闇",
			"光",
			"クレイ",
			"標準",
			"ホログラム",
		]) {
			const choice = shaders.getByRole("button", { name, exact: true });
			await choice.click();
			await expect(choice).toHaveAttribute("aria-pressed", "true");
			// Until the chosen one is ready, the picture before it stays; water is as blue as the projector's own light.
			if (name === "水")
				await expect
					.poll(async () => (await region()).speaker, { message: name })
					.toBeGreaterThan(8000);
			else if (name !== "ホログラム")
				await expect
					.poll(async () => (await region()).speaker, { message: name })
					.toBeLessThan(2000);
			const frame = await region();
			expect(frame.left).toBeGreaterThan(10000);
			// The projector is there only under the hologram.
			if (name === "ホログラム") {
				expect(frame.speaker).toBeGreaterThan(8000);
				expect(frame.beam).toBeGreaterThan(6000);
			} else if (name !== "水") {
				// The cockpit's own panels reach into that part.
				expect(frame.beam, name).toBeLessThan(3000);
			}
			if (name === "アニメ") await picture("anime");
		}
		const x = page.getByRole("slider", { name: "左右の位置", exact: true });
		await x.fill("-24");
		await picture("right-seat");
		expect((await region()).right).toBeGreaterThan(10000);
		await x.fill("0");
		await page.getByRole("button", { name: "胸上", exact: true }).click();
		await picture("close-up");
		await page.getByRole("button", { name: "全身", exact: true }).click();
		await panel.click();
		await page.emulateMedia({ reducedMotion: "no-preference" });
		await page.evaluate(() => window.spaceJump());
		const phase = async (name: string, start: number, end: number) => {
			await page.waitForFunction(
				([lo, hi]) => {
					const frame = window.spaceFlight();
					return (
						frame?.clip === "motion_cockpit_voyage" &&
						frame.time >= lo! &&
						frame.time < hi!
					);
				},
				[start, end],
				{ timeout: 15_000 },
			);
			await picture(name);
		};
		await phase("lever", 17.15, 18);
		await phase("tunnel", 19.3, 21.5);
		await phase("rest", 24, 26.5);
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.evaluate(() => window.ribbonScene({ theme: "none" }));
		await expect(stage.locator("canvas")).toHaveCount(1);
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");
		await picture("ordinary");
		expect((await region()).left).toBeLessThan(1000);
		expect(requests.filter((p) => p === "/avatars/maid.glb")).toHaveLength(1);
		expect(
			requests.filter((p) => p === "/avatars/hologram-base.glb"),
		).toHaveLength(1);
		await page.evaluate(() => window.ribbonScene({ theme: "space" }));
		await expect.poll(async () => (await region()).left).toBeGreaterThan(10000);
		expect(requests.filter((p) => p === "/avatars/maid.glb")).toHaveLength(1);
		expect(requests.filter((p) => p === "/avatars/cockpit.glb")).toHaveLength(
			2,
		);
		const count = requests.length;
		await page.goto("http://127.0.0.1/__flight__?glb&batler&seed=54");
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");
		await page.evaluate(() => window.ribbonScene({ theme: "space" }));
		await expect(stage.locator("canvas.avatar-space")).toHaveCount(1);
		await picture("batler");
		expect(requests.slice(count)).toEqual(["/avatars/batler.glb"]);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
