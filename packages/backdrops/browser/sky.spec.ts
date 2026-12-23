import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Compared = {
	found: { sun: number; closed: number; mean: number; worst: number }[];
	error: number;
};

/**
 * The land takes its light from the processor's sum of the sky, the picture from the graphics
 * card's: the same formulas written twice (sky/lamps.ts and model.ts, sky/dome.ts).
 */
test("the graphics card and the processor work out the same sky", async ({
	page,
}) => {
	const directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-sky-"));
	try {
		execFileSync(
			"bun",
			[
				"build",
				join(import.meta.dirname, "sky.fixture.ts"),
				"--target=browser",
				"--format=iife",
				`--outfile=${join(directory, "sky.js")}`,
			],
			{ stdio: "pipe" },
		);
		await page.setContent("<body></body>");
		await page.addScriptTag({ path: join(directory, "sky.js") });
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
	const { found, error } = await page.evaluate(() =>
		(window as unknown as { compareSkies(): Compared }).compareSkies(),
	);
	expect(error).toBe(0);
	expect(found).toHaveLength(7);
	for (const { sun, closed, mean, worst } of found) {
		const where = `the sun at ${sun} degrees, closed ${closed}`;
		expect(mean, where).toBeLessThan(0.001);
		expect(worst, where).toBeLessThan(0.008);
	}
});
