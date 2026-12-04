import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test.use({
	viewport: { width: 420, height: 720 },
	launchOptions: { args: ["--mute-audio"] },
});

let build: string;
test.beforeAll(() => {
	build = mkdtempSync(join(tmpdir(), "eumenes-research-note-ui-"));
	execFileSync(
		"bun",
		[
			"build",
			"tests/browser/research-note.fixture.tsx",
			"--target=browser",
			"--format=esm",
			"--minify",
			"--define",
			'process.env.NODE_ENV="production"',
			`--outdir=${build}`,
		],
		{ stdio: "pipe" },
	);
});
test.afterAll(() => rmSync(build, { recursive: true, force: true }));

test("a long research note opens read-only, supports editing, and exports the draft", async ({
	page,
	context,
}) => {
	page.on("pageerror", (error) => {
		throw error;
	});
	// Route the page in memory: this fixture starts no backend or web server.
	await context.route("**/*", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: '<!doctype html><html lang="ja" data-theme="dark"><meta charset="utf-8"><div id="root"></div></html>',
		}),
	);
	await page.goto("http://research-note.test/");
	await page.addStyleTag({
		content: readFileSync(join(build, "research-note.fixture.css"), "utf8"),
	});
	await page.addScriptTag({
		path: join(build, "research-note.fixture.js"),
		type: "module",
	});
	const body = page.getByLabel("文書本文", { exact: true });
	const toolbar = page.getByRole("toolbar", { name: "文書の書式" });
	const edit = page.getByRole("button", { name: "編集", exact: true });
	const create = page.getByRole("button", { name: "新規文書" });
	const task = body.getByRole("checkbox", { name: "完了" });
	await expect(body).toHaveAttribute("contenteditable", "false");
	await expect(toolbar).toHaveCount(0);
	await expect(task).toBeDisabled();
	await expect(edit).toBeInViewport({ ratio: 1 });
	await expect(create).toBeInViewport({ ratio: 1 });
	const initialPosition = (await edit.boundingBox())!;
	const createPosition = (await create.boundingBox())!;
	expect(initialPosition.x + initialPosition.width).toBeLessThan(
		createPosition.x,
	);
	expect(initialPosition.y).toBeCloseTo(createPosition.y, 0);
	await body
		.getByText("末尾の留保: 地域ごとの条件は未確認。")
		.scrollIntoViewIfNeeded();
	await expect(edit).toBeInViewport({ ratio: 1 });
	expect(await edit.boundingBox()).toEqual(initialPosition);
	await expect(page.getByRole("link", { name: "一次資料" })).toHaveAttribute(
		"href",
		"https://example.com/original",
	);
	await edit.press("Enter");
	await expect(body).toHaveAttribute("contenteditable", "true");
	await expect(toolbar).toBeVisible();
	await expect(task).toBeEnabled();
	await body.click();
	await page.keyboard.press("ControlOrMeta+End");
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("Enter");
	await page.keyboard.insertText("追記した条件。");
	await expect(body).toContainText("追記した条件。");
	const returnToView = page.getByRole("button", { name: "閲覧に戻る" });
	expect(await returnToView.boundingBox()).toEqual(initialPosition);
	await returnToView.click();
	await expect(body).toHaveAttribute("contenteditable", "false");
	await expect(toolbar).toHaveCount(0);
	await expect(body).toContainText("追記した条件。");
	const pending = page.waitForEvent("download");
	await page.getByRole("button", { name: "Markdownをダウンロード" }).click();
	const download = await pending;
	expect(download.suggestedFilename()).toBe("調査メモ.md");
	const exported = readFileSync((await download.path())!, "utf8");
	expect(exported.length).toBeGreaterThan(8000);
	expect(exported).toContain("末尾の留保: 地域ごとの条件は未確認。");
	expect(exported).toContain("https://example.com/original");
	expect(exported).toContain("追記した条件。");
	expect(exported.startsWith("---")).toBe(false);
});
