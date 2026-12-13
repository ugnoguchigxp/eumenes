import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test.use({ launchOptions: { args: ["--mute-audio"] } });
let directory: string;
test.beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "eumenes-voice-response-"));
	// The fixture starts real playback and never opens the microphone.
	execFileSync("bun", [
		"--eval",
		`
const result = await Bun.build({
  entrypoints: ["tests/browser/voice-response-prefetch.fixture.tsx"],
  outdir: ${JSON.stringify(directory)},
  naming: "fixture.js",
  target: "browser",
  format: "iife",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "unused-input-workers",
    setup(builder) {
      builder.onResolve({ filter: /recorder\\.worklet\\.ts\\?worker&url$|vad\\.worker\\.ts\\?worker$/ }, ({ path }) => ({
        path, namespace: "unused-input-worker",
      }));
      builder.onLoad({ filter: /.*/, namespace: "unused-input-worker" }, ({ path }) => ({
        loader: "js",
        contents: path.endsWith("&url")
          ? 'export default "/unused-recorder.js";'
          : 'export default class { constructor() { throw new Error("unexpected_vad_worker"); } }',
      }));
    },
  }],
});
if (!result.success) throw new Error(result.logs.map(String).join("\\n"));
`,
	]);
});
test.afterAll(() => rmSync(directory, { recursive: true, force: true }));
const trace = (page: Page) =>
	page.evaluate(() => window.voiceResponseFixture.events());
test.beforeEach(async ({ page }) => {
	await page.route("http://127.0.0.1:18709/**", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: '<html lang="ja"><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>',
		}),
	);
	await page.goto("http://127.0.0.1:18709/fixture");
	await page.addScriptTag({
		content: readFileSync(join(directory, "fixture.js"), "utf8"),
	});
	expect(await trace(page)).toEqual([]);
	await page.getByRole("button", { name: "確定" }).click();
	await expect
		.poll(
			async () =>
				(await trace(page)).filter((e) => e.type === "connected").length,
		)
		.toBe(1);
	await page.evaluate(() => window.voiceResponseFixture.clause(0));
	await expect(page.getByTestId("subtitle")).toHaveText("句0。");
});
test("the next clause starts fetching during playback and reconnects without replay", async ({
	page,
}) => {
	await page.evaluate(() => {
		window.voiceResponseFixture.clause(1);
		window.voiceResponseFixture.disconnect();
	});
	await expect
		.poll(
			async () => (await trace(page)).filter((e) => e.type === "ack").length,
		)
		.toBe(2);
	const events = await trace(page);
	const indices = (type: string) =>
		events.filter((e) => e.type === type).map((e) => e.index);
	const at = (type: string, index: number) =>
		events.find((e) => e.type === type && e.index === index)!.at;
	expect(indices("connected")).toHaveLength(2);
	for (const event of ["fetch", "started", "ack"])
		expect(indices(event)).toEqual([0, 1]);
	expect(at("fetch", 1)).toBeGreaterThanOrEqual(at("started", 0));
	expect(at("fetch", 1)).toBeLessThan(at("ended", 0));
	const gapMs = at("started", 1) - at("ended", 0);
	expect(gapMs).toBeGreaterThanOrEqual(0);
	expect(gapMs).toBeLessThan(250);
	await expect(page.getByTestId("error")).toBeEmpty();
	await test.info().attach("voice-response-timing", {
		body: JSON.stringify({ gapMs, events }, null, 2),
		contentType: "application/json",
	});
});
test("revoking playback interrupts the current clause and discards prefetched and late clauses", async ({
	page,
}) => {
	await page.evaluate(() => window.voiceResponseFixture.clause(1));
	await expect
		.poll(async () =>
			(await trace(page)).filter((e) => e.type === "fetch").map((e) => e.index),
		)
		.toEqual([0, 1]);
	await page.evaluate(() => window.voiceResponseFixture.revoke());
	await expect(page.getByTestId("subtitle")).toBeEmpty();
	await page.evaluate(() => window.voiceResponseFixture.clause(2));
	await expect(page.getByTestId("error")).toBeEmpty();
	const events = await trace(page);
	expect(
		events.filter((e) => e.type === "started").map((e) => e.index),
	).toEqual([0]);
	expect(
		events.filter((e) => e.type === "interrupted").map((e) => e.index),
	).toContain(0);
	expect(events.filter((e) => e.type === "fetch").map((e) => e.index)).toEqual([
		0, 1,
	]);
	expect(events.filter((e) => e.type === "ack")).toEqual([]);
});

test("a replacement audio generation discards the queued clause and ignores a late notice", async ({
	page,
}) => {
	await page.evaluate(() => {
		window.voiceResponseFixture.clause(1);
		window.voiceResponseFixture.clause(2, true);
	});
	await expect(page.getByTestId("subtitle")).toHaveText("句2。");
	await expect
		.poll(async () =>
			(await trace(page)).filter((e) => e.type === "ack").map((e) => e.index),
		)
		.toEqual([2]);
	const events = await trace(page);
	expect(
		events.filter((e) => e.type === "started").map((e) => e.index),
	).toEqual([0, 2]);
	await expect(page.getByTestId("error")).toBeEmpty();
});

test("a restarted response reports the interruption and never resumes the prefetched clause", async ({
	page,
}) => {
	await page.evaluate(() => window.voiceResponseFixture.clause(1));
	await expect
		.poll(async () =>
			(await trace(page)).filter((e) => e.type === "fetch").map((e) => e.index),
		)
		.toEqual([0, 1]);
	await page.evaluate(() => window.voiceResponseFixture.revoke(true));
	await expect(page.getByTestId("error")).toHaveText("backend_restarted");
	await expect(page.getByTestId("subtitle")).toBeEmpty();
	const events = await trace(page);
	expect(
		events.filter((e) => e.type === "started").map((e) => e.index),
	).toEqual([0]);
	expect(events.filter((e) => e.type === "ack")).toEqual([]);
});

test("a prefetched clause waits for renewed authority after a disconnect", async ({
	page,
}) => {
	await page.evaluate(() => window.voiceResponseFixture.clause(1));
	await expect
		.poll(async () =>
			(await trace(page)).filter((e) => e.type === "fetch").map((e) => e.index),
		)
		.toEqual([0, 1]);
	await page.evaluate(() => window.voiceResponseFixture.disconnect(true));
	await expect
		.poll(
			async () =>
				(await trace(page)).filter((e) => e.type === "connected").length,
		)
		.toBe(2);
	await expect
		.poll(async () =>
			(await trace(page)).filter((e) => e.type === "ended").map((e) => e.index),
		)
		.toEqual([0]);
	expect(
		(await trace(page)).filter((e) => e.type === "started").map((e) => e.index),
	).toEqual([0]);
	await page.evaluate(() => window.voiceResponseFixture.confirm());
	await expect(page.getByTestId("subtitle")).toHaveText("句1。");
	await expect
		.poll(async () =>
			(await trace(page)).filter((e) => e.type === "ack").map((e) => e.index),
		)
		.toEqual([0, 1]);
});

test("the first PCM plays while data and done are held; only the final sample permits played", async ({
	page,
}) => {
	await expect
		.poll(async () =>
			(await trace(page)).some((e) => e.type === "ack" && e.index === 0),
		)
		.toBe(true);
	const events = () =>
		page.evaluate(() =>
			window.voiceResponseFixture.events().filter((e) => e.index === 1),
		);
	await page.evaluate(() => window.voiceResponseFixture.pcm(1, "begin", 0));
	await expect(page.getByTestId("subtitle")).toHaveText("先行再生。", {
		timeout: 3000,
	});
	expect((await events()).map((e) => e.type)).toEqual(["begin", "started"]);
	await page.evaluate(() => {
		window.voiceResponseFixture.pcm(1, "data", 19200);
		window.voiceResponseFixture.pcm(1, "end", 38400);
	});
	expect((await events()).some((e) => e.type === "ack")).toBe(false);
	await expect
		.poll(async () => (await events()).some((e) => e.type === "ack"))
		.toBe(true);
	const t = await events();
	expect(t.map((e) => e.type)).toEqual([
		"begin",
		"started",
		"data",
		"end",
		"ended",
		"ack",
	]);
	expect(t[4]!.at - t[1]!.at).toBeGreaterThan(700);
	console.info("pcm to playback ms", Math.round(t[1]!.at - t[0]!.at));
});
test("cancellation stops scheduled PCM and ignores late audio", async ({
	page,
}) => {
	await expect
		.poll(async () =>
			(await trace(page)).some((e) => e.type === "ack" && e.index === 0),
		)
		.toBe(true);
	await page.evaluate(() => {
		window.voiceResponseFixture.pcm(1, "begin", 0);
		window.voiceResponseFixture.pcm(1, "data", 19200);
	});
	await expect(page.getByTestId("subtitle")).toHaveText("先行再生。", {
		timeout: 3000,
	});
	await page.evaluate(() => {
		window.voiceResponseFixture.revoke();
		window.voiceResponseFixture.pcm(1, "data", 38400);
	});
	await expect(page.getByTestId("subtitle")).toBeEmpty();
	const t = await page.evaluate(() => window.voiceResponseFixture.events());
	expect(
		t
			.filter(
				(e) =>
					e.index === 1 &&
					["started", "interrupted", "ack", "ended", "fetch"].includes(e.type),
			)
			.map((e) => e.type),
	).toEqual(["started", "interrupted"]);
	console.info(
		"interruption to stop ms",
		(
			t.find((e) => e.type === "interrupted")!.at -
			t.find((e) => e.type === "interrupt")!.at
		).toFixed(1),
	);
});
test("losing the ownership stream stops PCM already scheduled on the device", async ({
	page,
}) => {
	await expect
		.poll(async () =>
			(await trace(page)).some((e) => e.type === "ack" && e.index === 0),
		)
		.toBe(true);
	await page.evaluate(() => window.voiceResponseFixture.pcm(1, "begin", 0));
	await expect(page.getByTestId("subtitle")).toHaveText("先行再生。");
	await page.evaluate(() => window.voiceResponseFixture.disconnect());
	await expect(page.getByTestId("subtitle")).toBeEmpty();
	expect(
		(await trace(page)).filter((e) => e.index === 1).map((e) => e.type),
	).toEqual(["begin", "started", "interrupted"]);
});
