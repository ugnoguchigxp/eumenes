/** bun look-preview.ts : preview.html を画面なしのブラウザーで開き、場面ごとに撮る。 */
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { workOf } from "../workshop";
const root = workOf("birds"),
	browser = await chromium.launch({
		args: ["--mute-audio", "--use-gl=angle", "--use-angle=metal"],
	});
try {
	const page = await browser.newPage({
		viewport: { width: 1280, height: 760 },
	});
	page.on("pageerror", (e) => console.log("page:", e.message));
	page.on("console", (m) => {
		if (m.type() === "error" || m.type() === "warning")
			console.log(m.type(), m.text());
	});
	await page.goto(`file://${join(root, "preview.html")}`);
	await page.waitForSelector("body[data-ready]");
	for (const [i, s] of [2, 5, 5].entries()) {
		await page.evaluate((t) => (window as any).advance(t), s);
		await page.screenshot({ path: join(root, "check", `preview-${i}.png`) });
	}
	await page.click("[data-mode=blacktail]");
	await page.waitForTimeout(200);
	await page.screenshot({ path: join(root, "check", "preview-near.png") });
	await page.click("[data-clip=perch]");
	await page.click("[data-mode=sparrow]");
	await page.waitForTimeout(200);
	await page.screenshot({ path: join(root, "check", "preview-stand.png") });
	await page.click("[data-mode=ground]");
	for (const [i, s] of [3, 6, 6].entries()) {
		await page.evaluate((t) => (window as any).advance(t), s);
		await page.screenshot({
			path: join(root, "check", `preview-ground-${i}.png`),
		});
	}
	await page.click("[data-mode=chicken]");
	await page.click("[data-clip=flap]");
	await page.waitForTimeout(700);
	await page.screenshot({ path: join(root, "check", "preview-chicken.png") });
} finally {
	await browser.close();
}
