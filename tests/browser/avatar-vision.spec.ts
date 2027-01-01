import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
import { host, useAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();

const pixels = (picture: Buffer) =>
	sharp(picture).removeAlpha().raw().toBuffer();
/** The mean difference of two pictures, 0 to 255. */
async function difference(a: Buffer, b: Buffer) {
	const [x, y] = await Promise.all([pixels(a), pixels(b)]);
	let sum = 0;
	for (let i = 0; i < x.length; i++) sum += Math.abs(x[i]! - y[i]!);
	return sum / x.length;
}
/** The mean of each channel where the figure stands, or beside it: without a theme that keeps its colour. */
async function colours(picture: Buffer, beside = false) {
	const part = await sharp(picture)
		.removeAlpha()
		.extract({ left: beside ? 60 : 430, top: 60, width: 100, height: 290 })
		.toBuffer();
	return (await sharp(part).stats()).channels.map(({ mean }) => mean);
}

/** The share of squares of two by two pixels, where the figure stands, that are not of one colour. */
async function uneven(picture: Buffer) {
	const [width, height] = [100, 290];
	const all = await sharp(picture)
		.removeAlpha()
		.extract({ left: 430, top: 60, width, height })
		.raw()
		.toBuffer();
	let count = 0;
	for (let y = 0; y < height; y += 2)
		for (let x = 0; x < width; x += 2) {
			const at = (dx: number, dy: number) =>
				all.readUIntBE(((y + dy) * width + x + dx) * 3, 3);
			if ([at(1, 0), at(0, 1), at(1, 1)].some((one) => one !== at(0, 0)))
				count++;
		}
	return count / ((width * height) / 4);
}

async function serve(page: Page) {
	await page.route("http://127.0.0.1/**", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/fixture.js" || path === "/fixture.css")
			return route.fulfill({
				path: join(fixture.directory, "avatar-ribbons." + path.slice(1)),
			});
		const file = fixture.fileAt(path);
		if (file) return route.fulfill(file);
		if (path === "/avatars/maid.glb")
			return route.fulfill({ path: join("web/public", path) });
		return route.fulfill({
			contentType: "text/html; charset=utf-8",
			body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
		});
	});
}

test("the figure and the theme are drawn each in the shader chosen for it, stand still with reduced motion, and keep no trace", async ({
	playwright,
}) => {
	test.setTimeout(300_000);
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
		const page = await browser.newPage({
			viewport: { width: 960, height: 540 },
			reducedMotion: "reduce",
		});
		const errors: string[] = [];
		page.on("pageerror", (e) => errors.push(e.message));
		page.on("console", (e) => {
			if (e.type() === "error") errors.push(e.text());
		});
		await serve(page);
		await page.goto("http://127.0.0.1/?glb&fixed&seed=7&start=790&hour=12");
		const stage = page.locator(host);
		await expect(stage).toHaveAttribute("data-avatar-state", "ready");

		// The theme's section stands right after the themes; the figure's is in the other menu.
		await page.getByText("背景テーマ").click();
		const section = page.getByRole("group", {
			name: "シェーダー",
			exact: true,
		});
		await expect(section).toBeVisible();
		expect(
			await section.evaluate((node) =>
				node.previousElementSibling?.getAttribute("aria-label"),
			),
		).toBe("背景テーマ");
		const choice = (name: string) =>
			section.getByRole("button", { name, exact: true });
		await expect(choice("標準")).toHaveAttribute("aria-pressed", "true");
		await choice("メタル").click();
		await expect(choice("メタル")).toHaveAttribute("aria-pressed", "true");
		await choice("Code").click();
		await expect(choice("Code")).toHaveAttribute("aria-pressed", "true");
		await page.getByText("モデルの表示調整").click();
		await expect(choice("標準")).toHaveAttribute("aria-pressed", "true");
		await choice("メタル").click();
		await expect(choice("メタル")).toHaveAttribute("aria-pressed", "true");
		await choice("ドット絵").click();
		await expect(choice("ドット絵")).toHaveAttribute("aria-pressed", "true");
		await choice("標準").click();
		await page.getByText("背景テーマ").click();
		await expect(choice("Code")).toHaveAttribute("aria-pressed", "true");
		await choice("標準").click();
		await page.getByText("背景テーマ").click();

		const show = async (
			next: Parameters<typeof window.ribbonScene>[0],
			name: string,
			/** Another picture has to come of it: until what it needs is made, the one before it stays. */
			other = false,
		) => {
			const old = await stage.screenshot();
			await page.evaluate((next) => window.ribbonScene(next), {
				interactive: false,
				...next,
			});
			if (other)
				await expect
					.poll(async () => difference(old, await stage.screenshot()), {
						timeout: 20_000,
					})
					.toBeGreaterThan(0.5);
			/** Once two pictures in a row are the same: a still scene has settled. */
			let last = await stage.screenshot();
			await expect
				.poll(
					async () => {
						const before = last;
						await page.waitForTimeout(700);
						last = await stage.screenshot();
						return difference(before, last);
					},
					{ timeout: 20_000 },
				)
				.toBe(0);
			return stage.screenshot({
				path: evidencePath(`avatar-vision/${name}.png`),
			});
		};
		for (const theme of ["none", "ribbons", "submarine"] as const) {
			if (theme === "submarine") {
				await page.evaluate(() =>
					window.ribbonScene({ theme: "submarine", interactive: false }),
				);
				await page.waitForFunction(
					() => window.submarinePlace?.()?.stage === "floor",
				);
				// On a busy machine the sea's first picture takes its time: it is far lighter than the dark before it.
				await expect
					.poll(
						async () => (await colours(await stage.screenshot(), true))[1],
						{
							timeout: 30_000,
						},
					)
					.toBeGreaterThan(50);
				await page.waitForTimeout(4000);
			}
			const usual = { theme, vision: "none", shader: "standard" } as const;
			const plain = await show(usual, `${theme}-none`);
			const seen: Partial<Record<string, Buffer>> = {};
			for (const vision of [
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
			] as const) {
				const picture = await show(
					{ theme, vision, shader: vision },
					`${theme}-${vision}`,
					true,
				);
				// Cels, dots and cubes keep the colours, rust what is left of the paint, and an element what it was made of.
				const keeps = [
					"anime",
					"pixel",
					"voxel",
					"rust",
					"water",
					"earth",
					"wind",
					"thunder",
					"dark",
					"light",
				];
				expect(await difference(plain, picture), vision).toBeGreaterThan(
					keeps.includes(vision) ? 1 : 5,
				);
				for (const other of Object.values(seen))
					expect(await difference(other!, picture), vision).toBeGreaterThan(1);
				seen[vision] = picture;
			}
			const code = await colours(seen.code!);
			expect(code[1]!).toBeGreaterThan(code[0]! * 1.5);
			expect(code[1]!).toBeGreaterThan(code[2]! * 1.5);
			// Ink and paper have no colour, on the figure and what it stands on as behind it; without a theme there is no page.
			if (theme !== "none") {
				const page = await colours(seen.manga!, true);
				expect(Math.max(...page) - Math.min(...page)).toBeLessThan(9);
			}
			// A dot is of one colour, two pixels each way at this size; what shows round the figure is not in dots.
			expect(await uneven(seen.pixel!)).toBeLessThan(0.1);
			expect(await uneven(plain)).toBeGreaterThan(0.2);
			// Dots and cubes keep the figure's colours; in the sea it is usually made of light.
			if (theme === "none") {
				const usual = await colours(plain);
				for (const vision of ["pixel", "voxel"])
					for (const [i, mean] of (await colours(seen[vision]!)).entries())
						// Seen a little from above, more of the cubes' light apron lies there.
						expect(Math.abs(mean - usual[i]!), vision).toBeLessThan(
							vision === "voxel" ? 20 : 12,
						);
			}
			// Embers and fire are red, on the figure and, where there is something to burn, behind it.
			for (const beside of theme === "none" ? [false] : [false, true]) {
				const flame = await colours(seen.flame!, beside);
				expect(flame[0]!).toBeGreaterThan(flame[2]! * 2);
			}
			// Water takes the red out of what is in it, darkness its light, and light is lighter than all of them.
			const light = async (vision: string) =>
				(await colours(seen[vision]!)).reduce((sum, one) => sum + one);
			const water = await colours(seen.water!);
			expect(water[1]!).toBeGreaterThan(water[0]! * 1.1);
			for (const vision of ["water", "earth", "wind", "light"])
				expect(await light(vision), vision).toBeGreaterThan(
					(await light("dark")) * 1.2,
				);
			for (const vision of ["water", "earth", "wind"])
				expect(await light("light"), vision).toBeGreaterThan(
					await light(vision),
				);
			// Rust is brown, on the figure and on what stands behind it.
			for (const beside of theme === "submarine" ? [false, true] : [false]) {
				const [red, , blue] = await colours(seen.rust!, beside);
				expect(red! / blue!).toBeGreaterThan(1.3);
			}
			// Projected light is blue.
			if (theme === "submarine") {
				const beam = await colours(seen.hologram!, true);
				expect(beam[2]!).toBeGreaterThan(beam[0]! * 2);
			}
			if (theme === "ribbons") {
				// One without the other: what is beside the figure, and the figure, change alone.
				const figure = await show(
					{ ...usual, shader: "code" },
					"figure-alone",
					true,
				);
				const [r, g, b] = await colours(figure);
				expect(g!).toBeGreaterThan(Math.max(r!, b!) * 1.3);
				const [before, beside] = await Promise.all([
					colours(plain, true),
					colours(figure, true),
				]);
				for (const [i, mean] of beside.entries())
					expect(Math.abs(mean - before[i]!)).toBeLessThan(2);
				const behind = await show(
					{ ...usual, vision: "code" },
					"theme-alone",
					true,
				);
				expect(await uneven(behind)).toBeGreaterThan(0.2);
				const own = await colours(behind);
				expect(own[1]!).toBeLessThan(Math.max(own[0]!, own[2]!) * 1.3);
			}
			const again = await show(usual, `${theme}-again`);
			// (The ribbons' colours still come in by a hair with every picture; tests/browser/avatar-ribbons-vision.spec.ts compares one moment.)
			expect(await difference(plain, again)).toBeLessThan(
				theme === "ribbons" ? 0.05 : 0.001,
			);
		}
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});

/**
 * The cubes are kept in pictures of whole numbers. Left bound, they fail whatever the flight draws
 * next and asks for another kind of picture there: of the desert only the sky was left.
 */
test("flying on, dots and cubes keep the desert's ground", async ({
	playwright,
}) => {
	test.setTimeout(100_000);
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
		const page = await browser.newPage({
			viewport: { width: 640, height: 360 },
		});
		const errors: string[] = [];
		page.on("pageerror", (e) => errors.push(e.message));
		page.on("console", (e) => {
			if (e.type() === "error" || e.text().includes("GL_INVALID"))
				errors.push(e.text());
		});
		await serve(page);
		await page.goto("http://127.0.0.1/?fixed&seed=7&start=60&hour=12");
		/** How much redder than blue the ground is: the sand's own colour. */
		const sand = async () => {
			const ground = await sharp(await page.locator(host).screenshot())
				.removeAlpha()
				.extract({ left: 20, top: 260, width: 200, height: 90 })
				.toBuffer();
			const [red, , blue] = (await sharp(ground).stats()).channels;
			return red!.mean / blue!.mean;
		};
		for (const vision of ["none", "voxel", "pixel"] as const) {
			await page.evaluate(
				(vision) =>
					window.ribbonScene({
						theme: "flight",
						vision,
						interactive: false,
						flight: { time: "day", land: "desert" },
					}),
				vision,
			);
			await expect.poll(sand, { timeout: 40_000 }).toBeGreaterThan(1.5);
			// Not only in the picture shown before the vision is ready.
			await page.waitForTimeout(4000);
			expect(await sand(), vision).toBeGreaterThan(1.5);
		}
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
