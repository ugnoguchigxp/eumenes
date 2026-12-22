import { expect, test, type PlaywrightWorkerArgs } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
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
	const workers = new Set<string>();
	page.on("worker", (worker) => workers.add(new URL(worker.url()).pathname));
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/fixture.js" || path === "/fixture.css")
			return route.fulfill({
				path: join(fixture.directory, `avatar-ribbons.${path.slice(1)}`),
			});
		const worker = fixture.workerAt(path);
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
		workers,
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

test("every sight is passed on the way along the floor, and once in a round the craft comes up into the air", async ({
	playwright,
}) => {
	test.setTimeout(180_000);
	const sea = await openSea(playwright);
	try {
		await sea.chooseSea();
		const dives = await sea.dives(12);
		const up = dives.find((dive) => dive.legs.surface)!;
		const { surface, breach, ascent } = up.legs;
		const noon = await sea.evidence("afloat-noon", surface![0] + 20);
		expect(noon.place?.stage).toBe("surface");
		const night = await sea.evidence("afloat-night", surface![0] + 20, 22);
		expect(sum(night.picture)).toBeLessThan(sum(noon.picture) * 0.5);
		await sea.evidence("afloat-dusk", surface![0] + 20, 18.6);
		await sea.evidence("breaching", breach![0] + 1.5);
		await sea.evidence("coming-up", ascent![1] - 12);
		const seen = new Set<string>();
		for (const dive of dives) {
			if (seen.has(dive.kind)) continue;
			seen.add(dive.kind);
			const [from, to] = dive.round;
			const far = await sea.evidence(`${dive.kind}-coming`, from + 4);
			expect(far.place?.sight).toBe(dive.kind);
			const passing = await sea.evidence(
				`${dive.kind}-passing`,
				(from + to) / 2,
			);
			// Ensure split spot-shadow passes never clip the main canvas to the bottom-left corner.
			const upperRight = await sharp(passing.picture.picture)
				.extract({ left: 800, top: 80, width: 100, height: 100 })
				.removeAlpha()
				.raw()
				.toBuffer();
			let bright = 0;
			for (let i = 0; i < upperRight.length; i++) bright += upperRight[i]!;
			expect(
				bright / upperRight.length,
				`${dive.kind}-passing upper-right`,
			).toBeGreaterThan(2);
		}
		expect(seen.size).toBe(8);
		expect(sea.errors).toEqual([]);
	} finally {
		await sea.browser.close();
	}
});

test("on the way it goes right through shoals of fish and past hills", async ({
	playwright,
}) => {
	test.setTimeout(180_000);
	const sea = await openSea(playwright);
	try {
		await sea.chooseSea();
		const dives = await sea.dives(12);
		// Right through: before, in the middle and after, of the light's fish and the deep's.
		const bright = dives.find((dive) => dive.legs.shallow && dive.index > 0)!;
		const dark = dives.find((dive) => dive.legs.cruise && dive.depth > 600)!;
		for (const [name, dive] of [
			["shoal", bright],
			["shoal-deep", dark],
		] as const) {
			const { level } = dive.shoals.find((shoal) => shoal.through)!;
			for (const [when, off] of [
				["before", -4],
				["in", -1.2],
				["after", 1],
			] as const)
				await sea.evidence(`${name}-${when}`, level + off - 1.5);
		}
		// They move on a thread of their own.
		expect([...sea.workers].some((path) => path.includes("shoal"))).toBe(true);
		const [from, to] = dark.legs.cruise!;
		for (const share of [0.3, 0.6])
			await sea.evidence(`hills-${share * 10}`, from + (to - from) * share);
		expect(sea.errors).toEqual([]);
	} finally {
		await sea.browser.close();
	}
});

/** The share of the picture's lower part where it turns lighter or darker at once: next to none on bare sand. */
async function edges(picture: Buffer) {
	const { width = 0, height = 0 } = await sharp(picture).metadata();
	const top = Math.round(height * 0.6);
	const grey = await sharp(picture)
		.extract({ left: 0, top, width, height: height - top })
		.greyscale()
		.raw()
		.toBuffer();
	let sharpest = 0;
	for (let i = 2; i < grey.length; i++)
		if (i % width >= 2 && Math.abs(grey[i]! - grey[i - 2]!) > 12) sharpest++;
	return sharpest / grey.length;
}

test("the floor on the way between the sights is lived on, in the dusk and in the deep", async ({
	playwright,
}) => {
	test.setTimeout(120_000);
	const sea = await openSea(playwright);
	try {
		await sea.chooseSea();
		const dives = await sea.dives(12);
		for (const [name, within, share] of [
			["floor-dusk", (depth: number) => depth < 200, 0.76],
			["floor-deep", (depth: number) => depth > 600, 0.5],
		] as const) {
			const dive = dives.find(
				({ index, legs, depth }) => index > 3 && legs.cruise && within(depth),
			)!;
			const [from, to] = dive.legs.cruise!;
			const { place, picture } = await sea.evidence(
				name,
				from + (to - from) * share,
			);
			expect(place?.stage, name).toBe("cruise");
			// (Bare sand and a few stones: 0.011 to 0.013.)
			expect(await edges(picture.picture), name).toBeGreaterThan(0.04);
		}
		expect(sea.errors).toEqual([]);
	} finally {
		await sea.browser.close();
	}
});

test("animals of a dozen kinds are met on the way, one after another", async ({
	playwright,
}) => {
	test.setTimeout(180_000);
	const sea = await openSea(playwright);
	try {
		await sea.chooseSea();
		const dives = await sea.dives(40);
		// Each kind, as the craft comes up to it.
		const met = new Map<string, { start: number; end: number }>();
		for (const e of dives.flatMap((dive) => dive.encounters))
			if (!met.has(e.kind)) met.set(e.kind, e);
		expect(met.size).toBeGreaterThan(10);
		// The craft overtakes them: a second and a half early, as `at` waits that long to draw.
		for (const [kind, meeting] of met)
			await sea.evidence(
				`meet-${kind}`,
				meeting.start + (meeting.end - meeting.start) * 0.55 - 1.5,
			);
		expect(sea.errors).toEqual([]);
	} finally {
		await sea.browser.close();
	}
});
