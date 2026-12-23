import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { evidencePath } from "./evidence";
import { fileAt } from "./files";
import type { CityAsked } from "./megacity.fixture";

test.use({
	launchOptions: {
		args: [
			"--mute-audio",
			"--use-gl=angle",
			process.platform === "darwin"
				? "--use-angle=metal"
				: "--use-angle=swiftshader",
			"--enable-unsafe-swiftshader",
		],
	},
});
let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-megacity-"));
	execFileSync(
		"bun",
		[
			"build",
			join(import.meta.dirname, "megacity.fixture.ts"),
			`--outfile=${join(directory, "city.js")}`,
			"--target=browser",
		],
		{ stdio: "pipe" },
	);
});
test.afterAll(() => rmSync(directory, { recursive: true, force: true }));

const market: CityAsked = {
	seed: 1,
	at: 80,
	only: "market",
	choice: { time: "dusk", weather: "drizzle" },
};
const asked: Record<string, CityAsked> = {
	drizzle: market,
	day: { ...market, choice: { time: "day", weather: "fine" } },
	night: { ...market, choice: { time: "night", weather: "fine" } },
	snow: { ...market, choice: { time: "dusk", weather: "snow" } },
};

/** The fixture's page, and what it has complained of. */
async function show(page: Page) {
	const complaints: string[] = [];
	page.on("pageerror", (e) => complaints.push(e.message));
	page.on("console", (e) => {
		if (e.type() === "error" || /GL_INVALID|WebGL:/.test(e.text()))
			complaints.push(e.text());
	});
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/city.js")
			return route.fulfill({ path: join(directory, "city.js") });
		const own = fileAt(directory, path);
		if (own) return route.fulfill(own);
		return route.fulfill({
			contentType: "text/html; charset=utf-8",
			body: '<body></body><script type="module" src="/city.js"></script>',
		});
	});
	await page.goto("http://127.0.0.1/");
	await page.waitForFunction(() => "city" in window);
	return complaints;
}
const pixels = (url: string) => Buffer.from(url.split(",")[1]!, "base64");
const size: [number, number] = [1280, 720];

test("the night market is drawn in every light, and leaves nothing behind", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const complaints = await show(page);
	const brightness: Record<string, number> = {};
	for (const [name, ask] of Object.entries(asked)) {
		const shown = await page.evaluate((ask) => window.city.cityShot(ask), {
			...ask,
			size,
		});
		expect(complaints).toEqual([]);
		expect(shown.error).toBe(0);
		expect(shown.district).toBe("market");
		expect(shown.left).toEqual({ geometries: 0, textures: 0 });
		const picture = pixels(shown.url);
		const file = evidencePath(`megacity/${name}.png`);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, picture);
		const { channels } = await sharp(picture).stats();
		brightness[name] =
			(0.2126 * channels[0]!.mean +
				0.7152 * channels[1]!.mean +
				0.0722 * channels[2]!.mean) /
			255;
	}
	// What the pictures the street is made after have (spec/avatar-walk-cyberpunk-2026-12-23.md).
	expect(brightness.drizzle).toBeGreaterThan(0.25);
	expect(brightness.drizzle).toBeLessThan(0.32);
	expect(brightness.day).toBeGreaterThan(brightness.night!);
});

test("walking on, the card holds no more than at the start", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const complaints = await show(page);
	const walked = await page.evaluate(
		(ask) => window.city.cityWalk(ask, 2, 300),
		{ ...market, size: [640, 360] as [number, number] },
	);
	expect(complaints).toEqual([]);
	const [start, end] = walked.held;
	// (A block has as many as five, and the last ones may not stand yet.)
	expect(Math.abs(end!.geometries - start!.geometries)).toBeLessThan(12);
	expect(end!.textures).toBe(start!.textures);
	expect(walked.left).toEqual({ geometries: 0, textures: 0 });
});

test("the street looks the same from wherever the scene's places are counted", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await show(page);
	const [one, other] = await Promise.all(
		(
			[
				[0, 0],
				[517.3, -204.9],
			] as [number, number][]
		).map(async (base) => {
			const shown = await page.evaluate((ask) => window.city.cityShot(ask), {
				...market,
				choice: { time: "dusk", weather: "drizzle" } as const,
				// (A mark is painted on the ground 6 m on.)
				at: 614,
				size,
				base,
			});
			return sharp(pixels(shown.url)).removeAlpha().raw().toBuffer();
		}),
	);
	let far = 0;
	for (let i = 0; i < one!.length; i++)
		if (Math.abs(one![i]! - other![i]!) > 12) far++;
	expect(far / one!.length).toBeLessThan(0.0004);
});
