import { expect, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileAt, workers } from "./files";
import type {} from "./trees-shed.fixture";

/** Models by their place in ../src/parts/trees/species.ts. */
const [CEDAR, CHERRY, MAPLE, GINKGO] = [3, 6, 9, 13];
const [SPRING, SUMMER, AUTUMN, WINTER] = [0.5, 1.5, 2.5, 3.5];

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

let page: Page;
let directory: string;
const complaints: string[] = [];
test.beforeAll(async ({ browser }) => {
	page = await browser.newPage();
	page.on("pageerror", (e) => complaints.push(e.message));
	page.on("console", (e) => {
		if (e.type() === "error" || /GL_INVALID|WebGL:/.test(e.text()))
			complaints.push(e.text());
	});
	directory = mkdtempSync(join(tmpdir(), "eumenes-trees-shed-"));
	execFileSync(
		"bun",
		[
			"build",
			join(import.meta.dirname, "trees-shed.fixture.ts"),
			...workers,
			"--target=browser",
			"--entry-naming=[name].[ext]",
			`--outdir=${directory}`,
		],
		{ stdio: "pipe" },
	);
	await page.route("http://127.0.0.1/**", (route) => {
		const { pathname } = new URL(route.request().url());
		if (pathname === "/trees-shed.fixture.js")
			return route.fulfill({ path: join(directory, pathname) });
		return route.fulfill(
			fileAt(directory, pathname) ?? {
				contentType: "text/html",
				body: '<body></body><script type="module" src="/trees-shed.fixture.js"></script>',
			},
		);
	});
	await page.goto("http://127.0.0.1/");
	await page.waitForFunction(() => "shed" in window);
	await page.evaluate(() => window.shed.start());
});
test.afterAll(async () => {
	await page.close();
	rmSync(directory, { recursive: true, force: true });
});

/** Four of a kind round a clearing, `x` metres along the land, seen from beside them. */
const grove = (model: number, x = 0) => ({
	trees: [
		[8, -5],
		[9, 5],
		[16, -6],
		[17, 4],
	].flatMap(([dx, z], i) => [model, x + dx!, 0, z!, 1, i * 1.7, 11 + i * 7, 1]),
	eye: [x, 1.6, 0] as [number, number, number],
	to: [x + 12, 3, 0] as [number, number, number],
	clock: 500,
});

test("petals and leaves are in the air in their season, in one draw", async () => {
	for (const [model, season] of [
		[CHERRY, SPRING],
		[MAPLE, AUTUMN],
		[GINKGO, AUTUMN],
	] as const) {
		const seen = await page.evaluate((state) => window.shed.air(state), {
			...grove(model),
			season,
		});
		expect(seen, `${model}`).toMatchObject({ trees: 4, more: 1, error: 0 });
		expect(seen.covered, `${model}`).toBeGreaterThan(150);
		// Leaves that have turned are red or gold.
		if (season === AUTUMN) expect(seen.warmer, `${model}`).toBeGreaterThan(15);
	}
	expect(complaints).toEqual([]);
});

test("nothing is drawn out of season, from an evergreen, or far from any tree", async () => {
	const far = grove(CHERRY);
	for (const state of [
		{ ...grove(CHERRY), season: SUMMER },
		{ ...grove(CHERRY), season: WINTER },
		{ ...grove(MAPLE), season: SPRING },
		{ ...grove(CEDAR), season: AUTUMN },
		{ ...far, eye: [-60, 1.6, 0] as [number, number, number], season: SPRING },
		{ ...far, trees: [], season: SPRING },
	])
		expect(
			await page.evaluate((state) => window.shed.air(state), state),
		).toMatchObject({ trees: 0, more: 0, covered: 0, error: 0 });
});

test("a harder wind brings down more", async () => {
	const covered = (wind: number) =>
		page.evaluate(
			async (states) =>
				states.reduce((sum, state) => sum + window.shed.air(state).covered, 0),
			[500, 530, 560].map((clock) => ({
				...grove(CHERRY),
				season: SPRING,
				wind,
				clock,
			})),
		);
	expect(await covered(3)).toBeGreaterThan(2 * (await covered(0.3)));
});

test("each stays where it is when the origin moves and the trees are listed in another order", async () => {
	const state = { ...grove(CHERRY, 3000), season: SPRING };
	const between = (other: object) =>
		page.evaluate(
			([one, other]) => window.shed.between(one!, other!),
			[state, { ...state, ...other }],
		);
	expect(await between({})).toBe(0);
	expect(await between({ base: [1500, 0] })).toBeLessThan(0.1);
	// (Listed the other way round: eight numbers a tree.)
	const turned = [3, 2, 1, 0].flatMap((t) =>
		state.trees.slice(t * 8, t * 8 + 8),
	);
	expect(await between({ trees: turned })).toBeLessThan(0.1);
	expect(await between({ clock: 501 })).toBeGreaterThan(0.5);
});

test("when the wind drops, what is in the air goes on as it was", async () => {
	const turned = (after: number) =>
		page.evaluate(({ state, after }) => window.shed.turned(state, 3, after), {
			state: { ...grove(CHERRY), season: SPRING, wind: 0.3 },
			after,
		});
	const soon = await turned(0.75);
	expect(soon.old).toBeLessThan(0.1);
	expect(soon.anew).toBeGreaterThan(0.3);
	// All that is in the air then was let go in the new wind.
	expect((await turned(13)).anew).toBe(0);
});

test("the walk has them along its avenue in spring, but in no other season or vision", async () => {
	test.setTimeout(120_000);
	const [spring, wired, again, summer] = await page.evaluate(() =>
		window.shed.walk([
			{ season: "spring", vision: "none", some: true },
			{ season: "spring", vision: "wireframe", some: false },
			{ season: "spring", vision: "none", some: true },
			{ season: "summer", vision: "none", some: false },
		]),
	);
	expect(spring).toBeGreaterThan(5);
	expect(again).toBeGreaterThan(5);
	expect([wired, summer]).toEqual([0, 0]);
	expect(complaints).toEqual([]);
});

test("nothing of it stays on the card", async () => {
	expect(await page.evaluate(() => window.shed.end())).toEqual({
		geometries: 0,
		textures: 0,
		children: 0,
	});
});
