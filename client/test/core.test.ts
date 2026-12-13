import { describe, expect, it, vi } from "vitest";
import { dialogueRunClient } from "../dialogue-run";
import {
	ApiError,
	createTransport,
	json,
	withQuery,
	type Transport,
} from "../transport";
import { contracts, newClient, stubFetch } from "./harness";
import { queuedRun as run } from "./run.fixture";

const t0 = "2026-10-10T00:00:00.000Z";

const message = {
	id: "m1",
	conversationId: "c1",
	role: "user",
	text: "hello",
	createdAt: t0,
	runId: null,
};
contracts("conversation client", [
	{
		name: "conversation",
		call: (c) => c.conversation("c/1"),
		method: "GET",
		path: "/api/conversations/c%2F1",
		response: { id: "c1", revision: 1, messages: [message] },
	},
]);

const submitInput = {
	requestId: "11111111-1111-4111-8111-111111111111",
	conversationId: "c1",
	text: "hi",
};

contracts("dialogue client", [
	{
		name: "runs",
		call: (c) => c.runs("c1"),
		method: "GET",
		path: "/api/conversations/c1/runs",
		response: [run],
	},
	{
		name: "submit",
		call: (c) => c.submit({ ...submitInput }),
		method: "POST",
		path: "/api/runs",
		body: submitInput,
		response: run,
	},
	{
		name: "run",
		call: (c) => c.run("r1"),
		method: "GET",
		path: "/api/runs/r1",
		response: run,
	},
	{
		name: "runErrorReport",
		call: (c) => c.runErrorReport("r/1"),
		method: "GET",
		path: "/api/runs/r%2F1/error-report",
		response: { runId: "r1", text: "# Eumenes エラーレポート" },
	},
	{
		name: "cancel",
		call: (c) => c.cancel("r1"),
		method: "POST",
		path: "/api/runs/r1/cancel",
		body: {},
		response: { ...run, status: "cancelled" },
	},
]);

describe("standalone dialogue run client", () => {
	it("submits, looks up and cancels a run through an injected transport", async () => {
		const signal = new AbortController().signal;
		const submitted = { ...run, id: "r/1", requestId: submitInput.requestId };
		const running = { ...submitted, status: "running", revision: 2 };
		const cancelled = { ...running, status: "cancelled", revision: 3 };
		const call = vi
			.fn<Transport["call"]>()
			.mockResolvedValueOnce(Response.json(submitted))
			.mockResolvedValueOnce(Response.json(running))
			.mockResolvedValueOnce(Response.json(cancelled));
		const client = dialogueRunClient({ identity: "http://localhost", call });
		expect(Object.keys(client).sort()).toEqual(["cancel", "run", "submit"]);
		await expect(client.submit({ ...submitInput }, signal)).resolves.toEqual(
			submitted,
		);
		await expect(client.run(submitted.id, signal)).resolves.toEqual(running);
		await expect(client.cancel(submitted.id)).resolves.toEqual(cancelled);
		expect(call.mock.calls).toEqual([
			[
				"/api/runs",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(submitInput),
					signal,
				},
			],
			["/api/runs/r%2F1", { signal }],
			[
				"/api/runs/r%2F1/cancel",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: "{}",
				},
			],
		]);
	});

	it("validates run responses and preserves authentication and HTTP errors", async () => {
		const client = dialogueRunClient(
			createTransport("http://localhost", "test-token"),
		);
		stubFetch(() => Response.json({ ...run, status: "unknown" }));
		await expect(client.run(run.id)).rejects.toMatchObject({
			name: "ZodError",
		});

		const body = { error: "queue_full", message: "The queue is full" };
		const seen = stubFetch(() =>
			Response.json(body, {
				status: 429,
				headers: { "X-Request-Id": "http-1" },
			}),
		);
		const error = await client
			.submit(submitInput)
			.catch((cause: unknown) => cause);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({
			status: 429,
			message: body.error,
			detail: body.message,
			requestId: "http-1",
			body,
		});
		expect(seen).toHaveLength(1);
		expect(seen[0]?.headers.authorization).toBe("Bearer test-token");
	});
});

const larmStatus = {
	service: "larm",
	phase: "ready" as const,
	larm: { state: "ready", capabilities: ["llm", "tts"] },
};
contracts("larm client", [
	{
		name: "status",
		call: (c) => c.status(),
		method: "GET",
		path: "/api/status",
		response: larmStatus,
	},
	{
		name: "connectLarm",
		call: (c) => c.connectLarm(),
		method: "POST",
		path: "/api/larm/connect",
		response: larmStatus,
	},
]);

const memoryItem = {
	id: "mem1",
	kind: "preference",
	semanticKey: "drink",
	text: "likes tea",
	polarity: "affirmed",
	status: "active",
	origin: "user",
	revision: 1,
	sourceMessageIds: ["m1"],
	validFromMs: null,
	validUntilMs: null,
	evidence: [],
	validity: null,
	capturedBy: "manual",
};
const decision = {
	id: 7,
	conversationId: "main",
	jobId: "j1",
	step: "curate-memory",
	createdAt: "2026-10-14T00:00:00.000Z",
	output: { remember: [] },
	results: [{ status: "applied" }],
	windowVersionBefore: 2,
	windowVersionAfter: 3,
	durationMs: 1200,
	outputTokens: 80,
	errorCode: null,
};
contracts("memory client", [
	{
		name: "memoryStatus",
		call: (c) => c.memoryStatus(),
		method: "GET",
		path: "/api/memory/status",
		response: { enabled: true, healthy: true },
	},
	{
		name: "setMemoryEnabled",
		call: (c) => c.setMemoryEnabled(false),
		method: "POST",
		path: "/api/memory/settings",
		body: { enabled: false },
		response: { enabled: false, healthy: true },
	},
	{
		name: "memoryItems",
		call: (c) => c.memoryItems(true),
		method: "GET",
		path: "/api/memory/items?all=1",
		response: { items: [memoryItem] },
		result: [memoryItem],
	},
	{
		name: "stewardDecisions",
		call: (c) => c.stewardDecisions("main/1", 20),
		method: "GET",
		path: "/api/steward/decisions?conversationId=main%2F1&limit=20",
		response: { items: [decision] },
		result: [decision],
	},
	{
		name: "stewardActivity",
		call: (c) => c.stewardActivity("main/1"),
		method: "GET",
		path: "/api/steward/activity?conversationId=main%2F1",
		response: {
			running: true,
			slots: ["reflect"],
			errors: [
				{
					slot: "world",
					step: "curate-world",
					code: "cloud_agent_billing_error",
					at: "2026-10-25T04:51:33.982Z",
				},
			],
		},
	},
	{
		name: "stewardErrorReport",
		call: (c) => c.stewardErrorReport("main/1"),
		method: "GET",
		path: "/api/steward/error-report?conversationId=main%2F1",
		response: { text: "# Eumenes エラーレポート（メモリー整理）" },
	},
]);

const attitudeStatus = {
	enabled: true,
	target: 300,
	successful: 2,
	unreviewed: 1,
	reviewed: 1,
	held: 0,
	skipped: 0,
	skip_reasons: {},
	pending: 0,
	failed: 0,
	storage_errors: 0,
	score_notice: "provisional",
};
const attitudeReport = {
	...attitudeStatus,
	contrasting_context_groups: [{ sample_ids: ["s1"], reviewed: 1 }],
	short_texts: 0,
	dominant_class_fraction: null,
	classes: { joy: 1 },
	rejections: {},
	coverage: { short: 0 },
	missing_classes: [],
	missing_coverage: [],
	differences: [],
	granularity: { answer: 1, chunk: 1 },
	splits: { train: 0, calibration: 0, eval: 0 },
	warnings: [],
};
const attitudeSample = {
	sample_id: "s1",
	conversation_id: "c1",
	revision: 0,
	primary_label: null,
	acceptable_labels: [],
	expression_transition: null,
	review_status: "unreviewed",
	correction_reason: null,
	template_group_id: "g1",
	template_group_confirmed: false,
	coverage_tags: [],
	current_chunk: "こんにちは",
	split: null,
};
contracts("attitude-dataset client", [
	{
		name: "attitudeStatus",
		call: (c) => c.attitudeStatus(),
		method: "GET",
		path: "/api/attitude-dataset/status",
		response: attitudeStatus,
	},
	{
		name: "attitudeStart",
		call: (c) => c.attitudeStart(),
		method: "POST",
		path: "/api/attitude-dataset/start",
		body: {},
		response: attitudeStatus,
	},
	{
		name: "attitudeStop",
		call: (c) => c.attitudeStop(),
		method: "POST",
		path: "/api/attitude-dataset/stop",
		body: {},
		response: attitudeStatus,
	},
	{
		name: "attitudeSamples",
		call: (c) => c.attitudeSamples(),
		method: "GET",
		path: "/api/attitude-dataset/samples",
		response: [
			{
				sample_id: "s1",
				review_status: "unreviewed",
				revision: 0,
				granularity: "chunk",
				chunk_order: 1,
			},
		],
	},
	{
		name: "attitudeSample",
		call: (c) => c.attitudeSample("s/1", true),
		method: "GET",
		path: "/api/attitude-dataset/samples/s%2F1?predictions=show",
		response: attitudeSample,
	},
	{
		name: "attitudeReview",
		call: (c) => c.attitudeReview("s1", { label: "ok" }),
		method: "POST",
		path: "/api/attitude-dataset/samples/s1/review",
		body: { label: "ok" },
		response: { sample_id: "s1", revision: 1, review_status: "reviewed" },
	},
	{
		name: "attitudeReport",
		call: (c) => c.attitudeReport(),
		method: "GET",
		path: "/api/attitude-dataset/report",
		response: attitudeReport,
	},
	{
		name: "attitudeSplit",
		call: (c) => c.attitudeSplit(),
		method: "POST",
		path: "/api/attitude-dataset/split",
		body: {},
		response: {
			counts: { train: 1, calibration: 0, eval: 0 },
			groups: 1,
			warning: null,
		},
	},
	{
		name: "attitudeExport",
		call: (c) => c.attitudeExport(),
		method: "GET",
		path: "/api/attitude-dataset/export",
		response: {
			jsonl: "",
			partitions: { train: "", calibration: "", eval: "" },
			report: attitudeReport,
			schema: { title: "sample" },
		},
	},
]);

const researchRun = {
	id: "rr1",
	requestId: "q1",
	jobId: "j1",
	operation: "lookup",
	status: "queued",
	createdAt: t0,
	finishedAt: null,
	errorCode: null,
	result: null,
	resultExpired: false,
};
contracts("web-research client", [
	{
		name: "submitResearch",
		call: (c) => c.submitResearch({ requestId: "q1", query: "bun" } as never),
		method: "POST",
		path: "/api/web-research/runs",
		body: { requestId: "q1", query: "bun" },
		response: researchRun,
	},
	{
		name: "researchRun",
		call: (c) => c.researchRun("rr/1"),
		method: "GET",
		path: "/api/web-research/runs/rr%2F1",
		response: researchRun,
	},
	{
		name: "cancelResearch",
		call: (c) => c.cancelResearch("rr1"),
		method: "POST",
		path: "/api/web-research/runs/rr1/cancel",
		body: {},
		response: researchRun,
	},
	{
		name: "researchCacheStatus",
		call: (c) => c.researchCacheStatus(),
		method: "GET",
		path: "/api/web-research/cache/status",
		response: {
			enabled: true,
			entries: 0,
			bytes: 0,
			generation: 1,
			lastSweepAt: null,
		},
	},
	{
		name: "clearResearchCache",
		call: (c) => c.clearResearchCache(),
		method: "POST",
		path: "/api/web-research/cache/clear",
		body: {},
		response: { cleared: true },
	},
]);

describe("transport", () => {
	it("falls back to the HTTP status when a failure body is not JSON", async () => {
		stubFetch(() => new Response("<html>", { status: 502 }));
		await expect(newClient().status()).rejects.toMatchObject({
			status: 502,
			message: "HTTP 502",
		});
	});
});

describe("withQuery", () => {
	it("returns the path unchanged when no parameter remains", () => {
		expect(withQuery("/api/x", {})).toBe("/api/x");
		expect(withQuery("/api/x", { a: undefined, b: null })).toBe("/api/x");
		expect(withQuery("/api/x", new URLSearchParams())).toBe("/api/x");
	});
	it("skips undefined and null, stringifies numbers and booleans, keeps empty strings", () => {
		expect(
			withQuery("/api/x", {
				a: 1,
				b: false,
				c: "",
				d: undefined,
				e: null,
				f: 0,
			}),
		).toBe("/api/x?a=1&b=false&c=&f=0");
	});
	it("encodes values and repeats the key of an array", () => {
		expect(withQuery("/api/x", { q: "a b&c/ü", id: ["1", 2] })).toBe(
			"/api/x?q=a+b%26c%2F%C3%BC&id=1&id=2",
		);
	});
	it("takes ready URLSearchParams as they are", () => {
		expect(withQuery("/api/x", new URLSearchParams({ a: "1" }))).toBe(
			"/api/x?a=1",
		);
	});
});

describe("json", () => {
	it("posts by default and takes another method", () => {
		expect(json({ a: 1 })).toEqual({
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: '{"a":1}',
		});
		expect(json({}, "PUT").method).toBe("PUT");
	});
});
