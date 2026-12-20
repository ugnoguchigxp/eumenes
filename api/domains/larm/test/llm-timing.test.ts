import { afterEach, expect, spyOn, test } from "bun:test";
import { configureLogging, getLogger } from "../../../infrastructure/logger";
import { chatRequest } from "../service/chat-request";
import { fitContext } from "../service/context";
import { startLlmTiming } from "../service/llm-timing";

const window = {
	maxTokens: 4000,
	outputReserveTokens: 100,
	safetyMarginTokens: 100,
};
const messages = [
	{ role: "system" as const, content: "secret-policy" },
	{ role: "user" as const, content: "secret-question" },
];
const encoded = (value: unknown) =>
	new TextEncoder().encode(JSON.stringify(value)).length;

function capture() {
	const lines: Array<Record<string, unknown>> = [];
	configureLogging({
		level: "debug",
		destination: { write: (line) => void lines.push(JSON.parse(line)) },
	});
	return lines;
}
const timings = (lines: Array<Record<string, unknown>>) =>
	lines.filter((line) => line.event === "larm.llm_timing");
const sse = (...frames: string[]) =>
	new Response(frames.map((frame) => `data: ${frame}\n\n`).join(""), {
		headers: { "content-type": "text/event-stream" },
	});

afterEach(() => configureLogging({ level: "silent" }));

for (const stream of [false, true])
	test(`provider timings are numeric-only diagnostics (${stream ? "SSE" : "JSON"})`, async () => {
		const lines = capture();
		const timing = startLlmTiming(
			"SAAA",
			messages,
			window,
			undefined,
			stream ? () => {} : undefined,
		);
		const frame = JSON.stringify({
			choices: [
				{
					[stream ? "delta" : "message"]: { content: "private-answer" },
					finish_reason: "stop",
				},
			],
			timings: {
				prompt_ms: 123.5,
				predicted_ms: 45,
				prompt_n: 99,
				cache_n: 0,
				predicted_n: 3,
				prompt: "private-input",
				credential: "private-token",
			},
		});
		const response = stream
			? sse(frame, "[DONE]")
			: new Response(frame, {
					headers: { "content-type": "application/json" },
				});
		expect(
			(await timing.read(response, new AbortController().signal)).text,
		).toBe("private-answer");
		expect(timings(lines)[0]).toMatchObject({
			outcome: "ok",
			providerPromptMs: 123.5,
			providerDecodeMs: 45,
			providerPromptTokens: 99,
			providerCachedTokens: 0,
			providerOutputTokens: 3,
		});
		for (const secret of [
			"private-answer",
			"private-input",
			"private-token",
			"secret-policy",
			"secret-question",
		])
			expect(JSON.stringify(lines)).not.toContain(secret);
	});

test("invalid optional provider timings are omitted without changing the answer", async () => {
	const lines = capture();
	const timing = startLlmTiming("SAAA", messages, window, undefined, undefined);
	const response = new Response(
		'{"choices":[{"message":{"content":"ok"}}],"timings":{"prompt_ms":"12","predicted_ms":-1,"prompt_n":null,"cache_n":1e999,"predicted_n":{"secret":"private-token"}}}',
	);
	expect((await timing.read(response, new AbortController().signal)).text).toBe(
		"ok",
	);
	for (const field of [
		"providerPromptMs",
		"providerDecodeMs",
		"providerPromptTokens",
		"providerCachedTokens",
		"providerOutputTokens",
	])
		expect(timings(lines)[0]?.[field]).toBeUndefined();
	expect(JSON.stringify(lines)).not.toContain("private-token");
});

test("invalid usage counters cannot bypass the reader's safe diagnostics", async () => {
	const lines = capture();
	const timing = startLlmTiming(
		"fixture",
		messages,
		window,
		undefined,
		undefined,
	);
	await timing.read(
		Response.json({
			choices: [{ message: { content: "ok" } }],
			usage: {
				prompt_tokens: -1,
				completion_tokens: "private-count",
				prompt_tokens_details: { cached_tokens: -2 },
			},
		}),
		new AbortController().signal,
	);
	const [entry] = timings(lines);
	for (const key of ["promptTokens", "completionTokens", "cachedTokens"])
		expect(entry?.[key]).toBeUndefined();
	expect(JSON.stringify(lines)).not.toContain("private-count");
});

test("the fit check reports the byte size of the returned messages without extra serialization", () => {
	const stringify = spyOn(JSON, "stringify");
	let fitted: ReturnType<typeof fitContext>;
	let serialized: number;
	try {
		fitted = fitContext(messages, window);
		serialized = stringify.mock.calls.filter(([value]) =>
			Array.isArray(value),
		).length;
	} finally {
		stringify.mockRestore();
	}
	// Nothing was dropped: the messages are serialized exactly once.
	expect(serialized).toBe(1);
	expect(fitted.bytes).toBe(encoded(fitted.messages));
	const long = [
		messages[0]!,
		...Array.from({ length: 8 }, (_, i) => ({
			role: i % 2 ? ("assistant" as const) : ("user" as const),
			content: `turn${i}-${"x".repeat(2000)}`,
		})),
		messages[1]!,
	];
	const trimmed = fitContext(long, window);
	expect(trimmed.messages.length).toBeLessThan(long.length);
	expect(trimmed.bytes).toBe(encoded(trimmed.messages));
});

test("the timing log reuses the fit estimate instead of serializing the messages again", async () => {
	const lines = capture();
	const stringify = spyOn(JSON, "stringify");
	let timing: ReturnType<typeof startLlmTiming>;
	try {
		timing = startLlmTiming("SAAA", messages, window, undefined, undefined);
		expect(
			stringify.mock.calls.filter(([value]) => Array.isArray(value)),
		).toHaveLength(1);
	} finally {
		stringify.mockRestore();
	}
	await timing.read(
		sse('{"choices":[{"delta":{"content":"ok"}}]}', "[DONE]"),
		new AbortController().signal,
	);
	const [entry] = timings(lines);
	expect(entry?.requestBytes).toBe(encoded(timing.selected));
	expect(entry?.outcome).toBe("ok");
});

test("a failed read logs outcome=error with known timings, usage only when present, and no text", async () => {
	const lines = capture();
	const timing = startLlmTiming("SAAA", messages, window, undefined, () => {});
	const failure = await timing
		.read(
			sse(
				'{"choices":[{"delta":{"content":"secret-answer"}}]}',
				'{"usage":{"prompt_tokens":9}}',
			),
			new AbortController().signal,
		)
		.catch((error) => error);
	expect((failure as Error).message).toBe("chat_stream_incomplete");
	const entries = timings(lines);
	expect(entries).toHaveLength(1);
	expect(entries[0]).toMatchObject({
		level: "warn",
		outcome: "error",
		profile: "main",
		promptTokens: 9,
		streamFailure: "missing_end",
		streamDone: 0,
		droppedMessages: 0,
		requestBytes: encoded(timing.selected),
	});
	expect(entries[0]?.totalMs).toBeGreaterThanOrEqual(0);
	expect(entries[0]?.ttftMs).toBeGreaterThanOrEqual(0);
	expect(entries[0]?.completionTokens).toBeUndefined();
	timing.failed(new AbortController().signal);
	expect(timings(lines)).toHaveLength(1);
	for (const text of ["secret-answer", "secret-policy", "secret-question"])
		expect(JSON.stringify(lines)).not.toContain(text);
});

test("a stop after reasoning alone logs empty_output with the reasoning's length, never its text", async () => {
	const lines = capture();
	const timing = startLlmTiming("SAAA", messages, window, undefined, () => {});
	const failure = await timing
		.read(
			sse(
				'{"choices":[{"delta":{"reasoning_content":"secret-thought"}}]}',
				'{"choices":[{"delta":{"content":" "},"finish_reason":"stop"}]}',
				"[DONE]",
			),
			new AbortController().signal,
		)
		.catch((error) => error);
	expect((failure as Error).message).toBe("chat_output_empty");
	expect(timings(lines)[0]).toMatchObject({
		outcome: "error",
		finishReason: "stop",
		streamFailure: "empty_output",
		reasoningChars: "secret-thought".length,
	});
	expect(JSON.stringify(lines)).not.toContain("secret-thought");
});

test("a failure before any response is logged once; abort is distinguished from error", async () => {
	const lines = capture();
	const failed = startLlmTiming("SAAA", messages, window, undefined, undefined);
	failed.failed(new AbortController().signal);
	const controller = new AbortController();
	controller.abort(new Error("cancelled"));
	const aborted = startLlmTiming(
		"SAAA",
		messages,
		window,
		undefined,
		undefined,
	);
	aborted.failed(controller.signal);
	aborted.failed(controller.signal);
	const entries = timings(lines);
	expect(entries.map((entry) => entry.outcome)).toEqual(["error", "aborted"]);
	for (const entry of entries) {
		expect(entry.totalMs).toBeGreaterThanOrEqual(0);
		expect(entry.requestBytes).toBeGreaterThan(0);
		expect(entry.ttftMs).toBeUndefined();
	}
	expect(entries[1]?.level).toBe("info");
});

test("an abort while streaming logs outcome=aborted and rethrows the original error", async () => {
	const lines = capture();
	const controller = new AbortController();
	const reason = new Error("cancelled");
	const timing = startLlmTiming("SAAA", messages, window, undefined, () => {});
	const body = new ReadableStream<Uint8Array>({
		start(stream) {
			stream.enqueue(
				new TextEncoder().encode(
					'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
				),
			);
			queueMicrotask(() => controller.abort(reason));
		},
	});
	const thrown = await timing
		.read(
			new Response(body, { headers: { "content-type": "text/event-stream" } }),
			controller.signal,
		)
		.catch((error) => error);
	expect(thrown).toBe(reason);
	expect(timings(lines)[0]).toMatchObject({ outcome: "aborted" });
});

test("a logging failure never replaces the inference result or error", async () => {
	capture();
	const logger = getLogger("larm");
	const warn = spyOn(logger, "warn").mockImplementation(() => {
		throw new Error("log_broken");
	});
	const info = spyOn(logger, "info").mockImplementation(() => {
		throw new Error("log_broken");
	});
	try {
		const ok = startLlmTiming("SAAA", messages, window, undefined, undefined);
		expect(
			(
				await ok.read(
					sse('{"choices":[{"delta":{"content":"fine"}}]}', "[DONE]"),
					new AbortController().signal,
				)
			).text,
		).toBe("fine");
		const bad = startLlmTiming("SAAA", messages, window, undefined, undefined);
		const error = await bad
			.read(sse("[DONE]"), new AbortController().signal)
			.catch((e) => e);
		expect((error as Error).message).toBe("chat_output_empty");
	} finally {
		warn.mockRestore();
		info.mockRestore();
	}
});

test("monotonic TTFT separates pre-send preparation and first nonempty content", async () => {
	const lines = capture();
	let clock = 100;
	const now = spyOn(performance, "now").mockImplementation(() => clock);
	try {
		const timing = startLlmTiming(
			"SAAA",
			messages,
			window,
			undefined,
			() => {},
		);
		clock = 400;
		timing.sent();
		clock = 450;
		await timing.read(
			sse(
				'{"choices":[{"delta":{"content":""}}]}',
				'{"choices":[{"delta":{"content":"answer"}}]}',
				"[DONE]",
			),
			new AbortController().signal,
		);
		expect(timings(lines)[0]).toMatchObject({
			ttftMs: 350,
			providerTtftMs: 50,
			totalMs: 350,
		});
		expect(
			lines.filter((entry) => entry.event === "performance.stage"),
		).toMatchObject([
			{ component: "larm", phase: "context_fit", durationMs: 0, outcome: "ok" },
		]);
	} finally {
		now.mockRestore();
	}
});

test("an exact request is fitted by dropping the oldest history it was told about, and the timing reports the drop", () => {
	const list = [
		{ role: "system" as const, content: "policy" },
		...Array.from({ length: 6 }, (_, i) => ({
			role: i % 2 ? ("assistant" as const) : ("user" as const),
			content: `turn${i}-${"x".repeat(4000)}`,
		})),
		{ role: "user" as const, content: "request" },
	];
	const timing = startLlmTiming(
		"profile",
		list,
		{ maxTokens: 3000, outputReserveTokens: 100, safetyMarginTokens: 100 },
		{
			contextPolicy: "exact",
			history: { instructionCount: 1, historyCount: 6 },
		},
		undefined,
	);
	expect(timing.selected.length).toBeLessThan(list.length);
	expect(timing.selected[0]).toEqual(list[0]!);
	expect(timing.selected.at(-1)).toEqual(list.at(-1)!);
	expect(timing.selected.map((m) => m.content)).not.toContain(list[1]!.content);
	// Without the history position nothing is dropped, and nothing fails.
	const whole = startLlmTiming(
		"profile",
		list,
		{ maxTokens: 3000, outputReserveTokens: 100, safetyMarginTokens: 100 },
		{ contextPolicy: "exact" },
		undefined,
	);
	expect(whole.selected).toEqual(list);
});

test("the timing names the output bound sent, and what the call asked for when the claim's reserve cut it", async () => {
	const lines = capture();
	const finished = JSON.stringify({
		choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
	});
	for (const maxOutputTokens of [24_576, 80]) {
		const timing = startLlmTiming(
			"SAAA",
			messages,
			window,
			{
				maxOutputTokens,
			},
			undefined,
		);
		await timing.read(
			new Response(finished, {
				headers: { "content-type": "application/json" },
			}),
			new AbortController().signal,
		);
	}
	const [cut, within] = timings(lines);
	expect(cut).toMatchObject({ maxTokens: 100, requestedMaxTokens: 24_576 });
	expect(within).toMatchObject({ maxTokens: 80 });
	expect(within).not.toHaveProperty("requestedMaxTokens");
});

test("remaining-context timing reports the requested limit without calling the reservation a cap", async () => {
	const lines = capture();
	const timing = startLlmTiming(
		"fixture",
		messages,
		{
			...window,
			maxTokens: 200000,
			outputReserveTokens: 4096,
			outputLimit: "remaining-context",
		},
		{ maxOutputTokens: 11200 },
		undefined,
	);
	await timing.read(
		Response.json({
			choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
		}),
		new AbortController().signal,
	);
	expect(timings(lines)[0]).toMatchObject({ maxTokens: 11200 });
	expect(timings(lines)[0]).not.toHaveProperty("requestedMaxTokens");
});

test("legacy input estimation reserves the requested output under remaining-context", () => {
	const list = [
		{ role: "system" as const, content: "policy" },
		{ role: "user" as const, content: "old".repeat(1000) },
		{ role: "assistant" as const, content: "reply".repeat(600) },
		{ role: "user" as const, content: "question" },
	];
	const timing = startLlmTiming(
		"fixture",
		list,
		{ ...window, outputLimit: "remaining-context" },
		{ maxOutputTokens: 3000 },
		undefined,
	);
	expect(timing.selected).toEqual([list[0]!, list.at(-1)!]);
});

test("reasoning counts as generation; headers, role and keepalives do not", async () => {
	const events: string[] = [];
	expect(
		chatRequest(
			{ model: "fixture", contextWindow: { outputReserveTokens: 4096 } },
			messages,
			true,
			{ maxOutputTokens: 1200 },
		).max_tokens,
	).toBe(1200);
	const timing = startLlmTiming(
		"fixture",
		messages,
		window,
		{ onGeneration: (event) => events.push(event) },
		() => {},
	);
	const frame = (delta: Record<string, string>, finish_reason?: string) =>
		JSON.stringify({ choices: [{ delta, finish_reason }] });
	await expect(
		timing.read(
			sse(
				frame({ role: "assistant" }),
				frame({ reasoning_content: "..." }),
				frame({ content: "{" }, "length"),
				"[DONE]",
			),
			new AbortController().signal,
		),
	).rejects.toThrow("chat_stream_incomplete");
	expect(events).toEqual(["started", "output_limit"]);
	const noOutput = startLlmTiming(
		"fixture",
		messages,
		window,
		{ onGeneration: (event) => events.push(event) },
		() => {},
	);
	await expect(
		noOutput.read(
			sse(frame({ role: "assistant" })),
			new AbortController().signal,
		),
	).rejects.toThrow();
	expect(events).toEqual(["started", "output_limit"]);
});
