import { expect, test, type PlaywrightWorkerArgs } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import type { BirdsAsked } from "./avatar-birds.fixture";
import { workerAt } from "./avatar-fixture";
import { evidencePath } from "./evidence";

let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-birds-"));
	const build = (...args: string[]) =>
		execFileSync("bun", ["build", ...args, "--target=browser"], {
			stdio: "pipe",
		});
	build(
		"tests/browser/avatar-birds.fixture.ts",
		`--outfile=${join(directory, "birds.js")}`,
	);
	build(
		...["mountains/mountain", "mountains/skyline", "dunes/dune"].map(
			(path) => `web/src/domains/avatar/${path}-worker.ts`,
		),
		"--entry-naming=[name].[ext]",
		`--outdir=${directory}`,
	);
});
test.afterAll(() => rmSync(directory, { recursive: true, force: true }));

const noon = { hour: 12, month: 1, within: 75, most: 200 };
const asked: Record<string, BirdsAsked> = {
	"walk-coast": {
		...noon,
		theme: "walk",
		seed: 2,
		choice: { land: "coast" },
	},
	"walk-plain": {
		...noon,
		within: 40,
		theme: "walk",
		seed: 2,
		choice: { land: "plain" },
	},
	"walk-hills": {
		...noon,
		within: 140,
		theme: "walk",
		seed: 1,
		choice: { land: "hills" },
	},
	"train-city": {
		...noon,
		theme: "train",
		seed: 2,
		choice: { landscape: "city" },
	},
	"train-fields": {
		...noon,
		theme: "train",
		seed: 2,
		choice: { landscape: "fields" },
	},
	"train-sea": {
		...noon,
		theme: "train",
		seed: 2,
		choice: { landscape: "sea" },
	},
	"flight-ocean": {
		...noon,
		theme: "flight",
		seed: 5,
		choice: { land: "ocean" },
	},
	"flight-glacier": {
		...noon,
		within: 110,
		theme: "flight",
		seed: 5,
		choice: { land: "glacier" },
	},
	"flight-clouds": {
		...noon,
		within: 110,
		theme: "flight",
		seed: 5,
		choice: { land: "clouds" },
	},
	"flight-desert": {
		...noon,
		within: 110,
		theme: "flight",
		seed: 5,
		choice: { land: "desert" },
	},
};

/** How many pixels of two pictures differ clearly. */
async function differing(a: Buffer, b: Buffer) {
	const [one, other] = await Promise.all(
		[a, b].map((picture) =>
			sharp(picture).removeAlpha().greyscale().raw().toBuffer(),
		),
	);
	let count = 0;
	for (let i = 0; i < one!.length; i++)
		if (Math.abs(one![i]! - other![i]!) > 16) count++;
	return count;
}

/** A page with one theme on it, and what went wrong there; `files`: whether the birds' files can be read. */
async function open(
	playwright: PlaywrightWorkerArgs["playwright"],
	files = true,
) {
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
		viewport: { width: 1707, height: 960 },
		deviceScaleFactor: 1.5,
	});
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (e) => {
		if (!files && /Failed to load resource/.test(e.text())) return;
		if (e.type() === "error" || /GL_INVALID|WebGL:/.test(e.text()))
			errors.push(e.text());
	});
	let refused = 0;
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/birds.js")
			return route.fulfill({ path: join(directory, "birds.js") });
		if (!files && path.endsWith(".glb")) {
			refused++;
			return route.abort();
		}
		const own = workerAt(directory, path);
		if (own) return route.fulfill(own);
		return route.fulfill({
			contentType: "text/html; charset=utf-8",
			body: '<body style="margin:0"><style>canvas{position:absolute;inset:0;width:100%;height:100%}</style><div id="root" style="position:relative;width:100vw;height:100vh"></div><script type="module" src="/birds.js"></script></body>',
		});
	});
	await page.goto("http://127.0.0.1/");
	await page.waitForFunction(() => "birdsAbout" in window);
	return { browser, page, errors, refused: () => refused };
}

for (const [name, ask] of Object.entries(asked))
	test(`birds come into the picture: ${name}`, async ({ playwright }) => {
		test.setTimeout(120_000);
		const { browser, page, errors } = await open(playwright);
		try {
			let { near, seconds } = await page.evaluate(
				(ask) => window.birdsAbout(ask),
				ask,
			);
			// The same moment with them, once more with them, and without: they alone are what differs.
			const drawn = async (birds: boolean, path?: string) => {
				await page.evaluate((birds) => window.birdsDrawn(birds), birds);
				return page.screenshot({ path });
			};
			const path = evidencePath(`avatar-birds/${name}.png`);
			let picture = await drawn(true, path);
			// (Clouds that are put together from several pictures never lie quite still.)
			const still = await differing(picture, await drawn(true));
			expect(still).toBeLessThan(40);
			let seen = await differing(picture, await drawn(false));
			// (Behind a tree or a house just then.)
			while (seen < still + 25 && seconds < ask.most) {
				({ near, seconds } = await page.evaluate(() => window.birdsLater()));
				picture = await drawn(true, path);
				seen = await differing(picture, await drawn(false));
			}
			expect(seen).toBeGreaterThanOrEqual(still + 25);
			expect(near).toBeLessThan(ask.within);
			expect(errors).toEqual([]);
		} finally {
			await browser.close();
		}
	});

for (const name of ["walk-plain", "flight-ocean"])
	test(`without the birds' files it goes on all the same: ${name}`, async ({
		playwright,
	}) => {
		test.setTimeout(60_000);
		const { browser, page, errors, refused } = await open(playwright, false);
		try {
			const { near, seconds } = await page.evaluate(
				(ask) => window.birdsAbout(ask),
				{ ...asked[name]!, most: 3 },
			);
			await expect.poll(refused).toBeGreaterThan(0);
			expect(near).toBe(Number.POSITIVE_INFINITY);
			expect(seconds).toBeGreaterThanOrEqual(3);
			expect(errors).toEqual([]);
		} finally {
			await browser.close();
		}
	});
