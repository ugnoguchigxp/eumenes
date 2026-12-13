import { expect, test } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createFixture } from "./fixture";
import { openFromLauncher } from "./artifact-launcher";
import {
	exerciseLibrary,
	inspectDisconnectedLibrary,
} from "./web-blender-library";
import { measureScreens } from "./web-blender-measure";
const benchmark = process.env.EUMENES_BENCH_BLENDER === "1";
const mode = process.env.EUMENES_LIVE_BLENDER;
const live = mode === "1" || mode === "openai";
test("Web Blender shares approved edits, a pinned artifact and rear camera with the conversation", async ({
	playwright,
}, info) => {
	if (
		mode === "openai" &&
		(!process.env.WB_LLM_MODEL ||
			!(process.env.OPEN_AI_API_KEY || process.env.OPENAI_API_KEY))
	)
		throw Error(
			"Set WB_LLM_MODEL and OPEN_AI_API_KEY or OPENAI_API_KEY for the OpenAI test.",
		);
	test.setTimeout(live ? 900000 : benchmark ? 300000 : 120000);
	const browser = await playwright.chromium.launch({
		args: ["--mute-audio", "--enable-unsafe-swiftshader"],
	});
	const f = createFixture();
	const cacheDir = mkdtempSync(join(tmpdir(), "eum-blender-"));
	const page = await browser.newPage({
		viewport: { width: 1600, height: 990 },
	});
	const wb = await browser.newPage();
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
	page.on("response", (r) => {
		if (r.status() >= 400 && r.url().includes("blender"))
			errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
	});
	try {
		const [wbPort, apiPort, webPort] = (await f.ports(3)) as [
			number,
			number,
			number,
		];
		const origin = `http://127.0.0.1:${webPort}`;
		const studio = `http://127.0.0.1:${wbPort}`;
		const WB_PORT = String(wbPort);
		const token = "fixture-token-for-toolchain-browser";
		await f.launch(
			["--no-env-file", "../web-blender/tests/isolated-server.ts"],
			{ WB_PORT },
			{ ports: [wbPort] },
		);
		await f.ready(studio);
		await f.launch(
			["--no-env-file", "scripts/web-blender-fixture-server.ts"],
			{
				WB_PORT,
				EUMENES_PORT: String(apiPort),
				EUMENES_ORIGIN: origin,
				EUMENES_BLENDER_UPGRADE: live || benchmark ? "0" : "1",
			},
			{ ports: [apiPort] },
		);
		await f.ready(`http://127.0.0.1:${apiPort}/api/status`);
		await f.launchWeb({ webPort, apiPort, token, cacheDir });
		await f.ready(origin);
		const stopped = Promise.withResolvers<Error>();
		if (live)
			page.on("response", async (response) => {
				if (!response.url().endsWith("/runs") || response.status() !== 200)
					return;
				const data = await response.json().catch(() => null);
				if (!Array.isArray(data)) return;
				for (const r of data)
					if (r.sourceKind === "manual" && (r.status === "failed" || r.error))
						stopped.resolve(
							new Error(`Model run ${r.id}: ${r.error ?? r.status}`),
						);
			});
		const scene = async () =>
			await (await wb.request.get(`${studio}/api/scene`)).json();
		const start = await scene();
		const say = async (text: string) => {
			const chat = page.getByRole("region", { name: "会話" });
			await chat.getByRole("textbox", { name: "メッセージ" }).fill(text);
			await chat.getByRole("button", { name: "送信", exact: true }).click();
		};
		const button = (name: string) =>
			page.locator(".wb-studio").getByRole("button", { name, exact: true });
		const proposed = async () => {
			const failure = await Promise.race([
				expect(button("候補を比較")).toBeVisible({
					timeout: live ? 390000 : 15000,
				}),
				stopped.promise,
			]);
			if (failure) throw failure;
		};
		const rendered = async (n: number) => {
			await expect(page.locator(".wb-model")).toHaveAttribute(
				"data-rendered",
				String(n),
				{ timeout: 15000 },
			);
			await expect(wb.locator("canvas")).toHaveAttribute(
				"data-revision",
				String(n),
				{ timeout: 12000 },
			);
		};
		await Promise.all([wb.goto(studio), page.goto(origin)]);
		if (!live && !benchmark) {
			const events = "**/api/web-blender/events";
			await page.route(events, (route) =>
				route.fulfill({
					contentType: "text/event-stream",
					body: "data: offline\n\n",
				}),
			);
			try {
				await openFromLauncher(page, "Web Blender");
				await inspectDisconnectedLibrary(page);
			} finally {
				await page.unroute(events);
			}
		} else await openFromLauncher(page, "Web Blender");
		await rendered(1);
		if (!live) {
			const mcp = spawnSync("bun", ["--no-env-file", "tests/mcp-stdio.ts"], {
				cwd: "../web-blender",
				env: { ...process.env, WB_TEST_PORT: WB_PORT },
				encoding: "utf8",
			});
			expect(mcp.status, mcp.stderr).toBe(0);
			const external = JSON.parse(mcp.stdout);
			await expect(page.getByLabel("変更候補")).toHaveValue(external.candidate);
			const pending = Promise.withResolvers<void>();
			const endpoint = "**/api/conversations/*/screen";
			let waiting = false;
			await page.route(endpoint, async (route) => {
				if (route.request().postDataJSON()?.screen?.viewport?.comparing) {
					waiting = true;
					await pending.promise;
				}
				await route.continue();
			});
			try {
				await button("候補を比較").click();
				await expect.poll(() => waiting).toBe(true);
				await rendered(1);
				await expect(button("採用")).toBeDisabled();
				await expect(button("破棄")).toBeDisabled();
			} finally {
				pending.resolve();
			}
			await expect(button("採用")).toBeEnabled();
			await page.unrouteAll({ behavior: "wait" });
			await button("破棄").click();
			await expect(page.getByLabel("変更候補")).toHaveCount(0);
			await expect(button("候補を比較")).toHaveCount(0);
			await expect(page.locator(".wb-studio header")).toContainText("共同編集");
			await rendered(1);
		}
		await button("rest").click();
		await expect(button("rest")).toHaveAttribute("aria-pressed", "true");
		const began = Date.now();
		await say(
			"この背板を5度起こして。下端はそのままで台座との接触も保ち、傾斜を実測して。",
		);
		await proposed();
		console.log("proposal_ms", Date.now() - began);
		expect((await scene()).revision).toBe(1);
		const originalCanvas = await page
			.locator(".wb-model canvas")
			.elementHandle();
		expect(originalCanvas).not.toBeNull();
		await button("候補を比較").click();
		await expect(button("採用")).toBeEnabled({ timeout: 12000 });
		expect(await originalCanvas!.evaluate((c) => c.isConnected)).toBe(true);
		const candidateId = await page.getByLabel("変更候補").inputValue();
		const candidate = await (
			await wb.request.get(`${studio}/api/candidates/${candidateId}`)
		).json();
		expect(candidate.selectedId).toBe(start.partIds.rest);
		expect(candidate.differences.map((d: { name: string }) => d.name)).toEqual([
			"rest",
		]);
		expect(candidate.report.parts.rest.bottomCenter).toEqual(
			start.report.parts.rest.bottomCenter,
		);
		expect(
			candidate.report.contacts.some(
				(p: { a: string; b: string; kind: string }) =>
					[p.a, p.b].includes("base") &&
					[p.a, p.b].includes("rest") &&
					p.kind === "FlushContact",
			),
		).toBe(true);
		expect(
			Math.abs(
				candidate.report.checks.find(
					(r: { expected: { kind: string } }) => r.expected.kind === "slope",
				).actual - 10,
			),
		).toBeLessThanOrEqual(0.1);
		await page.screenshot({ path: info.outputPath("comparison.png") });
		await button("採用").click();
		await rendered(2);
		const saved = await (
			await wb.request.get(`${studio}/api/revisions/2`)
		).json();
		await button("lip").click();
		await page.locator(".wb-axes input[name=x]").fill("2");
		await button("適用").click();
		await rendered(3);
		const moved = await scene();
		expect(
			moved.report.parts.lip.bbox_min[0] - start.report.parts.lip.bbox_min[0],
		).toBeCloseTo(2, 3);
		await button("背面").click();
		const again = Date.now();
		await say("この受けを画面の右へ1 mmだけ動かす候補を作って。");
		await proposed();
		console.log("second_proposal_ms", Date.now() - again);
		const secondId = await page.getByLabel("変更候補").inputValue();
		const second = await (
			await wb.request.get(`${studio}/api/candidates/${secondId}`)
		).json();
		expect(second.baseRevision).toBe(3);
		expect(
			second.report.parts.lip.bbox_min[0] - moved.report.parts.lip.bbox_min[0],
		).toBeCloseTo(-1, 3);
		await button("候補を比較").click();
		await expect(button("採用")).toBeEnabled();
		const cli = spawnSync(
			"bun",
			["--no-env-file", "../web-blender/cli/wb.ts", "edit", "-", "--base", "3"],
			{
				env: { ...process.env, WB_PORT },
				input: JSON.stringify({
					type: "translate",
					part: "lip",
					deltaMm: [2, 0, 0],
				}),
			},
		);
		expect(cli.status).toBe(0);
		await rendered(4);
		await expect(button("採用")).toBeDisabled();
		await expect(page.locator(".wb-studio header")).toContainText("共同編集");
		await expect(page.getByText(/この候補は採用できません/)).toBeVisible();
		await button("破棄").click();
		await expect(button("候補を比較")).toHaveCount(0);
		const refs = () =>
			page.evaluate(
				async () =>
					await (await fetch("/api/conversations/main/resources")).json(),
			);
		const key = `${saved.sceneId}-2`;
		await expect
			.poll(async () => JSON.stringify((await refs()).resources), {
				timeout: live ? 45000 : 15000,
			})
			.toContain(key);
		const ledger = await refs();
		expect(
			ledger.resources.find((r: { uri: string }) => r.uri.endsWith(key)).ref,
		).toMatch(/^a[0-9]+$/);
		expect(JSON.stringify(ledger.messages)).toContain(key);
		await page
			.locator(".resource-chip-main")
			.filter({ hasText: "Web Blender r2" })
			.first()
			.click({ timeout: 10000 });
		await expect(page.locator(".wb-model")).toHaveAttribute(
			"data-rendered",
			"2",
		);
		const report = page.waitForEvent("download");
		await button("実測").click();
		const measured = JSON.parse(
			readFileSync(await (await report).path(), "utf8"),
		);
		expect(measured.report.checks).toEqual(saved.report.checks);
		expect(measured.sceneId).toBe(saved.sceneId);
		const download = page.waitForEvent("download");
		await button("GLB").click();
		expect(
			createHash("sha256")
				.update(readFileSync(await (await download).path()))
				.digest("hex"),
		).toBe(saved.glbHash);
		await button("作業を再開").click();
		await rendered(4);
		if (benchmark) await measureScreens(studio, wb, page, 4);
		else if (!live) await exerciseLibrary(page, wb, rendered, 4, say);
		expect(errors).toEqual([]);
	} catch (error) {
		console.log("browser issues", errors);
		await page
			.screenshot({ path: info.outputPath("failure.png") })
			.catch(() => {});
		throw error;
	} finally {
		await browser.close();
		await f.stopAll();
		rmSync(cacheDir, { recursive: true, force: true });
	}
});
