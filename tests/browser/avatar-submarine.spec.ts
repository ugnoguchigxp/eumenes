import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import type {} from "./avatar-ribbons.fixture";
import { host, ribbons, sky, useAvatarFixture } from "./avatar-fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();
const submarine = `${host} canvas.avatar-submarine`;
const train = `${host} canvas.avatar-train`;

test("the submarine is a theme of its own: ahead through the water, down past a sight on the floor, up and a minute afloat", async ({
	playwright,
}) => {
	test.setTimeout(240_000);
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
		viewport: { width: 1000, height: 700 },
	});
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	page.on("console", (message) => {
		if (message.type() === "error") errors.push(message.text());
	});
	try {
		await page.route("http://127.0.0.1/**", (route) => {
			if (new URL(route.request().url()).pathname === "/fixture.js")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: readFileSync(
						join(fixture.directory, "avatar-ribbons.fixture.js"),
					),
				});
			return route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: '<body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
			});
		});
		// Noon, a few seconds into the bright water of the first dive.
		await page.goto(
			"http://127.0.0.1/__avatar_submarine__?hour=12&seed=7&start=12",
			{
				waitUntil: "domcontentloaded",
			},
		);
		await page.addStyleTag({
			content: readFileSync(
				join(fixture.directory, "avatar-ribbons.fixture.css"),
				"utf8",
			),
		});
		await expect(page.locator(host)).toHaveAttribute(
			"data-avatar-state",
			"ready",
		);
		await page.getByText("背景テーマ").click();
		const choice = (name: string) =>
			page
				.getByRole("group", { name: "背景テーマ" })
				.getByRole("button", { name, exact: true });
		await choice("海中探索").click();
		await expect(choice("海中探索")).toHaveAttribute("aria-pressed", "true");
		await expect(page.locator(submarine)).toHaveCount(1);
		await expect(page.locator(ribbons)).toHaveCount(0);
		await expect(page.locator(train)).toHaveCount(0);
		await page.getByText("背景テーマ").click();
		await page.waitForTimeout(1500);
		const shallow = await sky(page, "submarine-shallow");
		// Blue-green water in muted colours, nothing glaring.
		expect(shallow.blue).toBeGreaterThan(shallow.red * 1.3);
		expect((shallow.red + shallow.green + shallow.blue) / 3).toBeGreaterThan(
			40,
		);
		expect(shallow.white).toBeLessThan(0.002);
		expect(Math.max(shallow.red, shallow.green, shallow.blue)).toBeLessThan(
			200,
		);
		// The water goes by.
		await page.waitForTimeout(600);
		const later = await sky(page, "submarine-shallow-later");
		expect(later.picture.equals(shallow.picture)).toBe(false);

		const scene = (next: Parameters<Window["ribbonScene"]>[0]) =>
			page.evaluate((value) => window.ribbonScene(value), next);
		const dives = await page.evaluate(() => window.submarineDives(12));
		/** The voyage, chosen again at a moment of it and given time to draw. */
		const at = async (time: number, hour = 12, wait = 2000) => {
			await page.evaluate(
				([start, clock]) =>
					history.replaceState(
						null,
						"",
						`?hour=${clock}&seed=7&start=${start}`,
					),
				[time, hour],
			);
			await scene({ theme: "none" });
			await expect(page.locator(submarine)).toHaveCount(0);
			await scene({ theme: "submarine" });
			await page.waitForTimeout(wait);
			return page.evaluate(() => window.submarinePlace());
		};
		const first = dives[0]!;
		// Far down the light is gone: only what the lamps reach.
		const deepAt = first.legs.deep![0] + 12;
		expect((await at(deepAt))?.stage).toBe("deep");
		const deep = await sky(page, "submarine-deep");
		expect(deep.red + deep.green + deep.blue).toBeLessThan(
			(shallow.red + shallow.green + shallow.blue) * 0.5,
		);
		expect(deep.white).toBeLessThan(0.002);

		// With reduced motion one picture stays.
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.waitForTimeout(800);
		const still = await sky(page, "submarine-reduced");
		await page.waitForTimeout(1200);
		expect(
			(await sky(page, "submarine-reduced-later")).picture.equals(
				still.picture,
			),
		).toBe(true);
		await page.emulateMedia({ reducedMotion: "no-preference" });

		// Afloat the sea and sky show, by the local time; every sight is seen as the boat goes past it.
		const surface = first.legs.surface!;
		const evidence = async (name: string, time: number, hour = 12) => {
			const place = await at(time, hour);
			const picture = await sky(page, `submarine-${name}`);
			expect(picture.white, name).toBeLessThan(0.002);
			await page.locator(host).screenshot({
				path: evidencePath(`avatar-undersea-2026-12-22/scenes/${name}.png`),
			});
			return { place, picture };
		};
		const noon = await evidence("afloat-noon", surface[0] + 20);
		expect(noon.place?.stage).toBe("surface");
		const night = await evidence("afloat-night", surface[0] + 20, 22);
		expect(
			night.picture.red + night.picture.green + night.picture.blue,
		).toBeLessThan(
			(noon.picture.red + noon.picture.green + noon.picture.blue) * 0.5,
		);
		await evidence("afloat-dusk", surface[0] + 20, 18.6);
		await evidence("breaching", first.legs.breach![0] + 3.5);
		await evidence("middle", first.legs.middle![0] + 10);
		const seen = new Set<string>();
		for (const dive of dives) {
			if (seen.has(dive.kind)) continue;
			seen.add(dive.kind);
			const [from, to] = dive.round;
			const far = await evidence(`${dive.kind}-coming`, from + 4);
			expect(far.place?.sight).toBe(dive.kind);
			const passing = await evidence(`${dive.kind}-passing`, (from + to) / 2);
			// Ensure split spot-shadow passes never clip the main canvas to the bottom-left corner.
			const upperRight = await sharp(passing.picture.picture)
				.extract({ left: 800, top: 80, width: 100, height: 100 })
				.removeAlpha()
				.raw()
				.toBuffer();
			let urSum = 0;
			for (let i = 0; i < upperRight.length; i++) urSum += upperRight[i]!;
			expect(
				urSum / upperRight.length,
				`${dive.kind}-passing upper-right`,
			).toBeGreaterThan(2);
		}
		expect(seen.size).toBe(8);
		// Each kind of animal met on the way, as the boat comes up to it.
		const met = new Map<string, { start: number; end: number }>();
		for (const e of dives.flatMap((dive) => dive.encounters))
			if (!met.has(e.kind)) met.set(e.kind, e);
		expect(met.size).toBe(13);
		// The boat overtakes them at ten knots: start two seconds early, as `at` waits that long
		// to draw, so that the picture is taken in the middle.
		for (const [kind, meeting] of met)
			await evidence(
				`meet-${kind}`,
				meeting.start + (meeting.end - meeting.start) * 0.55 - 2,
			);

		// Its options in the theme menu: a held time of day, murky water, and a sight every dive goes to.
		const middle = first.legs.middle![0] + 10;
		const before = await evidence("menu-auto", middle);
		const menu = page.getByText("背景テーマ");
		await menu.click();
		await page.getByRole("radio", { name: "夜", exact: true }).check();
		await page.waitForTimeout(5000);
		await page.locator(host).screenshot({
			path: evidencePath("avatar-undersea-2026-12-22/scenes/menu-open.png"),
		});
		// The water is measured without the menu over it.
		await page.keyboard.press("Escape");
		const dark = await sky(page, "submarine-menu-night");
		expect(dark.red + dark.green + dark.blue).toBeLessThan(
			(before.picture.red + before.picture.green + before.picture.blue) * 0.7,
		);
		await menu.click();
		await page.getByRole("radio", { name: "にごり" }).check();
		await page.getByRole("radio", { name: "軍艦" }).check();
		await page.keyboard.press("Escape");
		const warship = await evidence("menu-night-murky-warship", middle);
		expect(warship.place?.sight).toBe("warship");
		// A later dive goes there too.
		expect((await at(dives[4]!.round[0]))?.sight).toBe("warship");
		await menu.click();
		await page.getByRole("button", { name: "自動に戻す" }).click();
		await page.keyboard.press("Escape");
		expect((await at(middle))?.sight).toBe(first.kind);

		// The ribbons take the sea away.
		await page.getByText("背景テーマ").click();
		await choice("光のリボン").click();
		await expect(page.locator(submarine)).toHaveCount(0);
		await expect(page.locator(ribbons)).toHaveCount(1);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
