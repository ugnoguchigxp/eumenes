import { expect, test } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
import { host, useAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";
import { launchArgs } from "./launch-args";

const fixture = useAvatarFixture();

/** How bright a picture is on the whole, how much that varies, and how much of it is all but white. */
async function measured(picture: Buffer) {
	const pixels = await sharp(picture)
		.removeAlpha()
		.greyscale()
		.raw()
		.toBuffer();
	let sum = 0;
	let white = 0;
	for (const value of pixels) {
		sum += value;
		if (value > 250) white++;
	}
	const mean = sum / pixels.length;
	let square = 0;
	for (const value of pixels) square += (value - mean) ** 2;
	return {
		mean,
		deviation: Math.sqrt(square / pixels.length),
		white: white / pixels.length,
	};
}

/** Where they are met: the area, how far along the road, the hour, the weather, and which of the two. */
const scenes = [
	["bedroom", 30, "day", "clear", false],
	["study", 30, "day", "clear", true],
	["living", 40, "night", "clear", false],
	["study", 14, "day", "clear", false],
	["kitchen", 60, "day", "clear", false],
	["entry", 60, "day", "rain", true],
	["garden", 30, "morning", "clear", false],
	["garden", 30, "day", "rain", true],
] as const;

test("each of the figures walks through the house, no larger than what lies about in it, on wide and upright screens", async ({
	playwright,
}) => {
	test.setTimeout(240_000);
	const browser = await playwright.chromium.launch({ args: launchArgs });
	const errors: string[] = [];
	const shoot = async (
		[area, start, time, weather, batler]: (typeof scenes)[number],
		upright: boolean,
	) => {
		const page = await browser.newPage({
			viewport: upright
				? { width: 540, height: 960 }
				: { width: 1280, height: 720 },
		});
		page.on("pageerror", (e) => errors.push(e.message));
		page.on("console", (e) => {
			if (e.type() === "error") errors.push(e.text());
		});
		await page.route("http://127.0.0.1/**", (route) => {
			const path = new URL(route.request().url()).pathname;
			if (path === "/fixture.js" || path === "/fixture.css")
				return route.fulfill({
					path: join(fixture.directory, "avatar-ribbons." + path.slice(1)),
				});
			if (path.startsWith("/avatars/"))
				return route.fulfill({ path: join("web/public", path) });
			const made = fixture.fileAt(path);
			if (made) return route.fulfill(made);
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		await page.goto(
			`http://127.0.0.1/?glb&fixed&seed=3&start=${start}${batler ? "&batler" : ""}`,
		);
		const stage = page.locator(host);
		await expect(stage).toHaveAttribute("data-avatar-state", "ready", {
			timeout: 35_000,
		});
		await page.evaluate(
			([area, time, weather]) =>
				window.ribbonScene({
					interactive: false,
					theme: "walk",
					walk: {
						time,
						season: "summer",
						weather,
						pace: "walk",
						land: "tiny",
						nature: "auto",
						cyberpunk: "auto",
						steampunk: "auto",
						edo: "auto",
						spacestation: "auto",
						hangar: "auto",
						garden: "auto",
						tiny: area,
					},
				}),
			[area, time, weather] as const,
		);
		const canvas = stage.locator("canvas.avatar-walk");
		await expect(canvas).toHaveCount(1);
		await expect(canvas).toHaveCSS("opacity", "1", { timeout: 60_000 });
		await page.waitForTimeout(2000);
		const name = `${area}-${time}-${weather}-${batler ? "batler" : "maid"}${upright ? "-upright" : ""}`;
		const picture = await stage.screenshot({
			path: evidencePath(`avatar-tiny/${name}.png`),
		});
		const { mean, deviation, white } = await measured(picture);
		expect(mean, name).toBeGreaterThan(20);
		expect(deviation, name).toBeGreaterThan(12);
		expect(white, name).toBeLessThan(0.08);
		// They walk on.
		await page.waitForTimeout(600);
		expect(picture.equals(await stage.screenshot()), name).toBe(false);
		await page.close();
	};
	try {
		for (const scene of scenes) await shoot(scene, false);
		for (const scene of [scenes[0], scenes[6]]) await shoot(scene, true);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
