import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evidencePath } from "./evidence";

const shots = evidencePath("othello-2026-12-06");
let build: string;
test.beforeAll(() => {
	build = mkdtempSync(join(tmpdir(), "eumenes-othello-ui-"));
	execFileSync(
		"bun",
		[
			"--eval",
			`import {build} from 'vite';import react from '@vitejs/plugin-react';await build({configFile:false,plugins:[react()],build:{outDir:${JSON.stringify(build)},emptyOutDir:true,rollupOptions:{input:'tests/browser/fixtures/othello.tsx',output:{entryFileNames:'fixture.js'}}}});`,
		],
		{ stdio: "pipe" },
	);
	mkdirSync(shots, { recursive: true });
});
test.afterAll(() => rmSync(build, { recursive: true, force: true }));

async function open(
	page: Page,
	{ width = 900, theme = "light", hash = "" } = {},
) {
	await page.setViewportSize({ width, height: 1000 });
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.route("**/*", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/")
			return route.fulfill({
				contentType: "text/html",
				body: `<!doctype html><html lang="ja" data-theme="${theme}"><meta charset="utf-8"><style>body{margin:0;background:var(--background);color:var(--foreground)}</style><div id="root"></div></html>`,
			});
		try {
			return route.fulfill({
				body: readFileSync(join(build, path.slice(1))),
				contentType: path.endsWith(".css") ? "text/css" : "text/javascript",
			});
		} catch {
			return route.abort();
		}
	});
	await page.goto("http://localhost:28766/" + hash);
	for (const file of readdirSync(join(build, "assets")).filter((f) =>
		f.endsWith(".css"),
	))
		await page.addStyleTag({ url: "/assets/" + file });
	await page.addScriptTag({ type: "module", url: "/fixture.js" });
	await expect(page.getByRole("group", { name: "盤面" })).toBeVisible();
	return errors;
}
const status = (page: Page) => page.getByRole("status").first();
const legal = (page: Page) => page.getByRole("button", { name: /置けます$/ });

test("a whole game against the AI ends with a result, then a new game starts as white", async ({
	page,
}) => {
	const errors = await open(page);
	await expect(page.locator("html")).toHaveAttribute("data-top-menu", "オセロ");
	await expect(status(page)).toHaveText(
		"あなたの番です。置ける場所は4か所です",
	);
	await expect(legal(page)).toHaveCount(4);
	await expect(page.getByRole("button", { name: "a1 空き" })).toBeDisabled();
	let writes = 0;
	while (writes < 64) {
		const text = (await status(page).textContent()) ?? "";
		if (/勝ちです|引き分けです/.test(text)) break;
		const cell = legal(page).first();
		const name = (await cell.getAttribute("data-cell"))!;
		await cell.click();
		writes++;
		await expect(page.locator("html")).toHaveAttribute(
			"data-writes",
			String(writes),
		);
		// The board has been read again once the played cell shows a disc.
		await expect(
			page.locator(`button[data-cell="${name}"] .othello-disc`),
		).toBeVisible();
		await expect(page.locator("section.othello-board")).toHaveAttribute(
			"aria-busy",
			"false",
		);
	}
	await expect(status(page)).toHaveText(/(あなた|AI)の勝ちです|引き分けです/);
	await expect(legal(page)).toHaveCount(0);
	const [user, ai] = (
		await page.locator(".othello-board-score dd").allTextContents()
	).map(Number);
	const result = (await status(page).textContent()) ?? "";
	expect(result).toContain(`${user}対${ai}`);
	expect(result).toContain(
		user! > ai! ? "あなたの勝ち" : ai! > user! ? "AIの勝ち" : "引き分け",
	);
	await page.getByRole("button", { name: "白（後手）で新しい対局" }).click();
	await expect(page.getByText("あなた（白）")).toBeVisible();
	await expect(page.getByRole("list", { name: "直前の手" })).toContainText(
		/AIが [a-h][1-8] に置き、1枚返しました/,
	);
	await expect(status(page)).toHaveText(/^あなたの番です/);
	expect(errors).toEqual([]);
});

test("the AI's forced pass is shown and the user moves again", async ({
	page,
}) => {
	const errors = await open(page, { hash: "#ai-pass" });
	await expect(legal(page)).toHaveCount(2);
	await page.getByRole("button", { name: "a1 置けます" }).click();
	await expect(page.locator("html")).toHaveAttribute("data-writes", "1");
	const recent = page.getByRole("list", { name: "直前の手" });
	await expect(recent).toContainText("あなたが a1 に置き、1枚返しました");
	await expect(recent).toContainText("AIは置ける場所がないため、パスしました");
	await expect(status(page)).toHaveText(
		"あなたの番です。置ける場所は1か所です",
	);
	await expect(page.getByRole("button", { name: "f3 置けます" })).toBeEnabled();
	expect(errors).toEqual([]);
});

test("the user's forced pass is shown and the game ends when neither side can move", async ({
	page,
}) => {
	const errors = await open(page, { hash: "#user-pass" });
	await page.getByRole("button", { name: "a1 置けます" }).click();
	await expect(page.locator("html")).toHaveAttribute("data-writes", "1");
	await expect(page.getByRole("list", { name: "直前の手" })).toContainText(
		"あなたは置ける場所がないため、パスしました",
	);
	await expect(status(page)).toHaveText("AIの勝ちです（3対6）");
	await expect(legal(page)).toHaveCount(0);
	expect(errors).toEqual([]);
});

for (const [width, theme] of [
	[390, "light"],
	[390, "dark"],
	[1440, "light"],
	[1440, "dark"],
] as const)
	test(`the board fits ${width}px in the ${theme} theme`, async ({ page }) => {
		const errors = await open(page, { width, theme });
		await page.getByRole("button", { name: "d3 置けます" }).click();
		await expect(page.locator("html")).toHaveAttribute("data-writes", "1");
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
		const cell = await page.getByRole("button", { name: /^a1 / }).boundingBox();
		expect(cell!.width).toBeGreaterThanOrEqual(36);
		await page.screenshot({
			path: `${shots}/board-${width}-${theme}.png`,
			animations: "disabled",
		});
		expect(errors).toEqual([]);
	});
