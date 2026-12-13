import { expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentRuntime } from "../../domains/agent-runtime";
import {
	createCapabilities,
	hash,
	type CapabilityBindingPort,
} from "../../domains/capabilities";
import { drawingFixture } from "../../domains/excalidraw/test/connection.fixture";
import { createInference } from "../../domains/inference";
import type { LarmPort } from "../../domains/larm";
import { createQueue } from "../../domains/queue";
import { createSettings } from "../../domains/settings";
import {
	createToolRuntime,
	type ChildExecution,
} from "../../domains/tool-runtime";
import { loadConfig } from "../../infrastructure/config";
import { openStore } from "../../infrastructure/sqlite";
import { waitFor } from "../../infrastructure/wait-for";
import { migrations } from "../migrations";
import { buildMedia } from "../server-media";
import { taskMediaPorts } from "../toolchain/task-media-execution";
import { offlineBundleHost } from "../toolchain/toolchain-adapters";
import { imageQuestion, imageTestPlan } from "./image.fixture";
import { musicQuestion, musicTestPlan } from "./music.fixture";

const conversationId = "planning-fixture";
const drawingTitle = "構成図";
const controlUrl = "http://127.0.0.1:19810";
const mediaCases = [
	{
		kind: "image",
		toolchainId: "image.create",
		question: imageQuestion,
		plan: () => imageTestPlan,
		planJob: "image.plan",
		nextJob: "image.generate",
		refusal: "image_plan_invalidated",
	},
	{
		kind: "music-create",
		toolchainId: "music.create",
		question: musicQuestion,
		plan: () => musicTestPlan,
		planJob: "music.plan",
		nextJob: "music.generate",
		refusal: "music_plan_invalidated",
	},
	{
		kind: "excalidraw",
		toolchainId: "excalidraw.edit",
		question: "保存済みの構成図を開いて",
		plan: (referenceId: string) => ({
			action: "open",
			referenceId,
			revision: null,
			title: drawingTitle,
		}),
		planJob: "excalidraw.plan",
		nextJob: "excalidraw.open",
		refusal: "excalidraw_plan_invalidated",
	},
] as const;

type MediaCase = (typeof mediaCases)[number];
type Scenario =
	"accepted" | "rejected" | "expired" | "queued-cancel" | "running-cancel";

function unexpected(): never {
	throw new Error("fixture_unexpected_operation");
}

function planningInference(
	store: Parameters<typeof createInference>[0],
	settings: Parameters<typeof createInference>[1],
	answer: LarmPort["answer"],
) {
	return createInference(store, settings, {
		larmFactory: () => ({
			status: () => ({ state: "ready", capabilities: ["llm"] }),
			connect: async () => {},
			close: async () => {},
			answer,
			transcribe: async () => unexpected(),
			speak: async () => unexpected(),
		}),
	});
}

async function savedDrawing(
	service: ReturnType<typeof buildMedia>["excalidraw"],
) {
	const session = await service.session({
		requestId: crypto.randomUUID(),
		conversationId,
	});
	expect(await service.wait(session.id)).toMatchObject({ state: "ready" });
	await service.create(
		session.id,
		{ title: drawingTitle, scene: { elements: [], appState: {}, files: {} } },
		crypto.randomUUID(),
		AbortSignal.timeout(5000),
	);
	await service.release(session.id);
	return service.list(conversationId)[0]!.id;
}

async function withMedia(
	answer: LarmPort["answer"],
	kind: MediaCase["kind"],
	run: (fixture: {
		core: Parameters<typeof buildMedia>[1]["core"];
		media: ReturnType<typeof taskMediaPorts>;
		referenceId: string;
		requests: string[];
	}) => Promise<void>,
) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-media-planning-"));
	const dbPath = join(dir, "db");
	const store = openStore(dbPath, migrations);
	// A frozen jump to the control deadline represents elapsed time with a live queue lease.
	const queue = createQueue(store, { tickClaims: 1, leaseMs: 180_000 });
	const drawing = kind === "excalidraw" ? drawingFixture() : undefined;
	const requests: string[] = [];
	const fetcher = spyOn(globalThis, "fetch").mockImplementation(
		Object.assign(
			(...[url, init]: Parameters<typeof fetch>) => {
				const path = new URL(String(url)).pathname;
				requests.push(`${init?.method ?? "GET"} ${path}`);
				if (path === "/v1/music/providers")
					return Promise.resolve(Response.json({ providers: [] }));
				return drawing ? drawing.fetcher(url, init) : unexpected();
			},
			{ preconnect: unexpected },
		),
	);
	let inference: ReturnType<typeof createInference> | undefined;
	try {
		const settings = await createSettings(store, { dbPath, env: {} });
		inference = planningInference(store, settings, answer);
		const config = loadConfig({
			EUMENES_DB: dbPath,
			LARM_API_TOKEN: "fixture-token",
		});
		const saved = settings.get();
		saved.larm.baseUrl = controlUrl;
		await settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: saved.revision,
			settings: saved,
			keys: [],
		});
		if (drawing) {
			const { gatewayUrl, gatewayOrigin, leaseEndpoint, appToken } =
				drawing.connection();
			await settings.configureExcalidraw({
				expectedRevision: 0,
				gatewayUrl,
				gatewayOrigin,
				leaseEndpoint,
				consumerToken: "consumer-".repeat(5),
				appToken,
			});
		}
		const capabilities = createCapabilities(
			store,
			new Set(["image", "music", "excalidraw"]),
			{ bundleHost: offlineBundleHost },
		);
		await capabilities.seed();
		const tools = createToolRuntime(store, capabilities, queue, {
			startInTransaction: unexpected,
			get: unexpected,
			cancelInTransaction: unexpected,
		});
		const agents = createAgentRuntime({
			store,
			queue,
			inference,
			capabilities,
			tools,
		});
		// The synthetic child has already been admitted by its parent.
		spyOn(agents.executions, "authorizeChildInTransaction").mockReturnValue(
			true,
		);
		const core = { store, queue, inference, settings };
		const mediaCapabilities = {
			prepareActiveByIdInTransaction:
				capabilities.prepareActiveByIdInTransaction,
			validateInTransaction: capabilities.validateInTransaction,
		} satisfies CapabilityBindingPort;
		const built = buildMedia(config, {
			core,
			capabilities: mediaCapabilities,
			agents,
		});
		const media = taskMediaPorts({
			image: built.image,
			music: built.music,
			excalidraw: built.drawingOperations,
		});
		try {
			const referenceId = drawing ? await savedDrawing(built.excalidraw) : "";
			requests.length = 0;
			await run({ core, media, referenceId, requests });
		} finally {
			await built.excalidraw.close();
			await agents.close();
		}
	} finally {
		try {
			await queue.close();
			await inference?.close();
			await store.close();
		} finally {
			fetcher.mockRestore();
			rmSync(dir, { recursive: true, force: true });
		}
	}
}

function childFor({ toolchainId, question }: MediaCase): ChildExecution {
	return {
		id: "fixture-child",
		executionId: "fixture-execution",
		revision: 1,
		step: 0,
		chainRevisionId: `toolchain:${toolchainId}@1`,
		request: question,
		refs: [],
		source: {
			conversationId,
			messageId: "fixture-message",
			runId: "fixture-run",
			request: question,
			digest: hash(question),
		},
		deadline: Date.now() + 300_000,
		modelCalls: 1,
	};
}

async function verifyPlanning(mediaCase: MediaCase, scenario: Scenario) {
	const gate = Promise.withResolvers<string>();
	const answer = mock<LarmPort["answer"]>(async () => gate.promise);
	try {
		await withMedia(
			answer,
			mediaCase.kind,
			async ({ core, media, referenceId, requests }) => {
				const { store, queue, inference } = core;
				const capture = spyOn(inference, "captureUserControlInTransaction");
				const accept = spyOn(inference, "acceptInTransaction");
				const execute = inference.executeControl;
				const executed = spyOn(inference, "executeControl").mockImplementation(
					async (...args) => {
						const receipt = await execute(...args);
						expect(
							store.read((db) =>
								inference.validateReceiptInTransaction(db, receipt),
							),
						).toBe(true);
						if (scenario === "rejected")
							await store.write((db) =>
								inference.rejectControlInTransaction(
									db,
									receipt,
									"fixture_rejected",
								),
							);
						if (scenario === "expired")
							setSystemTime(new Date(capture.mock.calls[0]![1].deadline));
						return receipt;
					},
				);
				const child = childFor(mediaCase);
				const started = await store.write((db) =>
					media.startInTransaction(db, child, mediaCase.kind),
				);
				const jobs = () => queue.list({ subjectRef: child.id }).items;
				const planJob = jobs()[0]!;
				expect(planJob).toMatchObject({
					kind: mediaCase.planJob,
					state: "queued",
				});
				const cancel = async () => {
					await store.write((db) =>
						media.cancelInTransaction(db, child, started.ref),
					);
					queue.flushCancellations([planJob.id]);
				};
				const plan = JSON.stringify(mediaCase.plan(referenceId));
				try {
					if (scenario === "queued-cancel") await cancel();
					await queue.tick();
					if (scenario === "running-cancel") {
						await waitFor(() => answer.mock.calls.length === 1);
						const signal = answer.mock.calls[0]![1];
						await cancel();
						expect(signal.aborted).toBe(true);
					}
					gate.resolve(plan);
					if (scenario === "running-cancel")
						await expect(
							executed.mock.results[0]!.value,
						).rejects.toBeInstanceOf(Error);
					await waitFor(() => {
						const state = queue.get(planJob.id)?.state;
						return state === "completed" || state === "cancelled";
					});
					const result = store.read((db) =>
						media.currentInTransaction(db, child, started.ref),
					);
					if (scenario === "accepted") {
						expect(result).toMatchObject({ state: "running" });
						expect(jobs().filter((j) => j.id !== planJob.id)).toEqual([
							expect.objectContaining({
								kind: mediaCase.nextJob,
								state: "queued",
							}),
						]);
					} else {
						await queue.tick();
						expect(jobs()).toHaveLength(1);
						expect(result).toMatchObject(
							scenario.endsWith("cancel")
								? { state: "cancelled", code: "cancel_requested" }
								: { state: "failed", code: mediaCase.refusal },
						);
					}
					const executions = scenario === "queued-cancel" ? 0 : 1;
					expect(capture).toHaveBeenCalledTimes(executions);
					expect(executed).toHaveBeenCalledTimes(executions);
					expect(answer).toHaveBeenCalledTimes(executions);
					expect(accept).toHaveBeenCalledTimes(
						scenario.endsWith("cancel") ? 0 : 1,
					);
					if (!scenario.endsWith("cancel"))
						expect(accept.mock.results[0]!.value).toBe(scenario === "accepted");
					if (executions)
						expect(inference.validRequest(executed.mock.calls[0]![0])).toBe(
							scenario === "accepted",
						);
					expect(requests).toEqual(
						mediaCase.kind === "music-create" && executions
							? ["GET /v1/music/providers"]
							: [],
					);
				} finally {
					gate.resolve(plan);
				}
			},
		);
	} finally {
		setSystemTime();
	}
}

for (const mediaCase of mediaCases) {
	for (const scenario of [
		"accepted",
		"rejected",
		"expired",
		"queued-cancel",
		"running-cancel",
	] as const)
		test(`${mediaCase.kind} planning with shared inference: ${scenario}`, () =>
			verifyPlanning(mediaCase, scenario));
}
