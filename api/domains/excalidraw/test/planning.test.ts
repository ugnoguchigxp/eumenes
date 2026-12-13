import { afterEach, expect, expectTypeOf, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { waitFor as until } from "../../../infrastructure/wait-for";
import {
	createCapabilities,
	migrations as capabilityMigrations,
	type CapabilityBindingPort,
} from "../../capabilities";
import type { PlanningInference } from "../../inference";
import { createQueue, migrations as queueMigrations } from "../../queue";
import type { ChildExecution } from "../../tool-runtime";
import { createExcalidraw, migrations, registerDrawingOperations } from "..";
import { drawingFixture } from "./connection.fixture";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

async function setup(
	options: {
		planValue?: string;
		accept?: boolean;
		omitOperation?: keyof PlanningInference;
		beforePlan?: (signal: AbortSignal) => Promise<void>;
	} = {},
) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-drawing-plan-"));
	const store = openStore(join(dir, "db"), [
		...capabilityMigrations,
		...queueMigrations,
		...migrations,
	]);
	const queue = createQueue(store, { pollMs: 5 });
	const fixture = drawingFixture();
	const service = createExcalidraw({
		store,
		connection: fixture.connection,
		webOrigin: "http://127.0.0.1:5173",
		fetch: fixture.fetcher,
		pollMs: 1,
	});
	cleanup.push(async () => {
		await queue.close(100);
		await service.close();
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const capabilities = createCapabilities(store, new Set(["excalidraw"]));
	await capabilities.seed();
	const session = await service.session({
		requestId: "00000000-0000-4000-8000-000000000001",
		conversationId: "main",
	});
	await service.wait(session.id);
	const { referenceId } = await service.create(
		session.id,
		{ title: "保存済みの図", scene: { elements: [], appState: {}, files: {} } },
		"initial-drawing",
		AbortSignal.timeout(1000),
	);
	await service.release(session.id);
	fixture.requests.length = 0;

	const planningCalls: string[] = [];
	const inference: PlanningInference = {
		captureUserControlInTransaction: () => {
			planningCalls.push("capture");
			return "request-1";
		},
		executeControl: async (requestId, _messages, signal) => {
			planningCalls.push("execute");
			await options.beforePlan?.(signal);
			return {
				requestId,
				attemptId: "attempt-1",
				value:
					options.planValue ??
					JSON.stringify({
						action: "open",
						referenceId,
						revision: null,
						title: "保存済みの図",
					}),
			};
		},
		acceptInTransaction: () => {
			planningCalls.push("accept");
			return options.accept ?? true;
		},
	} satisfies Required<PlanningInference>;
	if (options.omitOperation) delete inference[options.omitOperation];
	const operations = registerDrawingOperations({
		store,
		queue,
		inference,
		capabilities,
		service,
		validateExecutionInTransaction: () => true,
	});

	const request = "保存済みの図を開いて";
	const deadline = Date.now() + 120_000;
	const execution: ChildExecution = {
		id: "00000000-0000-4000-8000-000000000002",
		executionId: "execution-1",
		revision: 1,
		step: 0,
		chainRevisionId: "toolchain:excalidraw.edit@1",
		request,
		refs: [],
		source: {
			conversationId: "main",
			messageId: "message-1",
			runId: "run-1",
			request,
			digest: "fixture",
		},
		deadline,
		modelCalls: 2,
	};
	const { id, jobId } = await store.write((db) =>
		operations.startInTransaction(db, {
			runId: execution.source.runId,
			conversationId: "main",
			question: request,
			originalRequest: request,
			deadline,
			execution,
		}),
	);
	queue.start();
	return {
		jobId,
		queue,
		referenceId,
		planningCalls,
		record: () =>
			store.read((db) => operations.resultForCallInTransaction(db, id)),
		openJobs: () => queue.list({ kind: "excalidraw.open" }).items,
		leaseRequests: () =>
			fixture.requests.filter(
				(r) => r.method === "POST" && r.path.endsWith("/leases"),
			),
		revoke: () =>
			store.write((db) =>
				capabilities.setEnabledInTransaction(
					db,
					"tool",
					"excalidraw.open",
					false,
				),
			),
	};
}

test("an accepted open plan starts one drawing session", async () => {
	expectTypeOf<
		Parameters<typeof registerDrawingOperations>[0]["inference"]
	>().toEqualTypeOf<PlanningInference>();
	expectTypeOf<
		Parameters<typeof registerDrawingOperations>[0]["capabilities"]
	>().toEqualTypeOf<CapabilityBindingPort>();
	const h = await setup();
	await until(() => h.record()?.state === "completed");
	expect(h.record()).toMatchObject({
		state: "completed",
		action: "open",
		referenceId: h.referenceId,
		sessionId: expect.any(String),
		errorCode: null,
	});
	expect(h.planningCalls).toEqual(["capture", "execute", "accept"]);
	expect(h.openJobs()).toHaveLength(1);
	expect(h.leaseRequests()).toHaveLength(1);
});

for (const [name, options, errorCode, jobError, calls] of [
	[
		"invalid output",
		{ planValue: '{"action":"invalid"}' },
		"excalidraw_plan_failed",
		"handler_failed",
		["capture", "execute"],
	],
	[
		"missing capture",
		{ omitOperation: "captureUserControlInTransaction" },
		"excalidraw_plan_failed",
		"prepare_failed",
		[],
	],
	[
		"missing execute",
		{ omitOperation: "executeControl" },
		"excalidraw_plan_failed",
		"prepare_failed",
		[],
	],
	[
		"missing accept",
		{ omitOperation: "acceptInTransaction" },
		"excalidraw_plan_invalidated",
		null,
		["capture", "execute"],
	],
	[
		"rejected receipt",
		{ accept: false },
		"excalidraw_plan_invalidated",
		null,
		["capture", "execute", "accept"],
	],
] as const) {
	test(`${name} leaves the drawing unopened`, async () => {
		const h = await setup(options);
		await until(() => h.record()?.state === "failed");
		expect(h.record()).toMatchObject({
			state: "failed",
			errorCode,
			sessionId: null,
		});
		expect(h.queue.get(h.jobId)?.errorCode).toBe(jobError);
		expect(h.planningCalls).toEqual([...calls]);
		expect(h.openJobs()).toHaveLength(0);
		expect(h.leaseRequests()).toHaveLength(0);
	});
}

test("revoking a drawing capability during planning fences its receipt", async () => {
	const finish = Promise.withResolvers<void>();
	const h = await setup({ beforePlan: () => finish.promise });
	try {
		await until(() => h.planningCalls.includes("execute"));
		await h.revoke();
		finish.resolve();
		await until(() => h.record()?.state === "failed");
		expect(h.record()).toMatchObject({
			state: "failed",
			errorCode: "excalidraw_plan_failed",
			sessionId: null,
		});
		expect(h.queue.get(h.jobId)?.errorCode).toBe("settle_failed");
		expect(h.planningCalls).toEqual(["capture", "execute"]);
		expect(h.openJobs()).toHaveLength(0);
		expect(h.leaseRequests()).toHaveLength(0);
	} finally {
		finish.resolve();
	}
});

test("cancelling a running drawing plan discards the late receipt", async () => {
	const running = Promise.withResolvers<AbortSignal>();
	const finish = Promise.withResolvers<void>();
	const h = await setup({
		beforePlan: (signal) => {
			running.resolve(signal);
			return finish.promise;
		},
	});
	try {
		const signal = await running.promise;
		expect(signal.aborted).toBe(false);
		await h.queue.cancel(h.jobId);
		expect(signal.aborted).toBe(true);
		finish.resolve();
		await until(() => h.queue.get(h.jobId)?.state === "cancelled");
		expect(h.record()).toMatchObject({
			state: "cancelled",
			errorCode: "cancel_requested",
			sessionId: null,
		});
		expect(h.planningCalls).toEqual(["capture", "execute"]);
		expect(h.openJobs()).toHaveLength(0);
		expect(h.leaseRequests()).toHaveLength(0);
	} finally {
		finish.resolve();
	}
});
