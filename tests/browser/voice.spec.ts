import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createFixture } from "./fixture";

const TOKEN = "fixture-api-token-0123456789abcdef";
const root = process.cwd();
const fixture = createFixture();
let dir: string;
let apiPort: number, webPort: number;
// Node has no Sec-Fetch-Site, so the Web server rightly refuses to authorize it:
// fixture-side API calls go straight to the backend with the explicit token.
const apiFetch = (input: string, init: RequestInit = {}) =>
	fetch(input.replace(`:${webPort}/`, `:${apiPort}/`), {
		...init,
		headers: { Authorization: `Bearer ${TOKEN}`, ...init.headers },
	});
test.beforeAll(async () => {
	dir = mkdtempSync(join(tmpdir(), "eumenes-browser-"));
	({ apiPort, webPort } = await fixture.startVoiceStack({
		dir,
		token: TOKEN,
	}));
});
// Preserve operational evidence before fixture teardown removes its temporary DB.
test.afterEach(async ({ page: _page }, testInfo) => {
	if (testInfo.status === testInfo.expectedStatus) return;
	const file = join(dir, "logs/api.jsonl");
	if (existsSync(file)) {
		const output = testInfo.outputPath("backend.jsonl");
		writeFileSync(output, readFileSync(file));
		await testInfo.attach("backend-log", {
			path: output,
			contentType: "application/x-ndjson",
		});
	}
});

test.afterAll(async () => {
	await fixture.stopAll();
	rmSync(dir, { recursive: true, force: true });
});
test.beforeEach(async ({ page }) => {
	// Business-flow tests exercise the supported WebGL fallback. The dedicated
	// rendering test creates its own browser with SwiftShader and checks pixels.
	// This avoids slow GPU initialization starving unrelated UI assertions.
	await page.addInitScript(() => {
		Object.defineProperty(window, "WebGL2RenderingContext", {
			value: undefined,
		});
	});
});
/**
 * A microphone that hears the sample voice in the given spans (ms after `startVoice` finds the page listening); a plain
 * tone is no speech to the detector. `triggerSpeech()` in the page says the sample once more, and `captureStartedAt` is
 * when the spans began.
 */
async function hearVoice(page: Page, spans: Array<[number, number]>) {
	await page.route("**/fixture-voice.wav", (route) =>
		route.fulfill({
			contentType: "audio/wav",
			body: readFileSync("tests/browser/fixtures/asr-utterance.wav"),
		}),
	);
	await page.addInitScript((spans) => {
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			configurable: true,
			value: async () => {
				const context = new AudioContext(),
					output = context.createMediaStreamDestination();
				const voice = await context.decodeAudioData(
					await (await fetch("/fixture-voice.wav")).arrayBuffer(),
				);
				// On the sound's own clock: a busy machine must not stretch a pause.
				const speak = (from = 0, to = voice.duration * 1000) => {
					const source = context.createBufferSource();
					source.buffer = voice;
					source.loop = true;
					source.connect(output);
					source.start(context.currentTime + from / 1000);
					source.stop(context.currentTime + to / 1000);
				};
				Reflect.set(window, "triggerSpeech", () => speak());
				Reflect.set(window, "beginSpeech", () => {
					Reflect.set(window, "captureStartedAt", performance.now());
					for (const [from, to] of spans) speak(from, to);
				});
				return output.stream;
			},
		});
	}, spans);
}
/** Turns the microphone on, and speaks once the page says that it listens. */
async function startVoice(page: Page) {
	await page.getByRole("button", { name: "音声を開始" }).click();
	await expect(page.locator(".composer-status")).toContainText(
		"話しかけてください",
		{ timeout: 20000 },
	);
	await page.evaluate(() =>
		(window as unknown as { beginSpeech: () => void }).beginSpeech(),
	);
}

test("the mobile composer stays usable and backgrounds can switch when the default 3D model cannot load", async ({
	page,
}) => {
	await page.route("**/avatars/maid.glb", (route) =>
		route.fulfill({ status: 404 }),
	);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`http://127.0.0.1:${webPort}`);
	const avatar = page.locator(".avatar-background");
	await expect(avatar).toHaveAttribute("data-avatar-state", "load-failed");
	await expect(avatar.locator(".avatar-unavailable")).toBeVisible();
	await expect(avatar.locator("canvas")).toHaveCount(0);
	const message = page.getByRole("textbox", { name: "メッセージ" });
	await message.fill("描画なしでも入力");
	await expect(
		page.getByRole("button", { name: "送信", exact: true }),
	).toBeEnabled();
	await expect(message).toHaveValue("描画なしでも入力");
	const composer = await page.locator(".chat-composer").boundingBox();
	expect(composer).not.toBeNull();
	expect(composer!.y + composer!.height).toBeLessThanOrEqual(844);

	const background = page.getByRole("combobox", { name: "会話の背景" });
	await background.click();
	await page.getByRole("option", { name: "Spatial" }).click();
	await expect(background).toContainText("Spatial");
	await expect(page.locator(".spatial-container")).toBeAttached();
	await expect(avatar).toHaveCount(0);
	await expect(message).toHaveValue("描画なしでも入力");

	await background.click();
	await page.getByRole("option", { name: "AIメイドさん（3D）" }).click();
	await expect(avatar).toHaveAttribute("data-avatar-state", "load-failed");
});
test("exported LARM token connects the UI and CLI without browser credentials", async ({
	page,
}) => {
	const browserAuthHeaders: Array<string | undefined> = [];
	page.on("request", (request) => {
		if (new URL(request.url()).pathname.startsWith("/api/"))
			browserAuthHeaders.push(request.headers().authorization);
	});
	const statusResponse = page.waitForResponse(
		(response) => new URL(response.url()).pathname === "/api/status",
	);
	await page.goto(`http://127.0.0.1:${webPort}/`);
	const response = await statusResponse;
	expect(response.status()).toBe(200);
	expect(await response.text()).not.toContain("fixture-control");
	await expect(page.getByRole("textbox", { name: "メッセージ" })).toBeVisible();
	await expect(page.locator('input[type="password"]')).toHaveCount(0);
	expect(browserAuthHeaders.length).toBeGreaterThan(0);
	expect(browserAuthHeaders.every((header) => header === undefined)).toBe(true);
	expect((await fetch(`http://127.0.0.1:${apiPort}/api/status`)).status).toBe(
		401,
	);
	const cli = spawnSync("bun", ["cli/index.ts", "status", "--json"], {
		cwd: root,
		encoding: "utf8",
		env: {
			...process.env,
			EUMENES_URL: `http://127.0.0.1:${apiPort}`,
			EUMENES_API_TOKEN: TOKEN,
			LARM_API_TOKEN: "fixture-control",
			LARM_CONTROL_TOKEN: "",
		},
	});
	expect(cli.status, cli.stderr).toBe(0);
	expect(JSON.parse(cli.stdout)).toHaveProperty("larm");
});

test("a backend outage does not poll snapshots and explicit reconnect reloads the views", async ({
	page,
}) => {
	let unavailable = true;
	const counts = new Map<string, number>();
	await page.route(`http://127.0.0.1:${webPort}/api/**`, async (route) => {
		const path = new URL(route.request().url()).pathname;
		// Restore the fixture only after the user's reconnect action reaches the API.
		// Background SSE retries must not remove the button before Playwright clicks it.
		if (path === "/api/larm/connect" && route.request().method() === "POST")
			unavailable = false;
		counts.set(path, (counts.get(path) ?? 0) + 1);
		if (unavailable)
			await route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({ error: "unavailable" }),
			});
		else await route.continue();
	});
	// Page timers run on a clock the test advances, so "nothing is polled" is checked
	// against every timer that would fire in the window instead of a real sleep.
	await page.clock.install();
	await page.goto(`http://127.0.0.1:${webPort}/`);
	await expect(
		page.getByRole("button", { name: "接続を再確認" }),
	).toBeVisible();
	await expect
		.poll(() => counts.get("/api/conversations/main/runs") ?? 0)
		.toBeGreaterThan(0);
	await expect(
		page.getByText("会話履歴を取得できませんでした。"),
	).toBeVisible();
	// StrictMode can mount twice; compare after initial errors have settled.
	await page.clock.runFor(100);
	const watched = [
		"/api/conversations/main/runs",
		"/api/conversations/main",
		"/api/status",
	];
	const initial = watched.map((path) => counts.get(path));
	await page.clock.runFor(2000);
	expect(watched.map((path) => counts.get(path))).toEqual(initial);
	await page.getByRole("button", { name: "接続を再確認" }).click();
	await expect(page.locator(".connection-health .health-state")).toHaveText(
		"接続済み",
	);
	await expect(page.getByRole("button", { name: "接続を再確認" })).toHaveCount(
		0,
	);
	await expect
		.poll(() => counts.get("/api/conversations/main") ?? 0)
		.toBeGreaterThan(initial[1] ?? 0);
});
test("text and browser audio complete through real services with fixture provider", async ({
	page,
}) => {
	const browserAuthHeaders: Array<string | undefined> = [];
	page.on("request", (request) => {
		if (new URL(request.url()).pathname.startsWith("/api/"))
			browserAuthHeaders.push(request.headers().authorization);
	});
	// The API still requires auth; only the local dev proxy supplies it.
	expect((await fetch(`http://127.0.0.1:${apiPort}/api/status`)).status).toBe(
		401,
	);
	await hearVoice(page, [[0, 2800]]);
	await page.goto(`http://127.0.0.1:${webPort}/`);
	await expect(page.getByRole("textbox", { name: "メッセージ" })).toBeVisible();
	await expect(page.locator('input[type="password"]')).toHaveCount(0);
	await page
		.getByRole("textbox", { name: "メッセージ" })
		.fill("以前の話を覚えていますか");
	await page.getByRole("button", { name: "送信" }).click();
	await expect(
		page.getByText("承知しました。先ほどの話を覚えています。").first(),
	).toBeVisible();
	expect(browserAuthHeaders.length).toBeGreaterThan(0);
	expect(browserAuthHeaders.every((header) => header === undefined)).toBe(true);
	const requestId = crypto.randomUUID();
	const cli = (args: string[]) =>
		spawnSync("bun", ["cli/index.ts", ...args], {
			cwd: root,
			encoding: "utf8",
			env: {
				...process.env,
				EUMENES_URL: `http://127.0.0.1:${apiPort}`,
				EUMENES_API_TOKEN: TOKEN,
				LARM_API_TOKEN: "fixture-control",
				LARM_CONTROL_TOKEN: "",
			},
		});
	const sent = cli([
		"send",
		"CLIからの挨拶",
		"--wait",
		"--json",
		"--request-id",
		requestId,
	]);
	expect(sent.status, sent.stderr).toBe(0);
	const sentRun = JSON.parse(sent.stdout);
	expect(sentRun.status).toBe("completed");
	const replay = cli([
		"send",
		"CLIからの挨拶",
		"--json",
		"--request-id",
		requestId,
	]);
	expect(replay.status, replay.stderr).toBe(0);
	expect(JSON.parse(replay.stdout).id).toBe(sentRun.id);
	const history = cli(["history", "main", "--json"]);
	expect(history.status, history.stderr).toBe(0);
	expect(JSON.parse(history.stdout).messages).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ text: "CLIからの挨拶" }),
		]),
	);
	await expect(
		page.locator(".messages").getByText("CLIからの挨拶"),
	).toBeVisible();
	// The browser reports what it has finished playing of each spoken turn.
	const played = new Set<string>();
	page.on("requestfinished", (request) => {
		const turn = /^\/api\/voice\/turns\/([^/]+)\/played$/.exec(
			new URL(request.url()).pathname,
		)?.[1];
		if (turn) played.add(turn);
	});
	await startVoice(page);
	try {
		await expect(page.getByRole("textbox", { name: "メッセージ" })).toHaveValue(
			"こんにちは",
			{
				timeout: 20000,
			},
		);
	} catch (error) {
		console.error(await page.locator("body").innerText());
		throw error;
	}
	await expect(
		page.locator(".messages").getByText("こんにちは", { exact: true }).first(),
	).toBeVisible({ timeout: 20000 });
	await expect.poll(() => played.size, { timeout: 20000 }).toBe(1);
	await page.evaluate(() =>
		(window as unknown as { triggerSpeech: () => void }).triggerSpeech(),
	);
	await expect(
		page.locator(".messages").getByText("こんにちは", { exact: true }),
	).toHaveCount(2, {
		timeout: 20000,
	});
	await expect.poll(() => played.size, { timeout: 20000 }).toBe(2);
	await page.getByRole("button", { name: "マイクを停止" }).click();
	// What was said is in the conversation; nothing of it waits to be sent again.
	await expect(page.getByRole("textbox", { name: "メッセージ" })).toHaveValue(
		"",
	);
	await expect(
		page.getByRole("button", { name: "送信", exact: true }),
	).toBeDisabled();
	await expect(page.getByRole("button", { name: "音声を開始" })).toBeEnabled();
});

test("idle views keep one SSE stream, and only the known checks repeat", async ({
	page,
}) => {
	const counts = new Map<string, number>();
	let activeStreams = 0,
		maxStreams = 0;
	const pendingStreams = new Set<unknown>();
	page.on("request", (request) => {
		const url = new URL(request.url());
		if (!url.pathname.startsWith("/api/")) return;
		counts.set(url.pathname, (counts.get(url.pathname) ?? 0) + 1);
		if (url.pathname === "/api/events") {
			pendingStreams.add(request);
			activeStreams++;
			maxStreams = Math.max(maxStreams, activeStreams);
		}
	});
	const end = (request: unknown) => {
		if (pendingStreams.delete(request)) activeStreams--;
	};
	page.on("requestfinished", end);
	page.on("requestfailed", end);
	await page.clock.install();
	await page.goto(`http://127.0.0.1:${webPort}/`);
	await expect(page.locator(".connection-health .health-state")).toHaveText(
		/^(接続済み|待機中)$/,
		{ timeout: 15000 },
	);
	await expect.poll(() => counts.get("/api/events") ?? 0).toBeGreaterThan(0);
	await page.clock.runFor(600);
	// Development StrictMode remounts once; the settled page must share one stream.
	maxStreams = activeStreams;
	// By design: the screen says that it is there, and drawings and video work asked for elsewhere are looked for.
	const repeating =
		/^\/api\/(inference\/screen\/.+|excalidraw\/operations|videos\/admission)$/;
	const settled = () =>
		Object.fromEntries([...counts].filter(([path]) => !repeating.test(path)));
	// The first reads, and a late change on a busy server, come in waves. Something that repeats would never leave
	// six seconds without a request.
	await expect
		.poll(
			async () => {
				const before = settled();
				await page.clock.runFor(6200);
				await page.waitForTimeout(500);
				const after = settled();
				return Object.keys(after).filter((p) => after[p] !== before[p]);
			},
			{ timeout: 40000 },
		)
		.toEqual([]);
	expect(activeStreams).toBe(1);
	expect(maxStreams).toBe(1);
	await page.goto("about:blank");
	await expect.poll(() => activeStreams).toBe(0);
});

test("failed notifications are visible while API works; returning to the page restores missed answers", async ({
	page,
}) => {
	let notificationsUnavailable = true;
	// Keep a known old snapshot during the simulated outage. Initial query
	// completion or focus from another browser must not reveal the new run early.
	const snapshot = await (
		await apiFetch(`http://127.0.0.1:${webPort}/api/conversations/main`)
	).text();
	await page.route(
		`http://127.0.0.1:${webPort}/api/conversations/main`,
		async (route) => {
			if (notificationsUnavailable)
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: snapshot,
				});
			else await route.continue();
		},
	);
	await page.route(`http://127.0.0.1:${webPort}/api/events`, async (route) => {
		if (notificationsUnavailable)
			await route.fulfill({
				status: 404,
				contentType: "application/json",
				body: JSON.stringify({ error: "not_found" }),
			});
		else await route.continue();
	});
	await page.goto(`http://127.0.0.1:${webPort}/`);
	await expect(
		page.getByText(
			"更新情報に接続できません。文字起こしや回答の表示が遅れる場合があります。",
			{ exact: true },
		),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: "接続を再確認", exact: true }),
	).toBeVisible();
	const prompt = "画面を戻した時の通知復旧を確認";
	const accepted = await apiFetch(`http://127.0.0.1:${webPort}/api/runs`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: prompt,
		}),
	});
	expect(accepted.status).toBe(202);
	const run = (await accepted.json()) as { id: string };
	await expect
		.poll(
			async () =>
				(
					(await (
						await apiFetch(`http://127.0.0.1:${webPort}/api/runs/${run.id}`)
					).json()) as { status: string }
				).status,
		)
		.toBe("completed");
	await expect(
		page.locator(".messages").getByText(prompt, { exact: true }),
	).toHaveCount(0);
	notificationsUnavailable = false;
	await page.evaluate(() => {
		window.dispatchEvent(new Event("focus"));
		document.dispatchEvent(new Event("visibilitychange"));
	});
	await expect(
		page.locator(".messages").getByText(prompt, { exact: true }),
	).toBeVisible();
	await expect(
		page.getByText(
			"更新情報に接続できません。文字起こしや回答の表示が遅れる場合があります。",
			{ exact: true },
		),
	).toHaveCount(0);
});

test("words show while they are spoken; typing takes the input over and sends nothing by itself", async ({
	page,
}) => {
	const sent: string[] = [];
	page.on("request", (request) => {
		const { pathname } = new URL(request.url());
		if (
			request.method() === "POST" &&
			/^\/api\/(runs|voice\/turns\/[^/]+\/commit)$/.test(pathname)
		)
			sent.push(pathname);
	});
	await hearVoice(page, [[0, 8000]]);
	const input = page.getByRole("textbox", { name: "メッセージ" });
	const send = page.getByRole("button", { name: "送信", exact: true });
	await page.goto(`http://127.0.0.1:${webPort}/#conversation`);
	await startVoice(page);
	await expect(input).toHaveValue("こんにちは", { timeout: 10000 });
	await expect(page.getByText("認識: こんにちは")).toHaveCount(0);
	// What is still being spoken is sent by itself, not by hand.
	await expect(send).toBeDisabled();
	expect(sent).toEqual([]);
	// An edit takes the input over: the microphone lets go, and late words do not overwrite it.
	await input.fill("手入力の修正");
	await expect(
		page.getByRole("button", { name: "音声を開始", exact: true }),
	).toBeVisible();
	await expect(send).toBeEnabled();
	await page.waitForTimeout(3000);
	await expect(input).toHaveValue("手入力の修正");
	expect(sent).toEqual([]);
});

test("answer emotions sit beside Eumenes, neutral and legacy motions stay hidden, and reload preserves them", async ({
	page,
}) => {
	const url = `http://127.0.0.1:${webPort}`;
	await page.route("**/api/conversations/main", (route) =>
		route.fulfill({
			json: {
				id: "main",
				revision: 1,
				messages: [
					{
						id: "u1",
						conversationId: "main",
						role: "user",
						text: "良い知らせがありました。",
						createdAt: "2026-10-09T00:00:00Z",
						runId: "r1",
					},
					{
						id: "a1",
						conversationId: "main",
						role: "assistant",
						text: "よかったですね。\n\n一緒に喜べてうれしいです。",
						createdAt: "2026-10-09T00:00:01Z",
						runId: "r1",
						delivery: {
							id: "00000000-0000-4000-8000-000000000001",
							version: 2,
							emotion: "joy",
							emotionConfidence: 0.9,
							confidence: 0.9,
							source: "system-one",
							motion: "joyful",
							tone: "bright",
							latencyMs: 100,
						},
					},
					{
						id: "a2",
						conversationId: "main",
						role: "assistant",
						text: "それは素敵な由来ですね。",
						createdAt: "2026-10-09T00:00:02Z",
						runId: "r2",
						delivery: {
							id: "00000000-0000-4000-8000-000000000002",
							version: 2,
							emotion: "warmth",
							emotionConfidence: 0.8,
							confidence: 0.8,
							source: "system-one",
							motion: "agreeing",
							tone: "bright",
							latencyMs: 70,
						},
					},
					{
						id: "a3",
						conversationId: "main",
						role: "assistant",
						text: "一時間は3600秒です。",
						createdAt: "2026-10-09T00:00:03Z",
						runId: "r3",
						avatarMotion: "sleepy",
						delivery: {
							id: "00000000-0000-4000-8000-000000000003",
							version: 2,
							emotion: "none",
							emotionConfidence: 0,
							confidence: 0,
							source: "fallback",
							motion: "neutral",
							tone: "natural",
							latencyMs: 0,
							reason: "not-expressive",
						},
					},
				],
			},
		}),
	);
	await page.emulateMedia({ colorScheme: "dark" });
	await page.setViewportSize({ width: 1100, height: 800 });
	await page.goto(`${url}/#conversation`);
	const emoji = page.getByRole("img", { name: "喜び" });
	await expect(emoji).toHaveText("😊");
	await expect(page.locator(".message-author").nth(1)).toHaveText("Eumenes😊");
	await expect(page.locator(".markdown-content").first()).toHaveText(
		"よかったですね。一緒に喜べてうれしいです。",
	);
	await expect(page.locator(".message-user [role=img]")).toHaveCount(0);
	await expect(page.getByRole("img", { name: "親しみ" })).toHaveText("🙂");
	await expect(page.locator(".message-author").last()).toHaveText("Eumenes");
	await expect(page.getByRole("img", { name: "眠い" })).toHaveCount(0);
	await page.reload();
	await expect(emoji).toBeVisible();
	await page.screenshot({
		path: "verification-reports/context-emotion-emoji-fixture.png",
	});
});

test("a long question with a one-second pause is sent once after final silence", async ({
	page,
}) => {
	const sent: string[] = [];
	page.on("request", (request) => {
		if (
			request.method() === "POST" &&
			/^\/api\/voice\/turns\/[^/]+\/commit$/.test(
				new URL(request.url()).pathname,
			)
		)
			sent.push(request.url());
	});
	await hearVoice(page, [
		[0, 4000],
		[5000, 12000],
	]);
	await page.goto(`http://127.0.0.1:${webPort}/#conversation`);
	await startVoice(page);
	await page.waitForFunction(() => {
		const started = Reflect.get(window, "captureStartedAt");
		return typeof started === "number" && performance.now() - started >= 11000;
	});
	expect(sent).toEqual([]);
	await expect.poll(() => sent.length, { timeout: 5000 }).toBe(1);
	await expect(
		page.locator(".messages").getByText("こんにちは", { exact: true }).last(),
	).toBeVisible({ timeout: 20000 });
	await page.getByRole("button", { name: "マイクを停止" }).click();
	expect(sent).toHaveLength(1);
});
