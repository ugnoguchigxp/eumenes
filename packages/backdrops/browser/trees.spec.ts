import { expect, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evidencePath } from "./evidence";
import { fileAt, workers } from "./files";
import type {} from "./trees.fixture";

/** Models by their place in ../src/parts/trees/species.ts. */
const OAK = 0;
const CEDAR = 3;
const CHERRY = 6;
const PINE = 7;
const ROADSIDE_CHERRY = 15;
/** One of each kind of leaf. */
const EACH = {
	oak: OAK,
	keyaki: 1,
	cedar: CEDAR,
	hinoki: 4,
	cherry: CHERRY,
	pine: PINE,
	maple: 9,
	birch: 11,
	ginkgo: 13,
	larch: 14,
};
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
let directory: string;
test.beforeAll(async ({ browser }) => {
	page = await browser.newPage();
	directory = mkdtempSync(join(tmpdir(), "eumenes-trees-"));
	execFileSync(
		"bun",
		[
			"build",
			join(import.meta.dirname, "trees.fixture.ts"),
			...workers,
			"--target=browser",
			"--entry-naming=[name].[ext]",
			`--outdir=${directory}`,
		],
		{ stdio: "pipe" },
	);
	await page.route("http://127.0.0.1/**", (route) => {
		const { pathname } = new URL(route.request().url());
		if (pathname === "/trees.fixture.js")
			return route.fulfill({ path: join(directory, pathname) });
		return route.fulfill(
			fileAt(directory, pathname) ?? {
				contentType: "text/html",
				body: '<body></body><script type="module" src="/trees.fixture.js"></script>',
			},
		);
	});
	await page.goto("http://127.0.0.1/");
	await page.waitForFunction(() => "trees" in window);
	await page.evaluate(() => window.trees.start([1920, 1080]));
});
test.afterAll(async () => {
	await page.close();
	rmSync(directory, { recursive: true, force: true });
});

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
		// (Nearer, its sprigs become solid: see below.)
		const most = await mostChange(model, season, SECOND, 44, 18, 1.5);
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

/** A row of cherries on either side of a road along x, 8 m from one to the next. */
const avenue = Array.from({ length: 12 }, (_, n) => [
	ROADSIDE_CHERRY,
	n * 4 - 20,
	0,
	n % 2 ? -5.5 : 6.7,
	1,
	n * 1.7,
	n * 13,
	1,
]).flat();
/** On the pavement under them, looking ahead and a little up. */
const under = (x: number, season: number) => ({
	eye: [x, 1.6, 4.8] as [number, number, number],
	to: [x + 10, 3.4, 3] as [number, number, number],
	trees: avenue,
	season,
});

test("near every kind of tree its sprigs become solid leaf by leaf, and leave no hole", async () => {
	const directory = evidencePath("avatar-tree-leaves-2026-12-23");
	mkdirSync(directory, { recursive: true });
	for (const [name, model] of Object.entries(EACH)) {
		const states = [11, 7, 4].map((far) => ({
			eye: at(far).eye,
			to: [0, 5, 0] as [number, number, number],
			trees: one(model),
			season: SUMMER,
		}));
		const seen = await page.evaluate(
			({ states, step }) =>
				states.map((state) => {
					const [x, y, z] = state.eye;
					// (Seen from so high no branch is near, while all else is as it is from below.)
					const flat = {
						...state,
						chosenFrom: [x, 1000, z] as [number, number, number],
					};
					return {
						change: window.trees.change(state, {
							chosenFrom: [x - step, y, z],
						}),
						more:
							window.trees.shot(state).triangles -
							window.trees.shot(flat).triangles,
						solid: window.trees.covered(state),
						flat: window.trees.together(flat, state),
					};
				}),
			{ states, step: PICTURE },
		);
		console.log(name, JSON.stringify(seen));
		for (const { change, solid, flat } of seen) {
			expect.soft(change.pixels, name).toBeLessThan(0.02);
			expect.soft(change.mass, name).toBeLessThan(0.2);
			expect.soft(solid, name).toBeGreaterThan(flat.covered - 0.03);
			expect.soft(solid, name).toBeLessThan(flat.covered + 0.05);
			// (Of a pine whose sprigs stand but a third of their height too low it is 0.84.)
			expect.soft(flat.alike, name).toBeGreaterThan(0.87);
		}
		expect(seen.at(-1)!.more, name).toBeGreaterThan(10_000);
		const { url, error } = await page.evaluate(
			(state) => window.trees.shot(state),
			states.at(-1)!,
		);
		expect(error).toBe(0);
		writeFileSync(
			join(directory, `built-${name}.png`),
			Buffer.from(url.split(",")[1]!, "base64"),
		);
	}
});

test("under the cherries sprigs become solid flower by flower, with nothing lost or grown", async () => {
	for (const season of [SPRING, SUMMER])
		for (const [step, pixels, mass] of [
			[SECOND, 0.2, 3],
			[PICTURE, 0.02, 0.2],
		] as const) {
			const changes = await page.evaluate(
				({ states, step }) =>
					states.map((state) => {
						const [x, y, z] = state.eye;
						return window.trees.change(state, {
							chosenFrom: [x - step, y, z],
						});
					}),
				{ step, states: [0, 1.3, 2.9, 5.2].map((x) => under(x, season)) },
			);
			console.log(season, step, changes);
			for (const change of changes) {
				expect.soft(change.pixels).toBeLessThan(pixels);
				expect.soft(change.mass).toBeLessThan(mass);
			}
		}
});

test("under the cherries solid sprigs stand where the cards were, and leave no hole", async () => {
	for (const season of [SPRING, SUMMER])
		for (const x of [0, 4]) {
			const state = under(x, season);
			// (Seen from so high no branch is near, while all else is as it is from below.)
			const above: [number, number, number] = [x, 1000, 4.8];
			const { solid, flat } = await page.evaluate(
				({ state, above }) => {
					const seen = (chosenFrom?: typeof above) => ({
						triangles: window.trees.shot({ ...state, chosenFrom }).triangles,
						covered: window.trees.covered({ ...state, chosenFrom }),
					});
					return { solid: seen(), flat: seen(above) };
				},
				{ state, above },
			);
			console.log(season, x, solid, flat);
			expect(solid.triangles).toBeGreaterThan(flat.triangles + 100_000);
			expect(solid.covered).toBeGreaterThan(flat.covered - 0.02);
			expect(solid.covered).toBeLessThan(flat.covered + 0.05);
		}
});

test("under the cherries no more is drawn than keeps to 24 pictures a second", async () => {
	const directory = evidencePath("avatar-walk-cherry-avenue-2026-12-23");
	mkdirSync(directory, { recursive: true });
	for (const [name, season] of [
		["spring", SPRING],
		["summer", SUMMER],
		["winter", WINTER],
	] as const)
		for (const x of [0, 4]) {
			const { url, error, triangles } = await page.evaluate(
				(state) => window.trees.shot(state),
				under(x, season),
			);
			console.log(name, x, triangles);
			expect(error).toBe(0);
			expect(triangles).toBeLessThan(2_100_000);
			if (!x)
				writeFileSync(
					join(directory, `built-${name}.png`),
					Buffer.from(url.split(",")[1]!, "base64"),
				);
		}
});

test("sprigs that are not seen for a minute leave the graphics card, and come back the same", async () => {
	const { before, near, rested, back, differ } = await page.evaluate(
		(state) => window.trees.rest(state, 24 * 61),
		under(0, SUMMER),
	);
	console.log({ before, near, rested, back, differ });
	expect(near).toBeGreaterThan(before + 20);
	expect(rested).toBe(before);
	expect(back).toBe(near);
	expect(differ).toBe(0);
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
