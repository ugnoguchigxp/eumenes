import { expect, test } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
import { host, useAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();
const folder = "avatar-projector-2026-12-23/";
/** The figure and what it stands on, before black: neither the menus nor the theme behind. */
const alone =
	".avatar-menus, .avatar-submarine, .avatar-space {visibility:hidden !important} .avatar-background {background:black !important}";

/** How many pixels show anything under the soles, and how many of the figure are a hologram's cyan. */
async function parts(picture: Buffer) {
	const { data, info } = await sharp(picture)
		.removeAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	let under = 0;
	let cyan = 0;
	for (let y = 0; y < info.height; y++)
		for (let x = 0; x < info.width; x++) {
			const i = (y * info.width + x) * 3;
			const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
			// To the side of the feet: only the projector is that wide.
			const aside = Math.abs(x / info.width - 0.5) > 0.07;
			if (y > info.height * 0.86 && aside && Math.max(r, g, b) > 45) under++;
			if (y < info.height * 0.6 && b > 90 && b > r + 45 && g > r + 28) cyan++;
		}
	return { under, cyan };
}

test("under the sea the maid is a hologram over its projector until another shading is chosen; elsewhere there is none", async ({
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
	try {
		const page = await browser.newPage({
			viewport: { width: 960, height: 540 },
			reducedMotion: "reduce",
		});
		const errors: string[] = [];
		page.on("pageerror", (e) => errors.push(e.message));
		page.on("console", (e) => {
			if (e.type() === "error") errors.push(e.text());
		});
		const projectors: string[] = [];
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/fixture.js" || path === "/fixture.css")
				return route.fulfill({
					path: join(fixture.directory, "avatar-ribbons." + path.slice(1)),
				});
			const file = fixture.fileAt(path);
			if (file) return route.fulfill(file);
			if (path.startsWith("/avatars/")) {
				if (path.endsWith("hologram-base.glb")) projectors.push(path);
				return route.fulfill({ path: join("web/public", path) });
			}
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		const stage = page.locator(host);
		const scene = (next: Parameters<typeof window.ribbonScene>[0]) =>
			page.evaluate((next) => window.ribbonScene(next), next);
		const seen = async () =>
			parts(await stage.screenshot({ style: alone, animations: "disabled" }));
		const projected = async () => {
			await expect
				.poll(async () => (await seen()).under, { timeout: 30_000 })
				.toBeGreaterThan(800);
			expect((await seen()).cyan).toBeGreaterThan(6000);
		};
		const plain = async () => {
			await expect.poll(async () => (await seen()).cyan).toBeLessThan(1500);
			expect((await seen()).under).toBeLessThan(50);
		};
		const menu = page.getByText("モデルの表示調整");
		const shader = (name: string) =>
			page
				.getByRole("group", { name: "シェーダー", exact: true })
				.getByRole("button", { name, exact: true });

		await page.goto("http://127.0.0.1/?glb&seed=7&start=12&hour=12");
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");
		await scene({ theme: "none" });
		await plain();
		expect(projectors).toEqual([]);

		await scene({ theme: "submarine" });
		await projected();
		await stage.screenshot({ path: evidencePath(folder + "page-sea.png") });
		await menu.click();
		await expect(shader("ホログラム")).toHaveAttribute("aria-pressed", "true");
		await shader("標準").click();
		await plain();
		await shader("ホログラム").click();
		await projected();
		await shader("クレイ").click();
		await plain();

		// What was chosen stays, there and elsewhere.
		await scene({ theme: "none" });
		await expect(shader("クレイ")).toHaveAttribute("aria-pressed", "true");
		await scene({ theme: "submarine" });
		await expect(shader("クレイ")).toHaveAttribute("aria-pressed", "true");
		await plain();
		// Out of the theme and back, one left as she is becomes a hologram again, whatever she wears.
		await scene({ theme: "none" });
		await shader("標準").click();
		await scene({ theme: "submarine", outfit: "knit" });
		await expect(shader("ホログラム")).toHaveAttribute("aria-pressed", "true");
		await projected();

		// A hologram chosen for the other themes has no projector there.
		await scene({ theme: "none" });
		await shader("ホログラム").click();
		await expect.poll(async () => (await seen()).cyan).toBeGreaterThan(6000);
		const count = projectors.length;
		await page.waitForTimeout(500);
		expect(projectors).toHaveLength(count);

		// Batler has no ship: in space the projector comes with the hologram chosen for him.
		await page.goto("http://127.0.0.1/?glb&batler&seed=54");
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");
		await scene({ theme: "space" });
		await plain();
		expect(projectors).toHaveLength(count);
		await menu.click();
		await shader("ホログラム").click();
		await projected();
		await stage.screenshot({ path: evidencePath(folder + "page-batler.png") });
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
