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
/** How bright a picture is, 0 to 1: on the whole, how far that spreads, and its darkest and brightest twentieth. */
async function lightOf(picture: Buffer) {
	const { data, info } = await sharp(picture)
		.removeAlpha()
		.resize(418)
		.raw()
		.toBuffer({ resolveWithObject: true });
	const seen = Array.from(
		{ length: info.width * info.height },
		(_, i) =>
			(0.2126 * data[i * 3]! +
				0.7152 * data[i * 3 + 1]! +
				0.0722 * data[i * 3 + 2]!) /
			255,
	).sort((a, b) => a - b);
	const mean = seen.reduce((a, b) => a + b) / seen.length;
	const off = seen.reduce((a, b) => a + (b - mean) ** 2, 0) / seen.length;
	const at = (share: number) => seen[Math.floor(share * (seen.length - 1))]!;
	return { mean, spread: Math.sqrt(off), dark: at(0.05), bright: at(0.95) };
}

test("the night market is drawn in every light, and leaves nothing behind", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const complaints = await show(page);
	const light: Record<string, Awaited<ReturnType<typeof lightOf>>> = {};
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
		light[name] = await lightOf(picture);
	}
	// By night the lamps stand out from the dark; by day all of it is lighter, and evener.
	for (const name of ["drizzle", "night"]) {
		expect(light[name]!.dark).toBeLessThan(0.1);
		expect(light[name]!.bright).toBeGreaterThan(0.45);
	}
	expect(light.night!.mean).toBeGreaterThan(0.14);
	expect(light.day!.mean).toBeGreaterThan(light.night!.mean);
	expect(light.day!.dark).toBeGreaterThan(light.night!.dark);
});

test("the other districts are drawn by night and by day, their lamps bright in a dark street", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const complaints = await show(page);
	const grounds: Record<string, number> = {};
	for (const only of [
		"avenue",
		"backstreet",
		"neon",
		"quay",
		"bridge",
		"arcade",
		"station",
	] as const)
		for (const name of ["drizzle", "night", "day", "snow"] as const) {
			const { choice } = asked[name]!;
			const shown = await page.evaluate((ask) => window.city.cityShot(ask), {
				seed: 2,
				at: 60,
				look: 0.08,
				only,
				choice,
				size,
			});
			expect(complaints).toEqual([]);
			expect(shown.error).toBe(0);
			expect(shown.district).toBe(only);
			expect(shown.left).toEqual({ geometries: 0, textures: 0 });
			const picture = pixels(shown.url);
			writeFileSync(evidencePath(`megacity/${only}-${name}.png`), picture);
			const light = await lightOf(picture);
			if (only === "arcade" || only === "station") {
				// The ground before one, on which no snow falls there.
				const ground = await lightOf(
					await sharp(picture)
						.extract({ left: 320, top: 520, width: 640, height: 200 })
						.toBuffer(),
				);
				grounds[`${only} ${name}`] = ground.mean;
				if (name === "snow")
					expect(
						Math.abs(ground.mean - grounds[`${only} drizzle`]!),
					).toBeLessThan(0.04);
			}
			if (name === "day") expect(light.mean).toBeGreaterThan(0.24);
			if (name !== "night") continue;
			if (only === "arcade" || only === "station") {
				// (Within a building the lamps are on at any hour, and no corner is as dark as a street's.)
				expect(light.mean).toBeGreaterThan(0.24);
				expect(light.mean).toBeLessThan(0.5);
				expect(light.dark).toBeGreaterThan(0.1);
				expect(light.bright).toBeGreaterThan(0.6);
				continue;
			}
			// (spec/avatar-walk-cyberpunk-2026-12-23.md: a photograph of such a street has 0.27, 0.05 and 0.94.)
			const neon = only === "neon";
			// (One place alone may have few lamps: seen as a whole, the districts have 0.12 to 0.23.)
			expect(light.spread).toBeGreaterThan(neon ? 0.18 : 0.09);
			expect(light.dark).toBeLessThan(neon ? 0.1 : 0.08);
			expect(light.bright).toBeGreaterThan(neon ? 0.74 : 0.27);
			expect(light.mean).toBeLessThan(neon ? 0.42 : 0.3);
		}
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
