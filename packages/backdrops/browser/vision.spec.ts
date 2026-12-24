import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {} from "./vision.fixture";

// Without the graphics card the rust alone takes minutes to be made.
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

test.beforeEach(async ({ page }) => {
	const directory = mkdtempSync(join(tmpdir(), "eumenes-vision-"));
	try {
		execFileSync(
			"bun",
			[
				"build",
				join(import.meta.dirname, "vision.fixture.ts"),
				"--target=browser",
				"--format=iife",
				`--outfile=${join(directory, "vision.js")}`,
			],
			{ stdio: "pipe" },
		);
		await page.setContent("<body></body>");
		await page.addScriptTag({ path: join(directory, "vision.js") });
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

/**
 * The eye's place comes to the graphics card in two parts, the smaller below 512 m. Squares wider
 * than that lie over the seam between them: far off, a whole net would jump as one flies across it.
 */
test("the patterns far off go on without a jump where the eye's place starts over", async ({
	page,
}) => {
	for (const vision of [
		"hologram",
		"wireframe",
		"code",
		"voxel",
		"rust",
	] as const) {
		const { differences, light, error } = await page.evaluate(
			(vision) => window.crossings(vision, [100, 512, 1024, 1536, 98_304]),
			vision,
		);
		expect(error).toBe(0);
		expect(light, vision).toBeGreaterThan(25);
		for (const difference of differences)
			expect(difference, `${vision}: ${differences}`).toBeLessThan(0.001);
	}
});

test("the stars of a night sky stay white on a manga's ink", async ({
	page,
}) => {
	const { before, after } = await page.evaluate(() => window.starsInInk());
	expect(before).toBeGreaterThan(200);
	expect(after).toBeGreaterThan(before * 0.5);
	// Only they: the sky round them is all ink.
	expect(after).toBeLessThan(before * 1.5);
});
