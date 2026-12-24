import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import type { Sight } from "./space.fixture";
import { showpieceKinds } from "../src/themes/space/systems";
import { evidencePath } from "./evidence";
import { fileAt } from "./files";

const folder = evidencePath("avatar-space-richness-2026-12-24");
const middle = (list: number[]) =>
	[...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

for (const [name, width, height, columns] of [
	["wide", 1440, 900, 5],
	["tall", 420, 820, 10],
] as const)
	test(`forty systems of the voyage through space in numbers and on one sheet: ${name}`, async ({
		playwright,
	}) => {
		test.setTimeout(120_000);
		const directory = mkdtempSync(join(tmpdir(), "eumenes-avatar-space-"));
		execFileSync(
			"bun",
			[
				"build",
				join(import.meta.dirname, "space.fixture.ts"),
				"--target=browser",
				"--outdir",
				directory,
			],
			{ stdio: "pipe" },
		);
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
		try {
			const page = await browser.newPage();
			const errors: string[] = [];
			page.on("pageerror", (error) => errors.push(error.message));
			page.on("console", (message) => {
				if (message.type() === "error") errors.push(message.text());
			});
			await page.route("http://127.0.0.1/**", (route) => {
				const path = new URL(route.request().url()).pathname;
				if (path === "/fixture.js")
					return route.fulfill({ path: join(directory, "space.fixture.js") });
				return route.fulfill(
					fileAt(directory, path) ?? {
						contentType: "text/html; charset=utf-8",
						body: '<body><script type="module" src="/fixture.js"></script></body>',
					},
				);
			});
			await page.goto("http://127.0.0.1/");
			await page.waitForFunction(() => window.spaceReady);
			await page.evaluate(() => window.spaceReady());
			const look = (seed: number, index: number) =>
				page.evaluate(
					([seed, index, width, height]) =>
						window.spaceSight(seed, index, width, height),
					[seed, index, width, height] as const,
				);
			const sights: Sight[] = [];
			for (let seed = 1; seed <= 8; seed++)
				for (let index = 0; index < 5; index++)
					sights.push(await look(seed, index));
			// One of each showpiece; and what comes seldom: large worlds of cloud, worlds under haze,
			// a star at the edge of its world, belts, broken moons and
			// stars that look over the edge of their world.
			const rare: Sight[] = [];
			for (const [seed, index] of [
				[1, 21],
				[3, 13],
				[1, 20],
				[3, 5],
				[1, 41],
				[1, 30],
				[1, 16],
				[3, 20],
				[1, 39],
				[3, 38],
				[3, 19],
				[6, 37],
				[2, 7],
				[1, 24],
				[1, 31],
				[2, 26],
				[5, 10],
			] as const)
				rare.push(await look(seed, index));
			// While the viewer coasts, dust shows it: before open space, a crescent and a world lit from the side.
			for (const [seed, index] of name === "wide"
				? ([
						[2, 1],
						[3, 6],
						[2, 0],
					] as const)
				: ([
						[1, 5],
						[4, 5],
						[2, 0],
					] as const)) {
				const [across, down] = name === "wide" ? [1920, 1080] : [width, height];
				const { count, astray, speeds } = await page.evaluate(
					([seed, index, width, height]) =>
						window.spaceDust(seed, index, width, height),
					[seed, index, across, down] as const,
				);
				const at = `dust ${seed},${index}`;
				expect(count, at).toBeGreaterThan(name === "wide" ? 60 : 25);
				// On the narrow area everything is smaller, and so slower in pixels.
				expect(middle(speeds), at).toBeGreaterThan(name === "wide" ? 40 : 15);
				expect(middle(speeds), at).toBeLessThan(140);
				// All of it comes out of the point ahead.
				expect(astray.length, at).toBeGreaterThan(count / 3);
				const sorted = [...astray].sort((a, b) => a - b);
				expect(sorted[Math.floor(sorted.length * 0.9)]!, at).toBeLessThan(10);
			}
			expect(errors).toEqual([]);

			mkdirSync(folder, { recursive: true });
			const all = [...sights, ...rare];
			const cell = Math.round(3200 / columns);
			const row = Math.round((cell * height) / width);
			await sharp({
				create: {
					width: cell * columns,
					height: row * Math.ceil(all.length / columns),
					channels: 3,
					background: "#222",
				},
			})
				.composite(
					await Promise.all(
						all.map(async ({ picture }, i) => ({
							input: await sharp(Buffer.from(picture.split(",")[1]!, "base64"))
								.resize(cell, row)
								.toBuffer(),
							left: (i % columns) * cell,
							top: Math.floor(i / columns) * row,
						})),
					),
				)
				.jpeg({ quality: 88 })
				.toFile(join(folder, `systems-${name}.jpg`));
			writeFileSync(
				join(folder, `systems-${name}.json`),
				JSON.stringify(
					all.map((sight) => ({ ...sight, picture: undefined })),
					null,
					"\t",
				),
			);

			const showpiece = ({ kind }: Sight) =>
				(showpieceKinds as readonly string[]).includes(kind);
			expect(new Set(rare.filter(showpiece).map(({ kind }) => kind)).size).toBe(
				showpieceKinds.length,
			);
			const usual = sights.filter((sight) => !showpiece(sight));
			// Space is dark, but neither empty nor grey.
			const dark = middle(usual.map((sight) => sight.dark));
			expect(dark).toBeGreaterThan(0.25);
			expect(dark).toBeLessThan(0.6);
			for (const sight of all) {
				const at = `${sight.seed},${sight.index} ${sight.kind}`;
				expect(sight.white, at).toBeLessThan(0.0005);
				expect(sight.discWhite, at).toBeLessThan(1.3);
				expect(sight.top, at).toBeLessThanOrEqual(242);
				// The star in the picture is what lights its worlds.
				expect(sight.agrees, at).not.toBe(false);
				if (sight.limb !== null) expect(sight.limb, at).toBeLessThan(12.5);
				if (sight.cloud !== null) expect(sight.cloud, at).toBeGreaterThan(6);
			}
			expect(
				all.filter((sight) => sight.agrees !== null).length,
			).toBeGreaterThan(15);
			expect(rare.some((sight) => sight.limb !== null)).toBe(true);
			if (name === "wide")
				expect(rare.some((sight) => sight.cloud !== null)).toBe(true);
		} finally {
			await browser.close();
			rmSync(directory, { recursive: true, force: true });
		}
	});
