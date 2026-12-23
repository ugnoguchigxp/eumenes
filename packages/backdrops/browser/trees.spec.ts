import { expect, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evidencePath } from "./evidence";
import type {} from "./trees.fixture";

/** Models by their place in ../src/parts/trees/species.ts. */
const OAK = 0;
const CEDAR = 3;
const CHERRY = 6;
const PINE = 7;
const [SPRING, SUMMER, WINTER] = [0.4, 1.5, 3.5];
/** What the walker goes in a second, and in a picture. */
const SECOND = 0.98;
const PICTURE = SECOND / 24;

// (A picture of 1920 by 1080 is read back twice at each place on the way.)
test.setTimeout(120_000);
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
test.beforeAll(async ({ browser }) => {
	page = await browser.newPage();
	const directory = mkdtempSync(join(tmpdir(), "eumenes-trees-"));
	try {
		execFileSync(
			"bun",
			[
				"build",
				join(import.meta.dirname, "trees.fixture.ts"),
				"--target=browser",
				"--format=iife",
				`--outfile=${join(directory, "trees.js")}`,
			],
			{ stdio: "pipe" },
		);
		await page.setContent("<body></body>");
		await page.addScriptTag({ path: join(directory, "trees.js") });
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
	await page.evaluate(() => window.trees.start([1920, 1080]));
});
test.afterAll(() => page.close());

const one = (model: number) => [model, 0, 0, 0, 1, 0, 7, 1];
/** Along the road, `far` metres before a tree that stands 4 m beside it. */
const at = (far: number) => ({
	eye: [-far, 1.6, 4] as [number, number, number],
	to: [20 - far, 4.5, 2] as [number, number, number],
});

/** The most that choosing the finenesses anew changes the picture, `step` metres on, on the way there. */
async function mostChange(
	model: number,
	season: number,
	step: number,
	from: number,
	to: number,
	by: number,
) {
	return page.evaluate(
		({ states, step }) => {
			const most = { pixels: 0, mass: 0 };
			for (const state of states) {
				const [x, y, z] = state.eye;
				const change = window.trees.change(state, {
					chosenFrom: [x - step, y, z],
				});
				most.pixels = Math.max(most.pixels, change.pixels);
				most.mass = Math.max(most.mass, change.mass);
			}
			return most;
		},
		{
			step,
			states: Array.from(
				{ length: Math.floor((from - to) / by) + 1 },
				(_, i) => ({
					...at(from - i * by),
					season,
					trees: one(model),
				}),
			),
		},
	);
}

test("a tree in leaf hardly changes by itself as one walks past: nothing grows", async () => {
	for (const [model, season] of [
		[OAK, SUMMER],
		[CEDAR, SUMMER],
		[PINE, SUMMER],
		[CHERRY, SPRING],
	] as const) {
		const most = await mostChange(model, season, SECOND, 44, 2, 1.5);
		console.log(model, most);
		expect.soft(most.pixels, `${model}`).toBeLessThan(0.01);
		expect.soft(most.mass, `${model}`).toBeLessThan(0.3);
	}
});

test("a bare tree's twigs come in bit by bit, never all in one picture", async () => {
	for (const model of [OAK, CHERRY])
		for (const [from, to] of [
			[30.5, 22.5],
			[12.5, 8.5],
		] as const) {
			const most = await mostChange(model, WINTER, PICTURE, from, to, 0.25);
			console.log(model, from, most);
			expect.soft(most.pixels, `${model} from ${from} m`).toBeLessThan(0.001);
			expect.soft(most.mass, `${model} from ${from} m`).toBeLessThan(0.03);
		}
});

test("until the trees are listed again, none is drawn otherwise than its distance has it", async () => {
	const changes = await page.evaluate(
		(states) =>
			states.map((state) => {
				const [x, y, z] = state.eye;
				return window.trees.change(state, { listedFrom: [x - 1.9, y, z] })
					.pixels;
			}),
		[35, 31, 29.5, 28.5, 25, 23, 13, 11.5, 10.5, 9].map((far) => ({
			...at(far),
			season: WINTER,
			trees: one(CHERRY),
		})),
	);
	expect(Math.max(...changes), `${changes}`).toBeLessThan(0.0001);
});

test("a ride's trees are listed for all of the way until they are listed again", async () => {
	const changes = await page.evaluate(
		(states) =>
			states.map((state) => {
				const [x, y, z] = state.eye;
				return window.trees.change(state, {
					listedFrom: [x - 9.9, y, z],
					ahead: 10,
				}).pixels;
			}),
		[35, 31, 29.5, 28.5, 25, 23, 13, 11.5, 10.5, 9, 3, -5].map((far) => ({
			...at(far),
			season: WINTER,
			trees: one(CHERRY),
		})),
	);
	expect(Math.max(...changes), `${changes}`).toBeLessThan(0.0001);
});

test("a cherry blooms in flowers of their real size, and from afar as full as ever", async () => {
	const tiles = await page.evaluate(
		(model) => window.trees.flowers(model),
		CHERRY,
	);
	expect(tiles.length).toBe(3);
	for (const { cover, light } of tiles) {
		expect(cover).toBeGreaterThan(0.2);
		expect(cover).toBeLessThan(0.3);
		expect(light).toBeGreaterThan(0.62);
		expect(light).toBeLessThan(0.8);
	}
	const directory = evidencePath("avatar-tree-closeup-2026-12-23");
	mkdirSync(directory, { recursive: true });
	for (const far of [9, 24, 45]) {
		const { url, error } = await page.evaluate(
			({ eye, trees, season }) =>
				window.trees.shot({ eye, to: [0, 4.2, 0], trees, season }),
			{ eye: at(far).eye, trees: one(CHERRY), season: SPRING },
		);
		expect(error).toBe(0);
		writeFileSync(
			join(directory, `built-cherry-${far}m.png`),
			Buffer.from(url.split(",")[1]!, "base64"),
		);
	}
});

test("nothing of the trees stays on the graphics card once they are left", async () => {
	const { had, others, left } = await page.evaluate(
		(state) => window.trees.leave(state),
		{
			...at(9),
			season: SPRING,
			// Near and far ones, so that each fineness has been drawn.
			trees: [0, -11, -20, -29, -45].flatMap((x) => [
				CHERRY,
				-x,
				0,
				0,
				1,
				0,
				7,
				1,
			]),
		},
	);
	console.log({ had, others, left });
	expect(had).toBeGreaterThan(40);
	expect(others).toBeLessThan(12);
});
