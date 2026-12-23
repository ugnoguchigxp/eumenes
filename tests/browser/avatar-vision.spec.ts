import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
import { host, useAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();

const pixels = (picture: Buffer) =>
	sharp(picture).removeAlpha().raw().toBuffer();
/** The mean difference of two pictures, 0 to 255. */
async function difference(a: Buffer, b: Buffer) {
	const [x, y] = await Promise.all([pixels(a), pixels(b)]);
	let sum = 0;
	for (let i = 0; i < x.length; i++) sum += Math.abs(x[i]! - y[i]!);
	return sum / x.length;
}
/** The mean of each channel where the figure stands, or beside it: without a theme that keeps its colour. */
async function colours(picture: Buffer, beside = false) {
	const part = await sharp(picture)
		.removeAlpha()
		.extract({ left: beside ? 60 : 430, top: 60, width: 100, height: 290 })
		.toBuffer();
	return (await sharp(part).stats()).channels.map(({ mean }) => mean);
}

async function serve(page: Page) {
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/fixture.js" || path === "/fixture.css")
			return route.fulfill({
				path: join(fixture.directory, "avatar-ribbons." + path.slice(1)),
			});
		const file = fixture.fileAt(path);
		if (file) return route.fulfill(file);
		if (path === "/avatars/maid.glb")
			return route.fulfill({ path: join("web/public", path) });
		return route.fulfill({
			contentType: "text/html; charset=utf-8",
			body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
		});
	});
}

test("a vision draws the figure and the theme alike, but for the fire that spares the figure, stands still with reduced motion, and leaves no trace", async ({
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
		await serve(page);
		await page.goto("http://127.0.0.1/?glb&fixed&seed=7&start=790&hour=12");
		const stage = page.locator(host);
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");

		// The section stands right after the themes, whatever theme is chosen.
		await page.getByText("背景テーマ").click();
		const section = page.getByRole("group", { name: "ビジョン" });
		await expect(section).toBeVisible();
		expect(
			await section.evaluate((node) =>
				node.previousElementSibling?.getAttribute("aria-label"),
			),
		).toBe("背景テーマ");
		const choice = (name: string) =>
			section.getByRole("button", { name, exact: true });
		await expect(choice("通常")).toHaveAttribute("aria-pressed", "true");
		await choice("Code").click();
		await expect(choice("Code")).toHaveAttribute("aria-pressed", "true");
		await choice("通常").click();
		await page.getByText("背景テーマ").click();

		const show = async (
			next: Parameters<typeof window.ribbonScene>[0],
			name: string,
		) => {
			await page.evaluate((next) => window.ribbonScene(next), {
				interactive: false,
				...next,
			});
			/** Once two pictures in a row are the same: a still scene has settled. */
			let last = await stage.screenshot();
			await expect
				.poll(
					async () => {
						const before = last;
						await page.waitForTimeout(700);
						last = await stage.screenshot();
						return difference(before, last);
					},
					{ timeout: 20_000 },
				)
				.toBe(0);
			return stage.screenshot({
				path: evidencePath(`avatar-vision/${name}.png`),
			});
		};
		for (const theme of ["none", "submarine"] as const) {
			if (theme === "submarine") {
				await page.evaluate(() =>
					window.ribbonScene({ theme: "submarine", interactive: false }),
				);
				await page.waitForFunction(
					() => window.submarinePlace?.()?.stage === "floor",
				);
				await page.waitForTimeout(4000);
			}
			const plain = await show({ theme, vision: "none" }, `${theme}-none`);
			const seen: Buffer[] = [];
			for (const vision of ["wireframe", "code", "flame"] as const) {
				const picture = await show({ theme, vision }, `${theme}-${vision}`);
				if (theme === "none" && vision === "flame") {
					// Nothing is there to burn.
					expect(await difference(plain, picture)).toBeLessThan(0.001);
					continue;
				}
				expect(await difference(plain, picture), vision).toBeGreaterThan(5);
				for (const other of seen)
					expect(await difference(other, picture), vision).toBeGreaterThan(1);
				seen.push(picture);
			}
			const code = await colours(seen[1]!);
			expect(code[1]!).toBeGreaterThan(code[0]! * 1.5);
			expect(code[1]!).toBeGreaterThan(code[2]! * 1.5);
			if (seen[2]) {
				const flame = await colours(seen[2], true);
				expect(flame[0]!).toBeGreaterThan(flame[2]! * 2);
			}
			const again = await show({ theme, vision: "none" }, `${theme}-again`);
			expect(await difference(plain, again)).toBeLessThan(0.001);
		}
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
