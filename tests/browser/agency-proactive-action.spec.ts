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
