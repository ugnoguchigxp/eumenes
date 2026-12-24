import { expect, test, type PlaywrightWorkerArgs } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { evidencePath } from "./evidence";
import { fileAt, workers } from "./files";
import type {} from "./submarine.fixture";

let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-submarine-"));
	const build = (...args: string[]) =>
		execFileSync("bun", ["build", ...args, "--target=browser"], {
			stdio: "pipe",
		});
	build(
		join(import.meta.dirname, "submarine.fixture.ts"),
		`--outfile=${join(directory, "submarine.js")}`,
	);
	build(...workers, "--entry-naming=[name].[ext]", `--outdir=${directory}`);
});
test.afterAll(() => rmSync(directory, { recursive: true, force: true }));

/** The mean of each colour in a picture, and the share of it that is all but white. */
async function tones(picture: Buffer) {
	const pixels = await sharp(picture).removeAlpha().raw().toBuffer();
	const sum = [0, 0, 0];
	let white = 0;
	for (let i = 0; i < pixels.length; i += 3) {
		for (let c = 0; c < 3; c++) sum[c]! += pixels[i + c]!;
		if (Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) >= 245) white++;
	}
	const count = pixels.length / 3;
	return {
		picture,
		white: white / count,
		red: sum[0]! / count,
		green: sum[1]! / count,
		blue: sum[2]! / count,
	};
}

/** A browser of its own, with nothing in it but the sea, at noon a few seconds into the first dive. */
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
	const started = new Set<string>();
	page.on("worker", (worker) => started.add(new URL(worker.url()).pathname));
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/submarine.js")
			return route.fulfill({ path: join(directory, "submarine.js") });
		return route.fulfill(
			fileAt(directory, path) ?? {
				contentType: "text/html; charset=utf-8",
				body: '<body><script type="module" src="/submarine.js"></script></body>',
			},
		);
	});
	await page.goto("http://127.0.0.1/");
	await page.waitForFunction(() => window.sea);
	/** The voyage from a moment of it, given time to draw. */
	const at = async (time: number, hour = 12, wait = 1500) => {
		await page.evaluate(([start, clock]) => window.sea.open(start, clock), [
			time,
			hour,
		] as const);
		// Until it is drawn and goes on: first the hills of the floor are made.
		await page.waitForFunction(
			(from) => (window.sea.place?.time ?? 0) > from + 0.1,
			time,
			{ timeout: 20_000 },
		);
		await page.waitForTimeout(wait);
		return page.evaluate(() => window.sea.place);
	};
	const evidence = async (name: string, time: number, hour = 12) => {
		const place = await at(time, hour);
		const picture = await tones(
			await page.screenshot({
				path: evidencePath(`avatar-undersea-2026-12-22/scenes/${name}.png`),
			}),
		);
		expect(picture.white, name).toBeLessThan(0.002);
		return { place, picture };
	};
	const dives = (count: number) =>
		page.evaluate((many) => window.sea.dives(many), count);
	// Its way follows the valleys, so `dives` is right only once the hills are made.
	await at(12);
	return { browser, errors, workers: started, evidence, dives };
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

test("every sight is passed on the way along the floor, and once in a round the craft comes up into the air", async ({
	playwright,
}) => {
	test.setTimeout(180_000);
	const sea = await openSea(playwright);
	try {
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
