import { afterEach, expect, expectTypeOf, test } from "bun:test";
import { Hono } from "hono";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type SqliteStore } from "../../../infrastructure/sqlite";
import type { CapabilityBindingPort } from "../../capabilities";
import type { PlanningInference } from "../../inference";
import type { LarmImageGateway, LarmTestTarget } from "../../larm";
import { createQueue, migrations as queueMigrations } from "../../queue";
import type { ChildExecution } from "../../tool-runtime";
import { migrations, registerImage, type CloudImagePort } from "..";
import { createImage, imageListInTransaction } from "../service";
import { waitFor as until } from "../../../infrastructure/wait-for";
import {
	imageCapabilities,
	imageGateway,
	imageTarget,
} from "./planning.fixture";

const plan = {
	action: "generate",
	title: "森",
	description: "",
	prompt: "a forest",
	width: 256,
	height: 256,
	format: "png",
	seed: 1,
};

const dirs: string[] = [];
const stores: SqliteStore[] = [];
afterEach(async () => {
	for (const s of stores.splice(0)) await s.close().catch(() => {});
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const execution = (
	id: string,
	runId: string,
	conversationId: string,
): ChildExecution => ({
	id,
	executionId: "exec-1",
	revision: 1,
	step: 0,
	chainRevisionId: "toolchain:image.create@1",
	request: "森の画像を作って",
	refs: [],
	source: {
		conversationId,
		messageId: "m1",
		runId,
		request: "森の画像を作って",
		digest: "d",
	},
	deadline: Date.now() + 120_000,
	modelCalls: 6,
});

type LibraryImage = Awaited<ReturnType<LarmImageGateway["images"]["get"]>>;
const libraryImage = (id: string): LibraryImage => ({
	id,
	createdAt: "2026-11-01T00:00:00.000Z",
	format: "png",
	mimeType: "image/png",
	width: 256,
	height: 256,
	hasAlpha: false,
	bytes: 2,
	sha256: "0".repeat(64),
	model: "fake-model",
	contentUrl: `/v1/image-artifacts/${id}/content`,
});

type Options = {
	planValue?: string;
	targets?: LarmTestTarget[];
	cloud?: CloudImagePort;
	automaticProvider?: true;
	modelCalls?: number;
	output?: { bytes?: Uint8Array; mime?: string; artifactId?: string };
	validate?: () => void;
	accept?: boolean;
	omitOperation?: keyof PlanningInference;
	beforePlan?: (signal: AbortSignal) => Promise<void>;
	images?: Partial<LarmImageGateway["images"]>;
};
function setup(options: Options = {}) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-image-"));
	dirs.push(dir);
	const store = openStore(join(dir, "db.sqlite3"), [
		...queueMigrations,
		...migrations,
	]);
	stores.push(store);
	const queue = createQueue(store);
	const executed: unknown[] = [];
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
				value: options.planValue ?? JSON.stringify(plan),
			};
		},
		acceptInTransaction: () => {
			planningCalls.push("accept");
			return options.accept ?? true;
		},
	} satisfies Required<PlanningInference>;
	if (options.omitOperation) delete inference[options.omitOperation];
	const gateway = imageGateway(
		async (_target, input, _signal, progress) => {
			executed.push(input);
			await progress({
				phase: "generating",
				artifact: {
					id: options.output?.artifactId ?? "img-1",
					path: "/a",
					mime: "image/png",
				},
			});
			return {
				bytes: options.output?.bytes ?? new Uint8Array([1, 2, 3]),
				mime: options.output?.mime ?? "image/png",
				artifact: {
					id: options.output?.artifactId ?? "img-1",
					path: "/a",
					mime: "image/png",
				},
			};
		},
		{
			images: {
				list: async () => ({
					images: [],
					totalBytes: 0,
					maxBytes: 100,
					targetBytes: 50,
				}),
				remove: async (id) => ({ id, deleted: true }),
				get: async (id) => libraryImage(id),
				...options.images,
			},
			artifact: async (a) => ({
				bytes: new Uint8Array([9, 9]),
				mime: a.mime,
			}),
		},
		options.targets,
	);
	const image = createImage({
		store,
		queue,
		inference,
		capabilities: imageCapabilities(
			options.validate,
			options.automaticProvider,
		),
		cloud: options.cloud,
		gateway: () => gateway,
		validateExecutionInTransaction: () => true,
	});
	queue.start();
	const start = (
		runId = "run-1",
		conversationId = "main",
		callId = `call-${runId}`,
	) =>
		store.write((db) =>
			image.startInTransaction(db, {
				runId,
				conversationId,
				question: "森の画像を作って",
				originalRequest: "森の画像を作って",
				deadline: Date.now() + 120_000,
				automaticProvider: options.automaticProvider,
				execution: {
					...execution(callId, runId, conversationId),
					...(options.modelCalls !== undefined
						? { modelCalls: options.modelCalls }
						: {}),
				},
			}),
		);
	return { store, queue, image, executed, planningCalls, start };
}
const settled = (h: ReturnType<typeof setup>, id: string) => () => {
	const state = h.image.get(id)?.state;
	return state !== "planning" && state !== "generating";
};

test("a request becomes a planning record with one plan job and is idempotent per execution", async () => {
	const h = setup();
	const first = await h.start();
	const again = await h.start();
	expect(again).toEqual(first);
	expect(first.jobId).toBeString();
	const record = h.image.get(first.id)!;
	expect(record.state).toBe("planning");
	expect(record.prompt).toBeNull();
	await h.queue.close(100);
});

test("plan then generate completes the record with the artifact ", async () => {
	expectTypeOf<
		Parameters<typeof createImage>[0]["inference"]
	>().toEqualTypeOf<PlanningInference>();
	expectTypeOf<
		Parameters<typeof createImage>[0]["capabilities"]
	>().toEqualTypeOf<CapabilityBindingPort>();
	const h = setup();
	const { id } = await h.start();
	await until(settled(h, id));
	const record = h.image.get(id)!;
	expect(record).toMatchObject({
		state: "completed",
		phase: "completed",
		prompt: "a forest",
		artifactId: "img-1",
		mime: "image/png",
		actualModel: "fake-model",
	});
	expect(h.executed).toEqual([
		{ text: "a forest", width: 256, height: 256, format: "png", seed: 1 },
	]);
	expect(h.planningCalls).toEqual(["capture", "execute", "accept"]);
	expect(
		h.store.read((db) => h.image.resultForCallInTransaction(db, id)),
	).toEqual(record);
	expect(
		h.store.read((db) => h.image.resultForCallInTransaction(db, "other")),
	).toBeNull();
	await h.queue.close(100);
});

test("planning cannot start without a model call allowance", async () => {
	const h = setup({ modelCalls: 0 });
	try {
		await expect(h.start()).rejects.toThrow("execution_budget_exceeded");
		expect(h.image.list("main")).toEqual([]);
		expect(h.planningCalls).toEqual([]);
	} finally {
		await h.queue.close(100);
	}
});

test("cloud fallback cannot spend a model call reserved for planning", async () => {
	let calls = 0;
	const h = setup({
		automaticProvider: true,
		modelCalls: 1,
		targets: [],
		cloud: {
			resolve: () => ({
				model: "fixture-cloud-image",
				connectionId: "fixture-cloud-connection",
				epoch: 0,
			}),
			current: () => true,
			async generate() {
				calls++;
				return {
					bytes: new Uint8Array([1, 2, 3]),
					mime: "image/png",
					width: 256,
					height: 256,
				};
			},
		},
	});
	try {
		const { id } = await h.start();
		await until(settled(h, id));
		expect(h.image.get(id)).toMatchObject({
			state: "failed",
			errorCode: "execution_budget_exceeded",
			artifactId: null,
		});
		expect(h.planningCalls).toEqual(["capture", "execute", "accept"]);
		expect(calls).toBe(0);
	} finally {
		await h.queue.close(100);
	}
});

test("a studio plan completes without calling the generation service", async () => {
	const h = setup({
		planValue: JSON.stringify({ ...plan, action: "studio", prompt: "" }),
	});
	const { id } = await h.start();
	await until(settled(h, id));
	expect(h.image.get(id)).toMatchObject({
		state: "completed",
		action: "studio",
	});
	expect(h.executed).toEqual([]);
	await h.queue.close(100);
});

test("an invalid plan fails the record with a stable code", async () => {
	for (const [planValue, code] of [
		["not json", "image_plan_invalid_json"],
		[JSON.stringify({ ...plan, width: 99 }), "image_plan_invalid_contract"],
		[JSON.stringify({ ...plan, prompt: "   " }), "image_prompt_empty"],
	] as const) {
		const h = setup({ planValue });
		const { id } = await h.start();
		await until(settled(h, id));
		expect(h.image.get(id)).toMatchObject({
			state: "failed",
			phase: "failed",
			errorCode: code,
		});
		expect(h.planningCalls).toEqual(["capture", "execute"]);
		expect(h.executed).toEqual([]);
		await h.queue.close(100);
	}
});

test("generation fails when the catalog has no usable image service or returns no image", async () => {
	const missing = setup({ targets: [] });
	const noDescription = setup({
		targets: [{ ...imageTarget, description: " " }],
	});
	const wrongMime = setup({ output: { mime: "text/plain" } });
	const empty = setup({ output: { bytes: new Uint8Array() } });
	for (const [h, code] of [
		[missing, "image_service_unavailable"],
		[noDescription, "image_service_unavailable"],
		[wrongMime, "image_content_missing"],
		[empty, "image_content_missing"],
	] as const) {
		const { id } = await h.start();
		await until(settled(h, id));
		expect(h.image.get(id)).toMatchObject({ state: "failed", errorCode: code });
		await h.queue.close(100);
	}
});

test("a revoked capability fails the record before any generation", async () => {
	const h = setup({
		validate: () => {
			throw new Error("capability_unavailable");
		},
	});
	const { id } = await h.start();
	await until(settled(h, id));
	expect(h.image.get(id)?.state).toBe("failed");
	expect(h.executed).toEqual([]);
	await h.queue.close(100);
});

test("a plan whose inference receipt is no longer acceptable is invalidated", async () => {
	const h = setup({ accept: false });
	const { id } = await h.start();
	await until(settled(h, id));
	expect(h.image.get(id)).toMatchObject({
		state: "failed",
		errorCode: "image_plan_invalidated",
	});
	expect(h.planningCalls).toEqual(["capture", "execute", "accept"]);
	expect(h.executed).toEqual([]);
	await h.queue.close(100);
});

for (const [omitted, errorCode, calls] of [
	["captureUserControlInTransaction", "prepare_failed", []],
	["executeControl", "prepare_failed", []],
	["acceptInTransaction", "image_plan_invalidated", ["capture", "execute"]],
] as const) {
	test(`an absent ${omitted} stops image planning without starting generation`, async () => {
		const h = setup({ omitOperation: omitted });
		const { id } = await h.start();
		await until(settled(h, id));
		expect(h.image.get(id)).toMatchObject({ state: "failed", errorCode });
		expect(h.planningCalls).toEqual([...calls]);
		expect(h.executed).toHaveLength(0);
		expect(h.queue.list({ kind: "image.generate" }).items).toHaveLength(0);
		await h.queue.close(100);
	});
}

test("a capability revoked during planning fences the receipt before adoption", async () => {
	let revoked = false;
	const h = setup({
		beforePlan: async () => {
			revoked = true;
		},
		validate: () => {
			if (revoked) throw new Error("capability_unavailable");
		},
	});
	const { id } = await h.start();
	await until(settled(h, id));
	expect(h.image.get(id)).toMatchObject({
		state: "failed",
		errorCode: "capability_revoked",
	});
	expect(h.planningCalls).toEqual(["capture", "execute"]);
	expect(h.executed).toHaveLength(0);
	expect(h.queue.list({ kind: "image.generate" }).items).toHaveLength(0);
	await h.queue.close(100);
});

test("cancelling a running plan drops the late receipt before generation", async () => {
	const running = Promise.withResolvers<AbortSignal>();
	const finish = Promise.withResolvers<void>();
	const h = setup({
		beforePlan: (signal) => {
			running.resolve(signal);
			return finish.promise;
		},
	});
	try {
		const { id, jobId } = await h.start();
		const signal = await running.promise;
		expect(signal.aborted).toBe(false);
		await h.queue.cancel(jobId);
		expect(signal.aborted).toBe(true);
		finish.resolve();
		await until(() => h.queue.get(jobId)?.state === "cancelled");
		expect(h.image.get(id)).toMatchObject({
			state: "cancelled",
			errorCode: "cancel_requested",
		});
		expect(h.planningCalls).toEqual(["capture", "execute"]);
		expect(h.executed).toHaveLength(0);
		expect(h.queue.list({ kind: "image.generate" }).items).toHaveLength(0);
	} finally {
		finish.resolve();
		await h.queue.close(100);
	}
});

test("list is scoped to the conversation, newest first, and exposed to screens", async () => {
	const h = setup({ targets: [] });
	const a = await h.start("run-a", "one");
	const b = await h.start("run-b", "one");
	await h.start("run-c", "two");
	expect(h.image.list("one").map((r) => r.id)).toEqual([b.id, a.id]);
	expect(h.image.list("none")).toEqual([]);
	expect(
		h.store.read((db) => imageListInTransaction(db, "two")).map((r) => r.runId),
	).toEqual(["run-c"]);
	expect(h.image.get("missing")).toBeNull();
	await h.queue.close(100);
});

test("the content route validates ids and maps library failures to stable errors", async () => {
	const h = setup({
		images: {
			remove: async (id: string) => {
				if (id === "gone") throw new Error("larm_http_404");
				if (id === "down") throw new Error("boom");
				return { id, deleted: true };
			},
			list: async () => {
				throw new Error("offline");
			},
			get: async (id: string) => {
				if (id === "bad") throw new Error("offline");
				return {
					...libraryImage(id),
					format: "webp",
					mimeType: "image/webp",
					model: "m",
				};
			},
		},
	});
	const app = new Hono();
	registerImage(app, h.image);
	expect((await app.request("/api/images/%20bad/content")).status).toBe(400);
	expect((await app.request("/api/images/bad/content")).status).toBe(502);
	const ok = await app.request("/api/images/fine/content");
	expect(ok.status).toBe(200);
	expect(ok.headers.get("content-type")).toBe("image/webp");
	expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
	expect(ok.headers.get("content-disposition")).toContain("image-fine.webp");
	expect(await ok.json().catch(() => null)).toBeNull();

	const deleted = await app.request("/api/images/fine", { method: "DELETE" });
	expect(await deleted.json()).toEqual({ id: "fine", deleted: true });
	expect(
		(await app.request("/api/images/gone", { method: "DELETE" })).status,
	).toBe(404);
	expect(
		(await app.request("/api/images/down", { method: "DELETE" })).status,
	).toBe(502);
	expect(
		(await app.request("/api/images/-bad", { method: "DELETE" })).status,
	).toBe(400);
	expect((await app.request("/api/images/library")).status).toBe(502);
	const listed = await app.request(
		"/api/images/generations?conversationId=none",
	);
	expect(await listed.json()).toEqual([]);
	await h.queue.close(100);
});

test("planner model is saved and sent independently of the catalog service model", async () => {
	const h = setup({
		planValue: JSON.stringify({ ...plan, model: "flux-3-image-klein" }),
	});
	try {
		const { id } = await h.start();
		await until(settled(h, id));
		expect(h.image.get(id)).toMatchObject({
			state: "completed",
			model: "flux-3-image-klein",
			actualModel: "flux-3-image-klein",
		});
		expect(h.executed).toEqual([
			{
				text: plan.prompt,
				model: "flux-3-image-klein",
				width: plan.width,
				height: plan.height,
				format: plan.format,
				seed: plan.seed,
			},
		]);
	} finally {
		await h.queue.close(100);
	}
});
