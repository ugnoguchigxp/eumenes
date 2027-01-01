import { expect, test, type Browser, type Route } from "@playwright/test";
import { join } from "node:path";
import sharp from "sharp";
import { host, useAvatarFixture } from "./avatar-fixture";
import type {} from "./avatar-ribbons.fixture";
import { evidencePath } from "./evidence";

const fixture = useAvatarFixture();
const folder = "avatar-maid-casual-2026-12-23";

/** The mean difference of two pictures, 0 to 255. */
async function difference(a: Buffer, b: Buffer) {
	const [x, y] = await Promise.all(
		[a, b].map((picture) => sharp(picture).removeAlpha().raw().toBuffer()),
	);
	let sum = 0;
	for (let i = 0; i < x!.length; i++) sum += Math.abs(x![i]! - y![i]!);
	return sum / x!.length;
}

/** The upper right corner, where only the scene shows. */
const beside = (picture: Buffer) =>
	sharp(picture)
		.extract({ left: 740, top: 20, width: 200, height: 160 })
		.png()
		.toBuffer();

/** The mean colour of the chest of the figure standing in the middle. */
async function chest(picture: Buffer) {
	const { width, height } = await sharp(picture).metadata();
	const part = await sharp(picture)
		.removeAlpha()
		.extract({
			left: Math.round(width / 2) - 24,
			top: Math.round(height * 0.32),
			width: 14,
			height: 24,
		})
		.toBuffer();
	return (await sharp(part).stats()).channels.map(({ mean }) => mean);
}

/** How much of the picture is a warm colour, as skin, wool and camel are but no hologram is. */
async function warm(picture: Buffer) {
	const pixels = await sharp(picture).removeAlpha().raw().toBuffer();
	let count = 0;
	for (let i = 0; i < pixels.length; i += 3)
		if (pixels[i]! > 110 && pixels[i]! > 1.6 * pixels[i + 2]!) count++;
	return (3 * count) / pixels.length;
}

const launch = {
	args: [
		"--mute-audio",
		"--use-gl=angle",
		process.platform === "darwin"
			? "--use-angle=metal"
			: "--use-angle=swiftshader",
		"--enable-unsafe-swiftshader",
	],
};

/** A page with the real figure; `answer` may keep an avatar's file back for as long as it likes. */
async function visit(
	browser: Browser,
	answer = (_path: string, give: () => Promise<void>) => give(),
) {
	const page = await browser.newPage({
		viewport: { width: 960, height: 540 },
		reducedMotion: "reduce",
	});
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("console", (e) => {
		if (e.type() === "error") errors.push(e.text());
	});
	const requests: string[] = [];
	await page.route("http://127.0.0.1/**", (route: Route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/fixture.js" || path === "/fixture.css")
			return route.fulfill({
				path: join(fixture.directory, "avatar-ribbons." + path.slice(1)),
			});
		const file = fixture.fileAt(path);
		if (file) return route.fulfill(file);
		if (path.startsWith("/avatars/")) {
			requests.push(path);
			return answer(path, () =>
				route.fulfill({ path: join("web/public", path) }),
			);
		}
		return route.fulfill({
			contentType: "text/html; charset=utf-8",
			body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>',
		});
	});
	await page.goto("http://127.0.0.1/?glb&fixed&seed=7&start=790&hour=12");
	const stage = page.locator(host);
	const ready = () =>
		expect(stage).toHaveAttribute("data-avatar-state", "ready", {
			timeout: 30_000,
		});
	return { page, stage, ready, errors, requests };
}

test("the maid changes her clothes, keeps them in every scene and look, and is herself again in her uniform", async ({
	playwright,
}) => {
	test.setTimeout(240_000);
	const browser = await playwright.chromium.launch(launch);
	try {
		const { page, stage, ready, errors, requests } = await visit(browser);
		const show = async (
			next: Parameters<typeof window.ribbonScene>[0],
			name: string,
			settle = 1500,
			/** The picture before it, which stays until what the next one needs is made. */
			last?: Buffer,
		) => {
			await page.evaluate((next) => window.ribbonScene(next), {
				interactive: false,
				...next,
			});
			await ready();
			if (last)
				await expect
					.poll(async () => difference(last, await stage.screenshot()), {
						timeout: 30_000,
					})
					.toBeGreaterThan(0.5);
			await page.waitForTimeout(settle);
			return stage.screenshot({ path: evidencePath(`${folder}/${name}.png`) });
		};
		const plain = { theme: "none", shader: "standard" } as const;
		const uniform = await show(plain, "page-maid");
		// Nothing of the other clothes is fetched before they are worn.
		expect(requests).toEqual(["/avatars/maid.glb"]);

		await page.evaluate(() => window.ribbonScene({ interactive: true }));
		const menu = page.getByText("モデルの表示調整");
		const outfits = page.getByRole("group", { name: "服装" });
		const seen: Buffer[] = [uniform];
		for (const [id, name, theme] of [
			["knit", "ニット", "walk"],
			["duffle", "ダッフルコート", "train"],
		] as const) {
			await menu.click();
			const choice = outfits.getByRole("button", { name, exact: true });
			await expect(choice).toHaveAttribute("aria-pressed", "false");
			const scenery = stage.locator("canvas.avatar-space");
			const marks = await scenery.evaluateAll((layers) =>
				layers.map((layer) => (layer.dataset.seen = "before")),
			);
			expect(marks).toHaveLength(id === "knit" ? 0 : 1);
			const before = await stage.screenshot();
			await choice.click();
			await expect(choice).toHaveAttribute("aria-pressed", "true");
			await menu.click();
			// Until the clothes have come she keeps the ones she wears.
			await expect(stage).toHaveAttribute("data-avatar-state", "ready");
			await expect
				.poll(async () => difference(before, await stage.screenshot()), {
					timeout: 30_000,
				})
				.toBeGreaterThan(0.5);
			expect(requests.filter((path) => path.includes(id))).toHaveLength(1);
			// What is behind her is the same as before, not made anew.
			expect(
				await scenery.evaluateAll((layers) =>
					layers.map((layer) => layer.dataset.seen),
				),
			).toEqual(marks);
			const picture = await show(plain, `page-${id}`);
			for (const other of seen)
				expect(await difference(other, picture)).toBeGreaterThan(1);
			seen.push(picture);
			// Red wool, camel coat: both far redder than blue, unlike the black and white uniform.
			const [red, , blue] = await chest(picture);
			expect(red! / blue!, id).toBeGreaterThan(1.4);

			let last = picture;
			for (const shader of [
				"wireframe",
				"pixel",
				"voxel",
				"manga",
				"code",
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
				last = await show(
					{ theme: "none", shader },
					`page-${id}-${shader}`,
					1500,
					last,
				);
				expect(await difference(picture, last), shader).toBeGreaterThan(1);
			}
			await show(plain, `page-${id}`);
			await page.evaluate(() => window.ribbonScene({ interactive: true }));
			await menu.click();
			for (const shader of [
				"アニメ",
				"ぬいぐるみ",
				"漫画",
				"ホログラム",
				"クレイ",
				"標準",
			]) {
				await page
					.getByRole("group", { name: "シェーダー" })
					.getByRole("button", { name: shader, exact: true })
					.click();
				await page.waitForTimeout(1500);
				const now = await stage.screenshot({
					path: evidencePath(`${folder}/page-${id}-${shader}.png`),
				});
				const part = (from: Buffer) =>
					sharp(from)
						.extract({ left: 400, top: 60, width: 160, height: 440 })
						.png()
						.toBuffer();
				const change = await difference(await part(picture), await part(now));
				if (shader === "標準") expect(change).toBeLessThan(0.5);
				else expect(change, shader).toBeGreaterThan(1);
			}
			await menu.click();

			for (const scene of [theme, "space"] as const) {
				await show({ theme: scene }, `page-${id}-${scene}`);
				// Until what is behind her has come, the usual ground stays.
				await expect
					.poll(
						async () => {
							const now = await stage.screenshot({
								path: evidencePath(`${folder}/page-${id}-${scene}.png`),
							});
							return difference(await beside(picture), await beside(now));
						},
						{ timeout: 40_000, intervals: [1000] },
					)
					.toBeGreaterThan(8);
			}
			await page.evaluate(() => window.ribbonScene({ interactive: true }));
		}

		// Aboard the ship she is a hologram and has a double at the helm. She changes at a stroke: no
		// picture between shows her without the ship, and nothing is fetched or made anew.
		await stage
			.locator("canvas")
			.last()
			.evaluate((canvas) => (canvas.dataset.seen = "before"));
		const marked = stage.locator('canvas[data-seen="before"]');
		const aboard = await stage.screenshot();
		const usual = await warm(aboard);
		await page.evaluate(() => window.ribbonScene({ outfit: "knit" }));
		const between: Buffer[] = [];
		await expect
			.poll(
				async () => {
					between.push(await stage.screenshot());
					return difference(aboard, between.at(-1)!);
				},
				{ timeout: 30_000, intervals: [30] },
			)
			.toBeGreaterThan(1);
		for (let i = 0; i < 8; i++) between.push(await stage.screenshot());
		for (const picture of between)
			expect(await warm(picture)).toBeLessThan(usual + 0.01);
		await expect(marked).toHaveCount(1);

		await menu.click();
		await outfits.getByRole("button", { name: "メイド服" }).click();
		await menu.click();
		await page.evaluate(
			(next) => window.ribbonScene({ ...next, interactive: false }),
			plain,
		);
		await expect
			.poll(
				async () =>
					difference(uniform, await show(plain, "page-maid-again", 500)),
				{ timeout: 30_000 },
			)
			.toBeLessThan(0.01);
		// The body and each set of clothes came once, however often she changed.
		const figures = requests.filter((path) => path.includes("maid"));
		expect(figures.toSorted()).toEqual([
			"/avatars/maid-duffle.glb",
			"/avatars/maid-knit.glb",
			"/avatars/maid.glb",
		]);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});

test("another figure takes her place at once, though she was still changing her clothes", async ({
	playwright,
}) => {
	test.setTimeout(90_000);
	const browser = await playwright.chromium.launch(launch);
	try {
		const late: (() => Promise<void>)[] = [];
		let hold = false;
		const { page, stage, ready, errors, requests } = await visit(
			browser,
			async (path, give) => {
				if (hold && path.includes("cockpit")) late.push(give);
				else await give();
			},
		);
		await ready();
		await page.evaluate(() => window.ribbonScene({ theme: "space" }));
		await expect
			.poll(() => requests.filter((path) => path.includes("cockpit")).length)
			.toBe(1);
		await ready();
		// Her other self waits for a ship of its own.
		hold = true;
		await page.evaluate(() => window.ribbonScene({ outfit: "knit" }));
		await expect.poll(() => late.length, { timeout: 30_000 }).toBe(1);
		await page.evaluate(() => window.ribbonScene({ batler: true }));
		await ready();
		const figures = stage.locator("canvas:not(.avatar-space)");
		await expect(figures).toHaveCount(1);
		const [place, all] = [
			await figures.boundingBox(),
			await stage.boundingBox(),
		];
		expect(place!.y).toBeCloseTo(all!.y, 0);
		expect(place!.height).toBeCloseTo(all!.height, 0);
		// What she waited for comes to nobody.
		await Promise.all(late.map((give) => give().catch(() => {})));
		await page.waitForTimeout(500);
		await expect(figures).toHaveCount(1);
		expect(errors).toEqual([]);
	} finally {
		await browser.close();
	}
});
