import { expect, test } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
import { host, useAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();

/** The picture's mean brightness and how much it varies: a blank or one-colour picture fails. */
async function spread(picture: Buffer) {
	const pixels = await sharp(picture)
		.removeAlpha()
		.greyscale()
		.raw()
		.toBuffer();
	let sum = 0;
	for (const value of pixels) sum += value;
	const mean = sum / pixels.length;
	let square = 0;
	for (const value of pixels) square += (value - mean) ** 2;
	return { mean, deviation: Math.sqrt(square / pixels.length) };
}

test("the flight draws each country, at day and at sunset, flies on and leaves no errors", async ({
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
	const page = await browser.newPage({
		viewport: { width: 1280, height: 720 },
	});
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (e) => {
		if (e.type() === "error") errors.push(e.text());
	});
	try {
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/fixture.js" || path === "/fixture.css")
				return route.fulfill({
					path: join(fixture.directory, "avatar-ribbons." + path.slice(1)),
				});
			const worker = fixture.fileAt(path);
			if (worker) return route.fulfill(worker);
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto("http://127.0.0.1/__flight__?seed=5");
		const stage = page.locator(host);
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");
		const canvas = stage.locator("canvas.avatar-flight");
		for (const time of ["day", "sunset"] as const)
			for (const land of [
				"clouds",
				"ocean",
				"archipelago",
				"desert",
				"glacier",
				"volcano",
			] as const) {
				await page.evaluate(
					([time, land]) =>
						window.ribbonScene({
							interactive: false,
							theme: "flight",
							flight: { time, land },
						}),
					[time, land] as const,
				);
				await expect(canvas).toHaveCount(1);
				// The mountains or the dunes being made (the first time), the fade over to the country, and
				// the sky's turn to the time.
				await page.waitForTimeout(7000);
				await expect(canvas).toHaveCSS("opacity", "1", { timeout: 30_000 });
				const picture = await stage.screenshot({
					path: evidencePath(`avatar-flight/${land}-${time}.png`),
				});
				const { mean, deviation } = await spread(picture);
				expect(mean, `${land} at ${time}`).toBeGreaterThan(20);
				expect(deviation, `${land} at ${time}`).toBeGreaterThan(6);
			}
		// It flies on: two pictures a moment apart differ.
		const before = await stage.screenshot();
		await page.waitForTimeout(1000);
		const after = await stage.screenshot();
		expect(before.equals(after)).toBe(false);
		// The theme menu chooses the country; leaving the theme takes the canvas away.
		await page.evaluate(() => window.ribbonScene({ interactive: true }));
		await page.getByText("背景テーマ").click();
		const islands = page.getByRole("radio", {
			name: "南国・諸島",
			exact: true,
		});
		await islands.click();
		await expect(islands).toBeChecked();
		await page.getByRole("radio", { name: "海", exact: true }).click();
		await expect(
			page.getByRole("radio", { name: "海", exact: true }),
		).toBeChecked();
		await page.evaluate(() => window.ribbonScene({ theme: "none" }));
		await expect(canvas).toHaveCount(0);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
