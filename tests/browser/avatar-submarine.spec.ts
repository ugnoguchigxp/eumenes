import { expect, test, type PlaywrightWorkerArgs } from "@playwright/test";
import { join } from "node:path";
import type {} from "./avatar-ribbons.fixture";
import { host, ribbons, sky, useAvatarFixture } from "./avatar-fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();
const submarine = `${host} canvas.avatar-submarine`;
const train = `${host} canvas.avatar-train`;

/** A browser of its own, at noon a few seconds into the bright water of the first dive. */
async function openSea(playwright: PlaywrightWorkerArgs["playwright"]) {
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
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/fixture.js" || path === "/fixture.css")
			return route.fulfill({
				path: join(fixture.directory, `avatar-ribbons.${path.slice(1)}`),
			});
		const worker = fixture.fileAt(path);
		if (worker) return route.fulfill(worker);
		return route.fulfill({
			contentType: "text/html; charset=utf-8",
			body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
		});
	});
	await page.goto(
		"http://127.0.0.1/__avatar_submarine__?hour=12&seed=7&start=12",
		{ waitUntil: "domcontentloaded" },
	);
	await expect(page.locator(host)).toHaveAttribute(
		"data-avatar-state",
		"ready",
	);
	/** The theme button of this name; the menu is open. */
	const choice = (name: string) =>
		page
			.getByRole("group", { name: "背景テーマ" })
			.getByRole("button", { name, exact: true });
	/** Until it is drawn and goes on from `start`: first the hills of the floor are made. */
	const underWay = (start: number) =>
		page.waitForFunction(
			(from) => (window.submarinePlace()?.time ?? 0) > from + 0.1,
			start,
			{ timeout: 20_000 },
		);
	const chooseSea = async () => {
		await page.getByText("背景テーマ").click();
		await choice("海中探索").click();
		await expect(choice("海中探索")).toHaveAttribute("aria-pressed", "true");
		await expect(page.locator(submarine)).toHaveCount(1);
		await page.getByText("背景テーマ").click();
		await underWay(12);
	};
	const scene = (next: Parameters<Window["ribbonScene"]>[0]) =>
		page.evaluate((value) => window.ribbonScene(value), next);
	/** The voyage, chosen again at a moment of it and given time to draw. */
	const at = async (time: number, hour = 12, wait = 1500) => {
		await page.evaluate(
			([start, clock]) =>
				history.replaceState(null, "", `?hour=${clock}&seed=7&start=${start}`),
			[time, hour],
		);
		await scene({ theme: "none" });
		await expect(page.locator(submarine)).toHaveCount(0);
		// (Not the one before, which was further on.)
		await page.evaluate(() => {
			window.submarinePlace = () => undefined;
		});
		await scene({ theme: "submarine" });
		await underWay(time);
		await page.waitForTimeout(wait);
		return page.evaluate(() => window.submarinePlace());
	};
	const evidence = async (name: string, time: number, hour = 12) => {
		const place = await at(time, hour);
		const picture = await sky(page, `submarine-${name}`);
		expect(picture.white, name).toBeLessThan(0.002);
		await page.locator(host).screenshot({
			path: evidencePath(`avatar-undersea-2026-12-22/scenes/${name}.png`),
		});
		return { place, picture };
	};
	const dives = (count: number) =>
		page.evaluate((many) => window.submarineDives(many), count);
	return {
		browser,
		page,
		errors,
		choice,
		chooseSea,
		at,
		evidence,
		dives,
	};
}
const sum = ({
	red,
	green,
	blue,
}: {
	red: number;
	green: number;
	blue: number;
}) => red + green + blue;

test("the sea is a theme of its own: it moves, darkens with depth, rests under reduced motion and follows its menu", async ({
	playwright,
}) => {
	test.setTimeout(150_000);
	const sea = await openSea(playwright);
	const { page, choice, at, evidence } = sea;
	try {
		await sea.chooseSea();
		await expect(page.locator(ribbons)).toHaveCount(0);
		await expect(page.locator(train)).toHaveCount(0);
		await page.waitForTimeout(1500);
		const shallow = await sky(page, "submarine-shallow");
		// Blue-green water in muted colours, nothing glaring.
		expect(shallow.blue).toBeGreaterThan(shallow.red * 1.3);
		expect(sum(shallow) / 3).toBeGreaterThan(40);
		expect(shallow.white).toBeLessThan(0.002);
		expect(Math.max(shallow.red, shallow.green, shallow.blue)).toBeLessThan(
			200,
		);
		// The water goes by.
		await page.waitForTimeout(600);
		const later = await sky(page, "submarine-shallow-later");
		expect(later.picture.equals(shallow.picture)).toBe(false);

		const dives = await sea.dives(6);
		const first = dives[0]!;
		// Far down the light is gone: only what the lamps reach.
		expect((await at(first.legs.deep![0] + 12))?.stage).toBe("deep");
		const deep = await sky(page, "submarine-deep");
		expect(sum(deep)).toBeLessThan(sum(shallow) * 0.5);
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
		expect(sum(dark)).toBeLessThan(sum(before.picture) * 0.7);
		await menu.click();
		await page.getByRole("radio", { name: "にごり" }).check();
		await page.getByRole("radio", { name: "深海の崖" }).check();
		await page.keyboard.press("Escape");
		const held = await evidence("menu-night-murky-abyss", middle);
		expect(held.place?.sight).toBe("abyss");
		// A later dive goes there too.
		expect((await at(dives[4]!.round[0]))?.sight).toBe("abyss");
		await menu.click();
		await page.getByRole("button", { name: "自動に戻す" }).click();
		await page.keyboard.press("Escape");
		expect((await at(middle))?.sight).toBe(first.kind);

		// The ribbons take the sea away.
		await page.getByText("背景テーマ").click();
		await choice("光のリボン").click();
		await expect(page.locator(submarine)).toHaveCount(0);
		await expect(page.locator(ribbons)).toHaveCount(1);
		expect(sea.errors).toEqual([]);
	} finally {
		await sea.browser.close();
	}
});
