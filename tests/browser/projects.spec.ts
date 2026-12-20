import { test, expect } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
test.use({ channel: "chromium", launchOptions: { args: ["--mute-audio"] } });
test("consult, retry the same adoption, show the selected project, plan and approve", async ({
	page,
}) => {
	const assets = JSON.parse(
		execFileSync(
			"bun",
			[
				"-e",
				`
 const result=await Bun.build({entrypoints:["tests/browser/fixtures/projects.tsx"],target:"browser",format:"esm",define:{"process.env":JSON.stringify({NODE_ENV:"production"})}});
 if(!result.success)throw new AggregateError(result.logs);
 const assets={};for(const output of result.outputs)assets[output.path.split(".").pop()]=await output.text();
 console.log(JSON.stringify(assets));`,
			],
			{ encoding: "utf8", maxBuffer: 40 * 1024 * 1024 },
		),
	);
	const api = spawn("bun", ["tests/browser/fixtures/projects-api.ts"]);
	const requests = new Map<
		number,
		(result: { status: number; data: unknown }) => void
	>();
	let seq = 0;
	const errors: string[] = [];
	const inputs: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message));
	createInterface({ input: api.stdout }).on("line", (line) => {
		if (!line.startsWith("fixture:")) return;
		const response = JSON.parse(line.slice(8));
		requests.get(response.seq)?.(response);
		requests.delete(response.seq);
	});
	const closed = new Promise((resolve) => api.on("exit", resolve));
	try {
		await page.route("**/*", async (route) => {
			const req = route.request();
			const { pathname, search } = new URL(req.url());
			if (pathname === "/")
				return route.fulfill({
					contentType: "text/html",
					body: '<!doctype html><html lang="ja"><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script type="module" src="/fixture.js"></script></html>',
				});
			if (pathname === "/fixture.js" || pathname === "/fixture.css") {
				const css = pathname.endsWith(".css");
				return route.fulfill({
					contentType: css ? "text/css" : "text/javascript",
					body: assets[css ? "css" : "js"],
				});
			}
			const result = await new Promise<{ status: number; data: unknown }>(
				(resolve) => {
					requests.set(++seq, resolve);
					api.stdin.write(
						JSON.stringify({
							seq,
							method: req.method(),
							path: pathname + search,
							body: req.postData(),
						}) + "\n",
					);
				},
			);
			if (pathname === "/api/runs" && req.method() === "POST") {
				inputs.push(req.postDataJSON().requestId);
				if (inputs.length === 2) return route.abort("connectionreset");
			}
			return route.fulfill({ status: result.status, json: result.data });
		});
		await page.goto("http://127.0.0.1:8787/");
		expect(errors).toEqual([]);
		const chat = page.getByRole("region", { name: "会話" });
		const draft = page.getByLabel("発言");
		const button = page.getByRole("button", { name: "送信", exact: true });
		const send = async (text: string) => {
			await draft.fill(text, { timeout: 4000 });
			await button.click();
		};
		await send("履歴検索の次の一手を考えて");
		await expect(chat).toContainText("並び順を変える案");
		await send("一つ目だけ保存して");
		await expect(button).toBeEnabled();
		await expect(draft).toHaveValue("一つ目だけ保存して");
		expect(
			await page.evaluate(() => JSON.stringify(sessionStorage)),
		).not.toContain("一つ目");
		await button.click();
		await expect(chat).toContainText("要望を保存しました");
		expect(inputs[1]).toBe(inputs[2]);
		await send("その案件を開いて");
		await expect(
			page.getByRole("button", { name: "期間の解除を確認", exact: true }),
		).toBeVisible({ timeout: 10000 });
		await expect(
			page.getByRole("button", { name: "並び順を変える", exact: true }),
		).toHaveCount(0);
		await send("保存した要望で計画を作って");
		await expect(chat).toContainText("この計画で実装を始めていいですか");
		await send("この計画で実装を始めてください");
		await expect(chat).toContainText("実装を受け付けました");
		await expect(chat.locator("p")).toHaveCount(10);
		expect(errors).toEqual([]);
	} finally {
		api.stdin.end();
		await closed;
	}
});
