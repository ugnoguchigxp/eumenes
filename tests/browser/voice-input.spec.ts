import { mkdtempSync, rmSync, readFileSync, cpSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createClient } from "../../client";
import { createFixture } from "./fixture";

test.use({
	launchOptions: { args: ["--mute-audio"] },
	screenshot: "only-on-failure",
});
const fixture = createFixture();
const token = "fixture-api-token-0123456789abcdef";
let dir: string, apiPort: number, webPort: number, larmPort: number;
test.beforeAll(async () => {
	dir = mkdtempSync(join(tmpdir(), "eumenes-input-browser-"));
	({ apiPort, webPort, larmPort } = await fixture.startVoiceStack({
		dir,
		token,
	}));
	const client = createClient(`http://127.0.0.1:${apiPort}`, token);
	const settings = await client.settings();
	settings.voice.silenceMs = 1400;
	await client.applySettings({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
});
test.afterAll(async () => {
	await fixture.stopAll();
	const logs = join(dir, "logs");
	if (existsSync(logs))
		cpSync(logs, test.info().outputPath("logs"), { recursive: true });
	rmSync(dir, { recursive: true, force: true });
});

test("fragments spoken again before their transcript is sent create one conversation request and one answer", async ({
	page,
}) => {
	const fragments = [
		"明日の予定を。",
		"いえ、来週の予定を。",
		"教えてください。",
	];
	await fetch(`http://127.0.0.1:${larmPort}/fixture/voice-inputs`, {
		method: "POST",
		headers: {
			Authorization: "Bearer fixture-control",
			"Content-Type": "application/json",
		},
		// The speaker resumes while each earlier fragment is still being transcribed.
		body: JSON.stringify(
			fragments.map((text, i) => ({
				text,
				preview: i === 1 ? "いえ、来週" : undefined,
				delayMs: i < 2 ? 2000 : 0,
			})),
		),
	});
	await page.route("**/fixture-input.wav", (route) =>
		route.fulfill({
			contentType: "audio/wav",
			body: readFileSync("tests/browser/fixtures/asr-utterance.wav"),
		}),
	);
	await page.addInitScript(() => {
		Object.defineProperty(window, "WebGL2RenderingContext", {
			value: undefined,
		});
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			configurable: true,
			value: async () => {
				const context = new AudioContext(),
					output = context.createMediaStreamDestination();
				const buffer = await context.decodeAudioData(
					await (await fetch("/fixture-input.wav")).arrayBuffer(),
				);
				Reflect.set(window, "triggerSpeech", async () => {
					await context.resume();
					if (context.state !== "running")
						throw new Error("fixture_audio_not_running");
					const source = context.createBufferSource();
					source.buffer = buffer;
					source.loop = true;
					source.connect(output);
					source.start();
					Reflect.set(window, "finishSpeech", () => source.stop());
				});
				return output.stream;
			},
		});
	});
	const starts: string[] = [],
		wavUploads: string[] = [];
	const ids: string[] = [],
		commits: string[] = [];
	page.on("request", (request) => {
		if (request.method() !== "POST") return;
		const path = new URL(request.url()).pathname;
		if (path === "/api/voice/turns")
			wavUploads.push(request.headers()["x-utterance-id"]!);
		if (path === "/api/voice/captures")
			starts.push(request.postDataJSON().utteranceId);
		if (path === "/api/voice/captures/end")
			ids.push(new URL(request.url()).searchParams.get("utteranceId")!);
		if (path.endsWith("/commit")) commits.push(path);
	});
	const getTurn = async (id: string) =>
		(
			await fetch(`http://127.0.0.1:${apiPort}/api/voice/turns/${id}`, {
				headers: { Authorization: `Bearer ${token}` },
			})
		).json();
	await page.goto(`http://127.0.0.1:${webPort}/`);
	await page.getByRole("button", { name: "音声を開始" }).click();
	await page.waitForFunction(
		() => typeof Reflect.get(window, "triggerSpeech") === "function",
	);
	await expect(page.locator(".composer-status")).toContainText(
		"話しかけてください",
	);
	for (let i = 0; i < 3; i++) {
		await page.evaluate(() => Reflect.get(window, "triggerSpeech")());
		await expect(page.locator(".composer-status")).toContainText("聞き取り中");
		if (i === 0) {
			await expect(
				page.getByRole("textbox", { name: "メッセージ" }),
			).toHaveValue(fragments[0]!);
			await page.evaluate(() => Reflect.get(window, "finishSpeech")());
			await page.waitForTimeout(450);
			await page.evaluate(() => Reflect.get(window, "triggerSpeech")());
			await expect.poll(() => starts.length).toBe(1);
		}
		expect(ids).toHaveLength(i);
		// Nothing is sent while the speaker is still talking.
		expect(commits).toHaveLength(0);
		await page.evaluate(() => Reflect.get(window, "finishSpeech")());
		await expect.poll(() => ids.length).toBe(i + 1);
		// The final, undelayed result may already be committed when its upload settles.
		if (i < 2) expect(commits).toHaveLength(0);
	}
	try {
		await expect.poll(() => commits.length).toBe(1);
	} catch (error) {
		console.log(
			"input status",
			await page.locator(".composer-status").innerText(),
		);
		for (const id of ids) {
			const turn = await getTurn(id);
			console.log({
				id,
				status: turn.status,
				error: turn.error,
				revision: turn.revision,
			});
		}
		throw error;
	}
	await expect(page.locator(".messages .message-user")).toHaveCount(1);
	await expect(page.locator(".messages .message-user")).toContainText(
		fragments.join("\n"),
	);
	await expect(page.locator(".messages .message-assistant")).toHaveCount(1);
	await expect(page.locator(".messages .message-assistant")).toContainText(
		"承知しました。先ほどの話を覚えています。",
	);
	expect((await getTurn(ids[0]!)).status).toBe("merged");
	expect((await getTurn(ids[1]!)).status).toBe("merged");
	await expect
		.poll(async () => (await getTurn(ids[2]!)).status, { timeout: 15000 })
		.toBe("played");
	const observations = await (
		await fetch(`http://127.0.0.1:${larmPort}/fixture/observations`, {
			headers: { Authorization: "Bearer fixture-control" },
		})
	).json();
	expect(observations.asrInputs).toHaveLength(3);
	expect(
		observations.ttsParameters.map((p: { transport: string }) => p.transport),
	).toEqual(["websocket", "websocket"]);
	expect(starts).toEqual(ids);
	expect(wavUploads).toEqual([]);
	for (const item of observations.asrInputs)
		expect(item).toMatchObject({
			rate: 16000,
			transport: "websocket",
			end: "finish",
		});
	// A manual edit during the next recognition cancels it before end or commit.
	await page.evaluate(() => Reflect.get(window, "triggerSpeech")());
	const draft = page.getByRole("textbox", { name: "メッセージ" });
	await expect(draft).toHaveValue("こんにちは");
	await draft.fill("手入力を優先します");
	await expect
		.poll(async () => (await getTurn(starts[3]!)).status)
		.toBe("cancelled");
	await expect(draft).toHaveValue("手入力を優先します");
	expect(ids).toHaveLength(3);
	expect(commits).toHaveLength(1);
	expect(wavUploads).toEqual([]);
	// The isolated backend writes DEBUG too. Assert both the default level and retained diagnostics.
	const logs = () =>
		readFileSync(join(dir, "logs/api.jsonl"), "utf8")
			.split("\n")
			.slice(0, -1)
			.map((l) => JSON.parse(l));
	await expect
		.poll(() => logs().filter((r) => r.event === "voice.turn_summary").length)
		.toBe(2);
	const records = logs();
	const voiceInfo = records.filter(
		(r) =>
			r.level === "info" &&
			(starts.includes(r.utteranceId) ||
				r.component === "voice-dialogue" ||
				r.route?.startsWith("/api/voice/")),
	);
	expect(voiceInfo.map((r) => r.event)).toEqual([
		"voice.turn_summary",
		"voice.turn_summary",
	]);
	expect(voiceInfo[0]).toMatchObject({
		utteranceId: ids[2],
		status: "played",
		mode: "stream",
		count: 2,
		playedCount: 2,
		runId: expect.any(String),
		playbackMs: expect.any(Number),
	});
	expect(voiceInfo[0].playbackMs).toBeGreaterThan(0);
	expect(voiceInfo[1]).toMatchObject({
		utteranceId: starts[3],
		status: "cancelled",
		reason: "cancel_requested",
	});
	expect(
		records.filter(
			(r) =>
				r.level === "debug" &&
				r.route === "/api/voice/captures/audio" &&
				r.status === 204,
		).length,
	).toBeGreaterThan(3);
	expect(
		records.filter(
			(r) =>
				r.level === "debug" && r.event === "voice.playback_report_accepted",
		),
	).toHaveLength(2);
});
