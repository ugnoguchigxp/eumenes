import { expect } from "bun:test";

type Seen = { method: string; path: string; body: unknown };
/** Fixture backend that records every request and answers from `routes` by "METHOD /path". */
export function fixtureApi(
	routes: Record<string, (seen: Seen) => Response | Promise<Response>>,
) {
	const seen: Seen[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(req) {
			expect(req.headers.get("authorization")).toBe(
				"Bearer fixture-api-token-long-enough",
			);
			const url = new URL(req.url);
			const text = req.method === "GET" ? "" : await req.text();
			const entry: Seen = {
				method: req.method,
				path: url.pathname + url.search,
				body: text ? JSON.parse(text) : undefined,
			};
			seen.push(entry);
			const handler = routes[`${req.method} ${entry.path}`];
			return handler
				? handler(entry)
				: Response.json({ error: "not_found" }, { status: 404 });
		},
	});
	return {
		seen,
		url: `http://127.0.0.1:${server.port}`,
		stop: () => server.stop(true),
	};
}

/** A web research run as the API returns it. */
export const webRun = (over: Record<string, unknown>) => ({
	id: "fixture-run",
	requestId: "fixture-request",
	jobId: "fixture-job",
	operation: "lookup",
	status: "queued",
	createdAt: "2026-10-10T00:00:00.000Z",
	finishedAt: null,
	errorCode: null,
	result: null,
	resultExpired: false,
	...over,
});

export const TIMER_ID = "11111111-1111-4111-8111-111111111111";
export const OPERATION_ID = "22222222-2222-4222-8222-222222222222";
export const REQUEST_ID = "33333333-3333-4333-8333-333333333333";
export const NOW = "2026-10-10T00:00:00.000Z";
export const timerDto = (over: Record<string, unknown> = {}) => ({
	id: TIMER_ID,
	revision: 1,
	state: "active",
	label: "tea",
	durationSeconds: 60,
	startedAt: NOW,
	dueAt: "2026-10-10T00:01:00.000Z",
	cancelledAt: null,
	remainingSeconds: 60,
	conversationId: null,
	originRunId: null,
	originMessageId: null,
	errorCode: null,
	bodyExpired: false,
	...over,
});

export const memoryItem = (over: Record<string, unknown> = {}) => ({
	id: "mem-1",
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
	evidence: [{ messageId: "m1", quote: null }],
	validity: null,
	capturedBy: "request",
	...over,
});

export const stewardDecision = {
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

export const runBody = (over: Record<string, unknown> = {}) => ({
	id: "run-1",
	requestId: REQUEST_ID,
	conversationId: "main",
	utteranceId: null,
	status: "queued",
	revision: 1,
	inputMessageId: "m1",
	answerMessageId: null,
	error: null,
	jobId: null,
	deadlineAt: null,
	sourceKind: "manual",
	specialistSessionId: null,
	scheduleId: null,
	occurrenceId: null,
	createdAt: NOW,
	updatedAt: NOW,
	...over,
});
