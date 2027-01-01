import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {} from "./avatar-ribbons-vision.fixture";

let directory = "";
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-ribbons-vision-"));
	execFileSync(
		"bun",
		[
			"build",
			join(import.meta.dirname, "avatar-ribbons-vision.fixture.ts"),
			"--target=browser",
			"--format=iife",
			`--outfile=${join(directory, "ribbons.js")}`,
		],
		{ stdio: "pipe" },
	);
});
test.afterAll(() => {
	if (directory) rmSync(directory, { recursive: true, force: true });
});

const visions = [
	"anime",
	"manga",
	"hologram",
	"wireframe",
	"code",
	"pixel",
	"voxel",
	"rust",
	"metal",
	"flame",
	"water",
	"earth",
	"wind",
	"thunder",
	"dark",
	"light",
] as const;
/** Those that leave the colour and the image behind the ribbons to be seen. */
const clear = [
	"anime",
	"hologram",
	"pixel",
	"voxel",
	"rust",
	"metal",
	"water",
	"earth",
	"wind",
	"thunder",
	"dark",
	"light",
];

async function open(page: Page, search = "") {
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (e) => {
		if (e.type() === "error" || e.text().includes("GL_INVALID"))
			errors.push(e.text());
	});
	await page.setViewportSize({ width: 960, height: 540 });
	await page.route("http://127.0.0.1/**", (route) =>
		route.request().url().endsWith("/ribbons.js")
			? route.fulfill({ path: join(directory, "ribbons.js") })
			: route.fulfill({
					contentType: "text/html",
					body: '<body><script src="/ribbons.js"></script></body>',
				}),
	);
	await page.goto(`http://127.0.0.1/${search}`);
	return errors;
}

test("every vision draws the ribbons anew, cels, light, dots, cubes, rust, metal and all elements but fire leave the rest clear, and the usual picture comes back to the last pixel", async ({
	page,
}) => {
	const errors = await open(page, "?still");
	const seen = await page.evaluate((visions) => {
		const { draw, compare, clear, error } = window.ribbonPictures;
		draw("usual", "none", 1);
		return {
			usual: clear("usual"),
			visions: visions.map((vision) => {
				draw(vision, vision, 1);
				// Nothing moves: the same picture again.
				draw("twice", vision, 1);
				draw("back", "none", 1);
				return {
					vision,
					clear: clear(vision),
					anew: compare("usual", vision).changed,
					again: compare(vision, "twice").changed,
					back: compare("usual", "back").changed,
				};
			}),
			error: error(),
		};
	}, visions);
	expect(seen.usual).toBeGreaterThan(0.3);
	for (const { vision, ...one } of seen.visions) {
		expect(one.anew, vision).toBeGreaterThan(50_000);
		expect(one.again, vision).toBe(0);
		expect(one.back, vision).toBe(0);
		if (clear.includes(vision)) {
			expect(one.clear, vision).toBeGreaterThan(0.5);
			expect(one.clear, vision).toBeLessThan(0.99);
		} else expect(one.clear, vision).toBe(0);
	}
	expect(seen.error).toBe(0);
	expect(errors).toEqual([]);
});

test("until a chosen vision is ready the picture before it goes on, and nothing goes dark", async ({
	page,
}) => {
	const errors = await open(page);
	for (const [i, vision] of visions.entries()) {
		const first = await page.evaluate(
			([vision, seconds]) => {
				const { draw, compare } = window.ribbonPictures;
				draw("usual", "none", seconds);
				draw("chosen", vision, seconds);
				return compare("usual", "chosen").changed;
			},
			[vision, i * 100] as const,
		);
		expect(first, vision).toBe(0);
		// Another picture of the same moment: the vision is there.
		const now = () =>
			page.evaluate(
				([vision, seconds]) => {
					const { draw, compare, clear } = window.ribbonPictures;
					draw("now", vision, seconds);
					return {
						changed: compare("usual", "now").changed,
						clear: clear("now"),
					};
				},
				[vision, i * 100] as const,
			);
		await expect
			.poll(async () => (await now()).changed, {
				timeout: 20_000,
				intervals: [40],
			})
			.toBeGreaterThan(50_000);
		const ready = await now();
		if (clear.includes(vision))
			expect(ready.clear, vision).toBeGreaterThan(0.5);
		else expect(ready.clear, vision).toBe(0);
	}
	expect(await page.evaluate(() => window.ribbonPictures.error())).toBe(0);
	expect(errors).toEqual([]);
});

test("from dots to cubes and back, prepared while the other is drawn, the card has nothing to object to", async ({
	page,
}) => {
	const errors = await open(page);
	const drawn = await page.evaluate(async () => {
		const { draw, compare, error } = window.ribbonPictures;
		draw("before", "none", 0);
		const seen: boolean[] = [];
		for (const vision of ["pixel", "voxel", "pixel", "voxel"] as const) {
			let there = false;
			const end = performance.now() + 15_000;
			while (!there && performance.now() < end) {
				draw("now", vision, 0);
				there = compare("before", "now").changed > 50_000;
				await new Promise(requestAnimationFrame);
			}
			seen.push(there);
			draw("before", vision, 0);
		}
		return { seen, error: error() };
	});
	expect(drawn).toEqual({ seen: [true, true, true, true], error: 0 });
	expect(errors).toEqual([]);
});

test("the patterns stay on the ribbons however the flight turns, and a vision looks the same whichever was before it", async ({
	page,
}) => {
	const errors = await open(page, "?still");
	const seen = await page.evaluate((visions) => {
		const { draw, compare, turned } = window.ribbonPictures;
		return visions.map((vision) => {
			draw("usual", "none", 1);
			draw("after the usual", vision, 1);
			const changed = visions
				.filter((before) => before !== vision)
				.map((before) => {
					draw("before", before, 1);
					draw("after another", vision, 1);
					return compare("after the usual", "after another").changed;
				});
			return { vision, changed: Math.max(...changed), ...turned(vision) };
		});
	}, visions);
	for (const { vision, changed, inPlace, moved } of seen) {
		expect(changed, vision).toBe(0);
		// Dots keep to the screen and flames rise on it; the lines of a net are too thin to be the same twice.
		if (vision !== "code" && vision !== "voxel") continue;
		expect(inPlace, vision).toBeGreaterThan(0.96);
		expect(moved, vision).toBeLessThan(inPlace - 0.03);
	}
	expect(errors).toEqual([]);
});
