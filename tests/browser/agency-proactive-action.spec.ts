import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createFixture } from "./fixture";

test.use({ launchOptions: { args: ["--mute-audio", "--disable-webgl"] } });

for (const [mode, expected] of [
	["draft", "「明日の打ち合わせは午後に変更しました」で始めると伝わります。"],
	["time", "「夕方の空に、白い月が見えます」を読み比べてみてください。"],
	["lookup", "開いた本を中央に置く案です。画像担当に挿絵を依頼できます。"],
] as const)
	test(`one suggestion from the agenda reaches the conversation and survives reload (${mode})`, async ({
		page,
	}) => {
		const fixture = createFixture();
		const dir = mkdtempSync(join(tmpdir(), "eumenes-initiative-"));
		try {
			execFileSync("bun", [
				"tests/browser/agency-proactive-action.fixture.ts",
				dir,
				mode,
			]);
			const { webPort } = await fixture.startVoiceStack({
				dir,
				token: "fixture-api-token-0123456789abcdef",
			});
			const proposal = page.locator(".message-assistant").filter({
				hasText: expected,
			});
			await page.goto(`http://127.0.0.1:${webPort}/`);
			await expect(page.locator(".message-assistant")).toHaveCount(2);
			await expect(proposal).toHaveCount(1);
			await expect(proposal).toBeVisible();
			await page.reload();
			await expect(page.locator(".message-assistant")).toHaveCount(2);
			await expect(proposal).toHaveCount(1);
			await expect(proposal).toBeVisible();
		} finally {
			await fixture.stopAll();
			rmSync(dir, { recursive: true, force: true });
		}
	});

test("progress replaces the next time in place while the agenda is thinking", async ({
	page,
}) => {
	const snapshots = JSON.parse(
		execFileSync("bun", ["tests/browser/agency-thinking.fixture.ts"], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		})
			.trim()
			.split("\n")
			.at(-1)!,
	);
	const script = execFileSync(
		"bun",
		[
			"build",
			"tests/browser/fixtures/agenda-activity.tsx",
			"--target=browser",
			"--format=iife",
			"--production",
		],
		{ encoding: "utf8", maxBuffer: 5 * 1024 * 1024 },
	);
	await page.route("https://fixture.invalid/", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: '<div id="root"></div>',
		}),
	);
	await page.goto("https://fixture.invalid/");
	const show = async (name: string) => {
		await page.evaluate(async (data) => {
			window.dispatchEvent(new CustomEvent("agenda-state", { detail: data }));
			await new Promise((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(resolve)),
			);
		}, snapshots[name]);
	};
	const activity = page.locator(".agency-thought");
	const lines = page.locator("article");
	await page.addScriptTag({ content: script });
	await show("before");
	await expect(activity).toHaveCount(0);
	for (const phase of ["first", "dig", "busy", "resumed"]) {
		await show(phase);
		if (phase === "busy") await expect(activity).toContainText("変更なし");
		else await expect(activity).toHaveText("自発思考 · 検討中");
		await expect(activity).not.toContainText("次回");
		await expect(lines).toHaveCount(0);
	}
	await show("ready");
	await expect(activity).toHaveCount(1);
	const time = await page.evaluate(
		(at) =>
			new Intl.DateTimeFormat("ja-JP", {
				hour: "2-digit",
				minute: "2-digit",
			}).format(at),
		snapshots.ready.agenda.nextPlanAt,
	);
	await expect(activity).toContainText(`次回 ${time}`);
	await show("delivered");
	await expect(lines).toHaveText([
		"9か月で同額です。10か月以上ならAが安くなります。",
	]);
	await show("speech");
	await expect(activity).toContainText("発話を休止中");
	await show("paused");
	await expect(activity).toContainText("自発思考を停止中");
	await expect(activity).not.toContainText("次回");
	await page.reload();
	await page.addScriptTag({ content: script });
	await show("paused");
	await expect(lines).toHaveCount(1);
});
