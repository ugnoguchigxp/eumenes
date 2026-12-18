import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createClient } from "../../client";
import { createFixture } from "./fixture";

test.use({ launchOptions: { args: ["--mute-audio", "--disable-webgl"] } });
const fixture = createFixture();
const token = "fixture-api-token-0123456789abcdef";
let dir: string, apiPort: number, webPort: number;
test.beforeAll(async () => {
	dir = mkdtempSync(join(tmpdir(), "eumenes-report-"));
	execFileSync("bun", ["tests/browser/report-recovery.fixture.ts", dir]);
	({ apiPort, webPort } = await fixture.startVoiceStack({ dir, token }));
});
test.afterAll(async () => {
	await fixture.stopAll();
	if (dir) rmSync(dir, { recursive: true, force: true });
});

test("lost display response, interrupted reading and explicit replay keep a single report", async ({
	page,
}) => {
	const api = createClient(`http://127.0.0.1:${apiPort}`, token);
	const messageId = "agency:scope:report:one";
	const report = page
		.locator(".message-assistant")
		.filter({ hasText: "今日は晴れです。明日は雨です。" });
	const events: string[] = [];
	let lostStatus = 0,
		reads = 0,
		requests = 0;
	page.on("response", (response) => {
		if (
			response.url().includes("/api/conversations/main/reports/") &&
			response.ok()
		)
			reads++;
	});
	// Commit on the real API, then lose only its response on the way to the page.
	await page.route("**/api/conversations/main/reports", async (route) => {
		const event = route.request().postDataJSON().event;
		events.push(event);
		if (events.length === 1) {
			const result = await route.fetch();
			lostStatus = result.status();
			return route.abort("failed");
		}
		return route.continue();
	});
	await page.addInitScript(() => {
		Reflect.set(window, "speechEnded", 0);
		const start = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...args) {
			this.addEventListener("ended", () =>
				Reflect.set(
					window,
					"speechEnded",
					Reflect.get(window, "speechEnded") + 1,
				),
			);
			return start.apply(this, args);
		};
	});
	let release!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route("**/api/voice/replay/audio", async (route) => {
		if (++requests === 2) {
			await held;
			return route.abort();
		}
		return route.continue();
	});
	await page.goto(`http://127.0.0.1:${webPort}/`);
	await expect(report).toHaveCount(1);
	await expect.poll(() => lostStatus).toBe(200);
	const destination = () =>
		page.evaluate(() => sessionStorage.getItem("eumenes.report.destination"));
	const screen = await destination();
	expect(screen).toBeTruthy();
	const status = () => api.reportStatus("main", messageId, screen!);
	const beforeReload = reads;
	await page.reload();
	await expect(report).toHaveCount(1);
	await expect.poll(() => reads).toBeGreaterThan(beforeReload);
	expect(await destination()).toBe(screen);
	expect(await status()).toMatchObject({
		displayed: true,
		seq: 1,
		audio: "unconfirmed",
		position: 0,
	});
	expect(events).toEqual(["displayed"]);
	expect(requests).toBe(0);
	const replay = report.getByRole("button", { name: "読み上げ直す" });
	try {
		await replay.click();
		await expect.poll(() => requests).toBe(2);
		await expect
			.poll(() => page.evaluate(() => Reflect.get(window, "speechEnded")))
			.toBe(1);
		await report.getByRole("button", { name: "読み上げを停止" }).click();
	} finally {
		release();
	}
	await expect.poll(status).toMatchObject({
		displayed: true,
		seq: 2,
		audio: "interrupted",
		position: 1,
	});
	const beforeReturn = reads;
	await page.reload();
	await expect(report).toHaveCount(1);
	await expect.poll(() => reads).toBeGreaterThan(beforeReturn);
	expect(requests).toBe(2);
	expect(await status()).toMatchObject({
		seq: 2,
		audio: "interrupted",
		position: 1,
	});
	await replay.click();
	await expect
		.poll(status)
		.toMatchObject({ displayed: true, seq: 3, audio: "ended", position: 2 });
	expect(events).toEqual(["displayed", "interrupted", "ended"]);
	expect(requests).toBe(4);
	await expect(report).toHaveCount(1);
});
