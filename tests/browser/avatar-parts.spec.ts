import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { craftKinds } from "../../web/src/domains/avatar/craft/kinds";
import { pavings, type Paving } from "../../web/src/domains/avatar/paths/kinds";
import type { ShoalPlan } from "../../web/src/domains/avatar/shoal/flock";
import { shoalFish } from "../../web/src/domains/avatar/shoal/kinds";
import { workerAt } from "./avatar-fixture";
import type {
	CraftAsked,
	DunesAsked,
	MeadowAsked,
	RocksAsked,
	ShoalsAsked,
	TownAsked,
} from "./avatar-parts.fixture";
import { evidencePath } from "./evidence";

let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-parts-"));
	const build = (...args: string[]) =>
		execFileSync("bun", ["build", ...args, "--target=browser"], {
			stdio: "pipe",
		});
	build(
		"tests/browser/avatar-parts.fixture.ts",
		`--outfile=${join(directory, "parts.js")}`,
	);
	build(
		"web/src/domains/avatar/dunes/dune-worker.ts",
		"web/src/domains/avatar/shoal/shoal-worker.ts",
		"--entry-naming=[name].[ext]",
		`--outdir=${directory}`,
	);
});
test.afterAll(() => rmSync(directory, { recursive: true, force: true }));

type Shown = { url: string; error: number };
/** Draws what is asked for (./avatar-parts.fixture.ts), with no complaint from the graphics card, and keeps the picture. */
async function keep<T extends Shown = Shown>(
	page: Page,
	name: string,
	show: string,
	asked: object,
): Promise<T> {
	const complaints: string[] = [];
	page.on("console", (message) => {
		if (message.type() === "error") complaints.push(message.text());
	});
	const shown = await page.evaluate(
		([show, asked]) =>
			(window as unknown as Record<string, (asked: object) => unknown>)[show]!(
				asked,
			) as T | Promise<T>,
		[show, asked] as const,
	);
	expect(complaints).toEqual([]);
	expect(shown.error).toBe(0);
	const file = evidencePath(`avatar-parts/${name}.png`);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, Buffer.from(shown.url.split(",")[1]!, "base64"));
	return shown;
}
/** The share of two pictures' pixels that are plainly not alike. */
const unlike = (page: Page, pair: [string, string]) =>
	page.evaluate(async (pair) => {
		const [a, b] = await Promise.all(
			pair.map(async (url) => {
				const image = new Image();
				image.src = url;
				await image.decode();
				const { width, height } = image;
				const canvas = Object.assign(document.createElement("canvas"), {
					width,
					height,
				});
				const context = canvas.getContext("2d")!;
				context.drawImage(image, 0, 0);
				return context.getImageData(0, 0, width, height).data;
			}),
		);
		let many = 0;
		for (let i = 0; i < a!.length; i += 4)
			if ([0, 1, 2].some((k) => Math.abs(a![i + k]! - b![i + k]!) > 24)) many++;
		return (many * 4) / a!.length;
	}, pair);
test.beforeEach(async ({ page }) => {
	// (From an address of its own, for the threads some parts work on.)
	await page.route("http://parts.test/**", (route) => {
		const { pathname } = new URL(route.request().url());
		if (pathname === "/")
			return route.fulfill({
				contentType: "text/html",
				body: '<body><script type="module" src="/parts.js"></script></body>',
			});
		if (pathname === "/parts.js")
			return route.fulfill({
				contentType: "text/javascript",
				path: join(directory, "parts.js"),
			});
		const worker = workerAt(directory, pathname);
		return worker ? route.fulfill(worker) : route.fulfill({ status: 204 });
	});
	await page.goto("http://parts.test/");
});

const kinds = ["granite", "basalt", "sandstone", "limestone"] as const;

test("the four kinds of rock, four shapes of each", async ({ page }) => {
	await keep(page, "rocks-kinds", "showRocks", {
		rocks: kinds.flatMap((kind, row) =>
			[0, 1, 2, 3].map((shape) => ({
				kind,
				pattern: "single" as const,
				at: [(shape - 1.5) * 3.2, 3 - row * 4.2] as [number, number],
				across: 2,
				seed: row * 4 + shape + 1,
				shape,
			})),
		),
		choice: { time: "day" },
		eye: [0, 8.5, 14],
		to: [0, 0, -3],
		fov: 40,
	} satisfies RocksAsked);
});

for (const kind of kinds)
	test(`${kind} close to, fallen together, grown out of the ground and strewn small`, async ({
		page,
	}) => {
		await keep(page, `rocks-${kind}`, "showRocks", {
			rocks: [
				{ kind, pattern: "single", at: [-1.7, 3.2], across: 1.4, seed: 5 },
				{ kind, pattern: "heap", at: [3.4, -1], across: 5, seed: 6 },
				{ kind, pattern: "outcrop", at: [-4, -4.5], across: 7, seed: 7 },
				{ kind, pattern: "pebbles", at: [1, 3.6], across: 3, seed: 8 },
			],
			choice: { time: "day" },
			eye: [0, 1.7, 8],
			to: [0, 0.4, 0],
			fov: 50,
		} satisfies RocksAsked);
	});

/** The same stretch of town and the same eye before it, all turned together. */
function townTurned(degrees: number, asked: Partial<TownAsked>): TownAsked {
	const yaw = (degrees * Math.PI) / 180;
	const turned = ([x, y, z]: [number, number, number]) =>
		[
			x * Math.cos(yaw) + z * Math.sin(yaw),
			y,
			z * Math.cos(yaw) - x * Math.sin(yaw),
		] as [number, number, number];
	return {
		district: "shopping",
		long: 90,
		deep: 40,
		seed: 3,
		choice: { time: "morning" },
		yaw,
		fov: 50,
		...asked,
		eye: turned([-34, 12, 38]),
		to: turned([0, 7, -14]),
	};
}
for (const degrees of [0, 30, 90])
	test(`a block of shops with no line before it, turned ${degrees} degrees`, async ({
		page,
	}) => {
		await keep(
			page,
			`town-shopping-${degrees}`,
			"showTown",
			townTurned(degrees, {}),
		);
	});
for (const district of ["shopping", "suburb", "office"] as const)
	test(`a stretch of ${district} at night is the same picture, turned with the eye before it`, async ({
		page,
	}) => {
		const at = (degrees: number) =>
			keep(
				page,
				`town-${district}-night-${degrees}`,
				"showTown",
				townTurned(degrees, { district, choice: { time: "night" } }),
			);
		const straight = await at(0);
		// No sun tells the ways apart. A face taken for another would have other windows: that is
		// 0.8% of the picture and more.
		for (const degrees of [30, 90])
			expect(
				await unlike(page, [straight.url, (await at(degrees)).url]),
			).toBeLessThan(0.0005);
	});

/** Standing in a meadow, looking along the path through it. */
const along: Pick<MeadowAsked, "eye" | "to" | "fov"> = {
	eye: [0, 1.6, 0],
	to: [8, 0.2, -1.9],
	fov: 55,
};
for (const [season, flowers] of [
	["spring", "rape and nemophila"],
	["autumn", "cosmos and silver grass"],
] as const)
	test(`a meadow in ${season}, ${flowers} beside a path`, async ({ page }) => {
		const asked: MeadowAsked = {
			...along,
			choice: { time: "day", season },
			path: "earth",
		};
		await keep(page, `meadow-${season}`, "showMeadow", asked);
	});

const pavingNames = Object.keys(pavings) as Paving[];
test("a path of each paving, dry", async ({ page }) => {
	test.setTimeout(60_000);
	const urls: string[] = [];
	for (const path of pavingNames) {
		const asked: MeadowAsked = {
			...along,
			choice: { time: "day", season: "summer" },
			path,
		};
		urls.push((await keep(page, `path-${path}`, "showMeadow", asked)).url);
	}
	for (const [i, url] of urls.entries())
		for (const other of urls.slice(i + 1))
			expect(await unlike(page, [url, other])).toBeGreaterThan(0.03);
});
test("paths in rain and in snow", async ({ page }) => {
	test.setTimeout(60_000);
	for (const [path, season, weather] of [
		["earth", "autumn", "rain"],
		["tiles", "spring", "rain"],
		["stones", "winter", "snow"],
	] as const) {
		const asked: MeadowAsked = {
			...along,
			choice: { time: "day", season, weather },
			path,
		};
		await keep(page, `path-${path}-${weather}`, "showMeadow", asked);
	}
});
for (const road of pavingNames)
	test(`a road between pavements of ${road}`, async ({ page }) => {
		const asked: MeadowAsked = {
			eye: [2, 1.75, 1.7],
			to: [12, 0.4, -0.6],
			fov: 60,
			choice: { time: "day", season: "spring" },
			path: { road },
		};
		await keep(page, `road-${road}`, "showMeadow", asked);
	});

test("two of each kind of craft", async ({ page }) => {
	const asked: CraftAsked = {
		craft: craftKinds.flatMap((kind, k) =>
			[0, 1].map((row) => ({
				kind,
				design: k * 7 + row + 1,
				at: [
					((k % 5) - 2) * 2.5,
					(k < 5 ? 1 : -1) * 2.6 + (row ? -1.25 : 1.25),
					0,
				] as [number, number, number],
			})),
		),
		eye: [0, 0, 20],
		to: [0, 0, 0],
		fov: 31,
	};
	const { styles } = await keep<Shown & { styles: string[] }>(
		page,
		"craft",
		"showCraft",
		asked,
	);
	expect(styles).toHaveLength(craftKinds.length * 2);
});

/** A shoal in the middle of the picture, going to the right. */
const shoal = (over: Partial<ShoalPlan>): ShoalPlan => ({
	key: "one",
	fish: "sardine",
	mood: "travel",
	count: 1,
	seed: 5,
	at: [0, 0, 0],
	when: 0,
	course: [1, 0],
	half: [0.01, 0.01, 0.01],
	axis: [1, 0],
	size: 0.2,
	apart: 1,
	...over,
});
test("the kinds of fish, each close to, the three of a reef and a tuna", async ({
	page,
}) => {
	const place = (k: number): [number, number, number] => [
		((k % 4) - 1.5) * 0.65,
		-20 + (k < 4 ? 0.18 : -0.18),
		0,
	];
	// (The seeds give each of the reef's three.)
	const reef = [1, 3, 2].map((seed) => ({ fish: "reef" as const, seed }));
	const others = shoalFish
		.filter((fish) => fish !== "reef")
		.map((fish) => ({ fish, seed: 5 }));
	const { fish } = await keep<Shown & { fish: number }>(
		page,
		"shoal-kinds",
		"showShoals",
		{
			shoals: [...others, ...reef].map((one, k) =>
				shoal({ key: `${k}`, ...one, size: 0.5, at: place(k) }),
			),
			tuna: { at: place(7), size: 0.55 },
			seconds: 0,
			eye: [0, -20, 2.3],
			to: [0, -20, 0],
			fov: 35,
		} satisfies ShoalsAsked,
	);
	expect(fish).toBe(8);
});
test("a ball of sardines and fish of a reef swim on their own thread", async ({
	page,
}) => {
	const at = (seconds: number) =>
		keep<Shown & { fish: number }>(
			page,
			`shoal-ball-${seconds}s`,
			"showShoals",
			{
				shoals: [
					shoal({
						mood: "ball",
						count: 1100,
						half: [2.8, 2.8, 2.8],
						at: [-3, -19.6, 0],
					}),
					shoal({
						key: "two",
						fish: "reef",
						mood: "reef",
						count: 160,
						seed: 9,
						size: 0.17,
						half: [3, 1.6, 2.4],
						at: [4, -21, 2],
					}),
				],
				seconds,
				eye: [0, -20, 12],
				to: [0, -20, 0],
				fov: 45,
			} satisfies ShoalsAsked,
		);
	const [first, later] = [await at(0), await at(3)];
	expect([first.fish, later.fish]).toEqual([1260, 1260]);
	expect(await unlike(page, [first.url, later.url])).toBeGreaterThan(0.01);
});

test("dunes round the eye, as high for the shader as for the page", async ({
	page,
}) => {
	// (The dunes are made for it first, some seconds' work.)
	test.setTimeout(60_000);
	const { near, wrong } = await keep<Shown & { near: number; wrong: number }>(
		page,
		"dunes",
		"showDunes",
		{
			origin: [5_210_300, -1_204_800],
			choice: { time: "morning" },
			eye: [0, 9, 0],
			to: [60, 0, -32],
			fov: 50,
			size: [960, 540],
		} satisfies DunesAsked,
	);
	expect(near).toBeGreaterThan(50_000);
	// (A sharp crest falls between the corners of the page's grid.)
	expect(wrong / near).toBeLessThan(0.02);
});
