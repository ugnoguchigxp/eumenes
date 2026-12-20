import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
test.use({
	channel: "chromium",
	launchOptions: { args: ["--mute-audio"] },
	viewport: { width: 860, height: 1120 },
});
let assets: Record<string, string>;
test.beforeAll(() => {
	assets = JSON.parse(
		execFileSync(
			"bun",
			[
				"-e",
				`
		const build=await Bun.build({entrypoints:["tests/browser/fixtures/artifact-capture.tsx"],target:"browser",format:"esm",define:{"process.env":JSON.stringify({NODE_ENV:"production"})}});
		if(!build.success)throw new AggregateError(build.logs);
		const assets={};
		for(const output of build.outputs) assets[output.path.split(".").pop()]=await output.text();
		console.log(JSON.stringify(assets));
	`,
			],
			{ maxBuffer: 48 * 1024 * 1024, encoding: "utf8" },
		),
	);
});
async function open(page: Page, hash = "") {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.addInitScript(() => {
		const serialize = XMLSerializer.prototype.serializeToString;
		XMLSerializer.prototype.serializeToString = function (node) {
			const markup = serialize.call(this, node);
			if (markup.includes("secret-fixture-only"))
				document.body.dataset.exposed = "yes";
			if (markup.includes("編集後の本文")) document.body.dataset.edited = "yes";
			return markup;
		};
		const toBlob = HTMLCanvasElement.prototype.toBlob;
		HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
			if (type === "image/webp")
				document.body.dataset.shots = String(
					Number(document.body.dataset.shots ?? 0) + 1,
				);
			toBlob.call(this, callback, type, quality);
		};
		navigator.mediaDevices.getDisplayMedia = async () => {
			document.body.dataset.shared = "true";
			throw new Error("unexpected screen share");
		};
	});
	await page.route("**/*", (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === "/")
			return route.fulfill({
				contentType: "text/html",
				body: '<!doctype html><html lang="ja"><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script type="module" src="/fixture.js"></script></html>',
			});
		if (path === "/fixture.js" || path === "/fixture.css") {
			const css = path.endsWith("css");
			return route.fulfill({
				contentType: css ? "text/css" : "text/javascript",
				body: assets[css ? "css" : "js"]!,
			});
		}
		errors.push(path);
		return route.abort();
	});
	await page.goto("https://fixture.invalid/" + hash);
	return errors;
}
async function send(page: Page) {
	await page.getByLabel("発言", { exact: true }).fill("今の画面は？");
	await page.getByRole("button", { name: "送信", exact: true }).click();
}
test("the project list and its opened report send text without reading or uploading pixels", async ({
	page,
}) => {
	const errors = await open(page, "#projects");
	const body = page.locator("body");
	await page
		.getByRole("button", { name: "プロジェクト履歴", exact: true })
		.click();
	await expect(page.getByText("期間解除の検査", { exact: true })).toBeVisible();
	await expect(body).toHaveAttribute("data-observed", /history_ref/);
	await send(page);
	await expect(body).toHaveAttribute("data-sent", "[[]]");
	const history = await body.getAttribute("data-shown");
	expect(history).toBe(await body.getAttribute("data-observed"));
	expect(history).not.toContain("期間解除");
	await page
		.getByRole("button", { name: "案件文書を開く", exact: true })
		.click();
	await expect(
		page.getByText("解除後の全件表示は未確認", { exact: true }),
	).toBeVisible();
	await expect(body).toHaveAttribute("data-observed", /report_ref/);
	await send(page);
	await expect(body).toHaveAttribute("data-sent", "[[],[]]");
	const report = await body.getAttribute("data-shown");
	expect(report).toBe(await body.getAttribute("data-observed"));
	expect(report).not.toContain("解除後");
	expect(JSON.parse(report!).sessionId).not.toBe(
		JSON.parse(history!).sessionId,
	);
	expect(await body.getAttribute("data-shots")).toBeNull();
	expect(await body.getAttribute("data-uploads")).toBeNull();
	expect(await body.getAttribute("data-activated")).toBeNull();
	expect(errors).toEqual([]);
});
test("a send immediately after selection waits for the detail and retries a lost response with the first request after a heartbeat", async ({
	page,
}) => {
	await page.clock.install();
	const errors = await open(page, "#lost");
	const requests: Array<{
		requestId: string;
		viewing: { screen: { sequence: number; focus: string } };
	}> = [];
	await page.route("**/api/runs", async (route) => {
		const payload = route.request().postDataJSON();
		requests.push(payload);
		if (requests.length === 1) return route.abort("connectionreset");
		return route.fulfill({ json: { id: payload.requestId } });
	});
	const body = page.locator("body");
	await page
		.getByRole("button", { name: "プロジェクト履歴", exact: true })
		.click();
	await expect(body).toHaveAttribute("data-observed", /history_ref/);
	await page
		.getByRole("button", { name: "期間解除の検査", exact: true })
		.click();
	await send(page);
	const button = page.getByRole("button", { name: "送信", exact: true });
	await expect(button).toBeDisabled();
	expect(requests).toHaveLength(0);
	await page.getByRole("button", { name: "読込完了" }).click();
	await expect(body).toHaveAttribute("data-observed", /selected_ref/);
	await expect(button).toBeEnabled();
	expect(requests).toHaveLength(1);
	const first = requests[0]!;
	expect(first.viewing.screen.focus).toBe("selected_ref");
	await page.clock.fastForward(31_000);
	await expect
		.poll(
			async () =>
				JSON.parse((await body.getAttribute("data-observed"))!).sequence,
		)
		.toBeGreaterThan(first.viewing.screen.sequence);
	await button.click();
	await expect(page.getByLabel("発言", { exact: true })).toHaveValue("");
	expect(requests).toEqual([first, first]);
	expect(await body.getAttribute("data-shots")).toBeNull();
	expect(await body.getAttribute("data-uploads")).toBeNull();
	expect(errors).toEqual([]);
});

async function compare(page: Page, title: string) {
	const bytes = await page.locator("body").evaluate(async (element) => {
		const blob = await (
			await fetch((element as HTMLElement).dataset.upload!)
		).blob();
		return Array.from(new Uint8Array(await blob.arrayBuffer()));
	});
	const image = sharp(Buffer.from(bytes));
	const panel = page.locator(".artifact-panel-body:visible");
	const expected = sharp(await panel.screenshot());
	const { width, height } = await expected.metadata();
	expect(await image.metadata()).toMatchObject({
		width,
		height,
		format: "webp",
	});
	const pixels = await image.removeAlpha().raw().toBuffer();
	const baseline = await expected.removeAlpha().raw().toBuffer();
	let magenta = 0,
		delta = 0;
	for (let i = 0; i < pixels.length; i += 3) {
		if (pixels[i]! > 210 && pixels[i + 1]! < 40 && pixels[i + 2]! > 210)
			magenta++;
		for (let c = i; c < i + 3; c++)
			delta += Math.abs(pixels[c]! - baseline[c]!);
	}
	console.log(
		title,
		width,
		height,
		bytes.length,
		"mean error",
		delta / pixels.length,
	);
	expect(magenta).toBe(0);
	expect(delta / pixels.length).toBeLessThan(8);
	return { pixels, width: width! };
}
test("a conversation-opened board and a menu-opened board keep separate one-shot WebPs", async ({
	page,
}) => {
	// Polling a locator would itself grant transient user activation.
	const prepared = page.waitForEvent("console", {
		predicate: (message) => message.text() === "initial-capture-ready",
		timeout: 7000,
	});
	const errors = await open(page);
	await prepared;
	const body = page.locator("body");
	await expect(body).toHaveAttribute("data-activated", "false", {
		timeout: 5000,
	});
	await expect(page.locator(".othello-board-grid")).toBeVisible();
	expect(await body.getAttribute("data-shots")).toBeNull();
	expect(await body.getAttribute("data-uploads")).toBeNull();

	await expect(
		page.getByRole("button", { name: "送信", exact: true }),
	).toBeDisabled();
	await page.getByText("チェスを開く", { exact: true }).click();
	await expect(page.locator(".chess-board-grid")).toBeVisible();
	expect(await body.getAttribute("data-shots")).toBeNull();
	await send(page);
	const B = ["artifact:chess.board@1"],
		A = ["artifact:othello.board@2"];
	await expect(body).toHaveAttribute("data-sent", JSON.stringify([B]));
	await compare(page, "チェス");
	await page.getByRole("tab", { name: "オセロ" }).click();
	// The visible area has changed since opening. Comparing with this viewport detects an old capture.
	const panel = page.locator(".artifact-panel-body:visible");
	await panel.evaluate((el) => {
		el.scrollTop = 110;
	});
	await expect(panel).toHaveJSProperty("scrollTop", 110);
	await expect(body).toHaveAttribute("data-shots", "1");
	await send(page);
	await expect(body).toHaveAttribute("data-sent", JSON.stringify([B, A]));
	await compare(page, "オセロ");
	await page.getByText("チェスを開く", { exact: true }).click();
	await send(page);
	await expect(body).toHaveAttribute("data-sent", JSON.stringify([B, A, []]));
	await expect(body).toHaveAttribute("data-uploads", "2");
	await expect(body).toHaveAttribute("data-shots", "2");
	expect(await body.getAttribute("data-shared")).toBeNull();
	expect(errors).toEqual([]);
});
test("a slow opening waits for ready; closing and removing respect the opening lifetime", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 1120 });
	const errors = await open(page, "#delay");
	await expect(page.getByRole("tab", { name: "オセロ" })).toBeVisible();
	await send(page);
	const body = page.locator("body");
	expect(await body.getAttribute("data-sent")).toBeNull();
	await page.getByText("読込完了").click();
	await expect(body).toHaveAttribute(
		"data-sent",
		JSON.stringify([["artifact:othello.board@2"]]),
		{ timeout: 5000 },
	);
	await compare(page, "オセロ");
	await page.getByRole("button", { name: "オセロを閉じる" }).click();
	await page.getByText("オセロを開く", { exact: true }).click();
	await page.getByRole("button", { name: "画面の自動添付を外す" }).click();
	await page.getByText("オセロを開く", { exact: true }).click();
	await send(page);
	await expect(body).toHaveAttribute(
		"data-sent",
		JSON.stringify([["artifact:othello.board@2"], []]),
	);
	await page.getByText("タイマーを開く", { exact: true }).click();
	await expect(page.locator(".timer-workspace")).toBeVisible();
	await expect(body).toHaveAttribute("data-shots", "1");
	await send(page);
	await expect(body).toHaveAttribute("data-uploads", "2");
	await compare(page, "タイマー");
	expect(errors).toEqual([]);
});

test("an additional registered canvas view needs no per-adapter capture setting", async ({
	page,
}) => {
	const errors = await open(page);
	await page.getByText("ぷにぷにドロップを開く", { exact: true }).click();
	const body = page.locator("body");
	const panel = page.locator(".artifact-panel-body:visible");
	await panel.getByRole("button", { name: "はじめる", exact: true }).click();
	await expect(panel.locator("canvas").first()).toBeVisible();
	expect(await body.getAttribute("data-shots")).toBeNull();
	await send(page);
	const first = ["artifact:drop-duel.screen@2"];
	await expect(body).toHaveAttribute("data-sent", JSON.stringify([first]));
	await compare(page, "ぷにぷにドロップ");
	await send(page);
	await expect(body).toHaveAttribute("data-sent", JSON.stringify([first, []]));
	await expect(body).toHaveAttribute("data-shots", "1");
	expect(errors).toEqual([]);
});

test("an OpenUI editor and Markdown share the same first-send rules and only visible pixels", async ({
	page,
}) => {
	const errors = await open(page);
	const body = page.locator("body");
	await page.getByText("素材を開く", { exact: true }).click();
	const panel = page.locator(".artifact-panel-body:visible");
	await expect(
		page.frameLocator('iframe[title="作図フレーム"]').locator("canvas"),
	).toBeVisible();
	await page.getByLabel("本文欄").fill("編集後の本文");
	await panel.locator("[data-scroll]").evaluate((el) => {
		el.scrollTop = 130;
	});
	await panel.locator("canvas").evaluate((el) => {
		const c = (el as HTMLCanvasElement).getContext("2d")!;
		c.fillStyle = "#b32215";
		c.fillRect(0, 0, 200, 130);
	});
	expect(await body.getAttribute("data-shots")).toBeNull();
	expect(await body.getAttribute("data-uploads")).toBeNull();
	await send(page);
	await expect(body).toHaveAttribute("data-sent", JSON.stringify([["openui"]]));
	const { pixels, width } = await compare(page, "OpenUI");
	const frame = await panel.boundingBox();
	for (const [selector, r, g, b] of [
		["canvas", 179, 34, 21],
		["img", 230, 151, 19],
		["[data-scroll]", 17, 51, 219],
		["iframe", 19, 137, 64],
	] as const) {
		const box = await panel.locator(selector).boundingBox();
		const x = Math.floor(box!.x - frame!.x + box!.width / 2);
		const y = Math.floor(box!.y - frame!.y + box!.height / 2);
		const index = (y * width + x) * 3;
		for (const [i, component] of [r, g, b].entries())
			expect(Math.abs(pixels[index + i]! - component), selector).toBeLessThan(
				8,
			);
	}
	expect(await body.getAttribute("data-exposed")).toBeNull();
	await expect(body).toHaveAttribute("data-edited", "yes");
	await send(page);
	await expect(body).toHaveAttribute(
		"data-sent",
		JSON.stringify([["openui"], []]),
	);
	await page.getByText("文書を開く", { exact: true }).click();
	await expect(page.getByText("表示中の文書")).toBeVisible();
	await expect(body).toHaveAttribute("data-shots", "1");
	await send(page);
	await expect(body).toHaveAttribute(
		"data-sent",
		JSON.stringify([["openui"], [], ["markdown"]]),
	);
	await compare(page, "Markdown");
	await send(page);
	await expect(body).toHaveAttribute(
		"data-sent",
		JSON.stringify([["openui"], [], ["markdown"], []]),
	);
	await expect(body).toHaveAttribute("data-shots", "2");
	await expect(body).toHaveAttribute("data-uploads", "2");
	expect(errors).toEqual([]);
});
