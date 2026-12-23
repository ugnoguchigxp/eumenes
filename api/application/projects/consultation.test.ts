import { expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInference } from "../../domains/inference";
import { capacityFixture } from "../../domains/larm/test/agent-capacity.fixture";
import { createSettings } from "../../domains/settings";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { classifyConsultation } from "./consultation-agent";
import { independentReader, type Read } from "./consultation-reader";
import { pairs, pilot, type PairId } from "./evaluation/cases";
import { consult, runScenario } from "./evaluation/consultation";
import { expectedRouting, singleEffects } from "./evaluation/expectations";
import {
	routingExample,
	routingInputs,
	type Group,
} from "./evaluation/routing";
import { sha256Hex } from "../../infrastructure/digest";
import { waitFor } from "../../infrastructure/wait-for";

const sides = ["A", "B"] as const;
const ids = Object.keys(pairs) as PairId[];
const fixed = {
	text: "根拠を確認します。",
	kind: "explain",
	basis: ["r1"],
	goalRef: null,
};

test("project routing uses the saved Codex conversation model and never falls back to LARM", async () => {
	const directory = mkdtempSync(join(tmpdir(), "project-consultation-route-"));
	const dbPath = join(directory, "fixture.sqlite");
	const store = openStore(dbPath, migrations);
	const larm = capacityFixture();
	const fetch = mock(larm.config.fetch);
	const route = {
		route: "ordinary",
		consultation: "new",
		targetRefs: [],
	} satisfies Awaited<ReturnType<typeof classifyConsultation>>;
	const run = mock(async () => ({
		text: JSON.stringify({ destination: { kind: "ordinary" } }),
	}));
	const settings = await createSettings(store, { dbPath, env: {} });
	const saved = settings.get();
	const connectionId = crypto.randomUUID();
	const resourceId = crypto.randomUUID();
	const model = "fixture-model";
	saved.larm.baseUrl = larm.config.baseUrl;
	saved.larm.profile = larm.config.profile;
	saved.connections.push({
		id: connectionId,
		kind: "codex-sdk",
		name: "Conversation",
		baseUrl: "https://example.invalid/v1",
		enabled: true,
		epoch: 0,
		envRef: null,
	});
	saved.resources.push({
		id: resourceId,
		connectionId,
		purpose: "llm",
		model,
		contextWindow: 100_000,
		voice: null,
	});
	saved.routes.llm = {
		...saved.routes.llm,
		mode: "cloud-only",
		cloudAllowed: true,
		fallbackId: resourceId,
	};
	await settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: saved.revision,
		settings: saved,
		keys: [],
	});
	const inference = createInference(store, settings, {
		token: larm.config.token,
		fetch,
		cloudAgents: {
			run(call) {
				expect(call).toMatchObject({
					kind: "codex-sdk",
					connectionId,
					model,
					outputSchema: { type: "object" },
				});
				expect(call.codexDialogue).toBeUndefined();
				return run();
			},
		},
	});
	const withRead = independentReader(store, inference);
	const classify = () =>
		withRead((read) =>
			classifyConsultation(
				read,
				"こんにちは",
				false,
				[],
				AbortSignal.timeout(2000),
			),
		);
	try {
		expect(await classify()).toEqual(route);
		expect(run).toHaveBeenCalledTimes(1);
		run.mockRejectedValueOnce(new Error("cloud_agent_codex_unavailable"));
		await expect(classify()).rejects.toThrow("cloud_agent_codex_unavailable");
		expect(run).toHaveBeenCalledTimes(2);
		expect(fetch).toHaveBeenCalledTimes(0);
	} finally {
		await inference.close();
		await store.close();
		rmSync(directory, { recursive: true, force: true });
	}
});

test("the frozen C14 inputs and independent routing key cover five distinct groups of ten", () => {
	const texts = new Set<string>();
	const snapshot = [];
	for (const group of Object.keys(routingInputs) as Group[]) {
		expect(routingInputs[group]).toHaveLength(10);
		expect(expectedRouting[group]).toHaveLength(10);
		for (let i = 0; i < 10; i++) {
			const input = routingExample(group, i);
			const key = expectedRouting[group][i]!;
			expect(Object.keys(input)).toEqual(["text", "context"]);
			expect(key.route === "ordinary").toBe(group === "ordinary");
			expect(key.clarify).toBe(group === "unclear");
			texts.add(input.text);
			snapshot.push([input, key]);
		}
	}
	expect(texts.size).toBe(50);
	expect(sha256Hex(JSON.stringify(snapshot))).toBe(
		"e710838009eed82ed85f36d6a1ee2520f2d60b5a781a0d5bb5253b44015469a4",
	);
});

test("successive consultations release their LARM connection after success, failure and cancellation", async () => {
	const directory = mkdtempSync(join(tmpdir(), "project-consultation-lease-"));
	const dbPath = join(directory, "fixture.sqlite");
	const store = openStore(dbPath, migrations);
	const larm = capacityFixture();
	const route = {
		route: "ordinary",
		consultation: "new",
		targetRefs: [],
	} satisfies Awaited<ReturnType<typeof classifyConsultation>>;
	const settings = await createSettings(store, { dbPath, env: {} });
	const saved = settings.get();
	saved.larm.baseUrl = larm.config.baseUrl;
	saved.larm.profile = larm.config.profile;
	await settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: saved.revision,
		settings: saved,
		keys: [],
	});
	const inference = createInference(store, settings, {
		token: larm.config.token,
		async fetch(input, init) {
			const response = await larm.config.fetch(input, init);
			if (
				!response.ok ||
				new URL(String(input)).pathname !== "/v1/chat/completions"
			)
				return response;
			return Response.json({
				choices: [
					{
						message: {
							content: JSON.stringify({ destination: { kind: "ordinary" } }),
						},
						finish_reason: "stop",
					},
				],
			});
		},
	});
	const withRead = independentReader(store, inference);
	const classify = (read: Read, signal = AbortSignal.timeout(2000)) =>
		classifyConsultation(read, "こんにちは", false, [], signal);
	try {
		for (let turn = 0; turn < 3; turn++) {
			await withRead(async (read) => {
				expect(await classify(read)).toEqual(route);
				expect(await classify(read)).toEqual(route);
			});
			expect(inference.inspect().agentConnections).toEqual([]);
		}
		expect(larm.creates).toHaveLength(3);
		expect(larm.generations.map(({ id }) => id)).toEqual(
			larm.creates.flatMap(({ id }) => [id, id]),
		);

		larm.controls.generationError = true;
		await expect(withRead(classify)).rejects.toThrow("inference_failed");
		larm.controls.generationError = false;
		const cancelled = new AbortController();
		larm.controls.hold = async () => cancelled.abort(new Error("cancelled"));
		await expect(
			withRead((read) => classify(read, cancelled.signal)),
		).rejects.toThrow("cancelled");
		expect(larm.bindings.size).toBe(5);
		expect([...larm.bindings.values()].every((b) => b.released)).toBe(true);
		expect(inference.inspect().agentConnections).toEqual([]);
	} finally {
		await inference.close();
		await store.close();
		rmSync(directory, { recursive: true, force: true });
	}
});

test("an active preparation read leaves LARM available for progress classification", async () => {
	const directory = mkdtempSync(
		join(tmpdir(), "project-consultation-progress-"),
	);
	const dbPath = join(directory, "fixture.sqlite");
	const store = openStore(dbPath, migrations);
	const larm = capacityFixture();
	const settings = await createSettings(store, { dbPath, env: {} });
	const saved = settings.get();
	saved.larm.baseUrl = larm.config.baseUrl;
	saved.larm.profile = larm.config.profile;
	await settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: saved.revision,
		settings: saved,
		keys: [],
	});
	const releasePreparation = Promise.withResolvers<void>();
	const preparationInput = "試験案件の原典を確認してください。";
	larm.controls.hold = () =>
		larm.generations.length === 1
			? releasePreparation.promise
			: Promise.resolve();
	const inference = createInference(store, settings, {
		token: larm.config.token,
		async fetch(input, init) {
			const response = await larm.config.fetch(input, init);
			if (
				!response.ok ||
				new URL(String(input)).pathname !== "/v1/chat/completions"
			)
				return response;
			const { messages } = JSON.parse(String(init?.body)) as {
				messages: Array<{ content: string }>;
			};
			const result = messages.some(
				({ content }) => content === preparationInput,
			)
				? { checked: true }
				: { destination: { kind: "progress", target: "request" } };
			return Response.json({
				choices: [
					{
						message: { content: JSON.stringify(result) },
						finish_reason: "stop",
					},
				],
			});
		},
	});
	const withRead = independentReader(store, inference, true);
	const preparing = withRead(
		(read) =>
			read(
				[{ role: "user", content: preparationInput }],
				{
					type: "object",
					properties: { checked: { type: "boolean" } },
					required: ["checked"],
					additionalProperties: false,
				},
				new AbortController().signal,
			),
		"fixture-preparation-step",
	);
	try {
		await waitFor(() => larm.generations.length === 1);
		const route = await withRead((read) =>
			classifyConsultation(
				read,
				"今どの工程ですか？",
				false,
				[
					{
						ref: "request",
						title: "試験案件",
						projectId: "project",
						requestId: "request",
						contact: true,
					},
				],
				AbortSignal.timeout(1800),
				undefined,
				true,
			),
		);
		expect(route).toMatchObject({
			route: "project",
			targetRefs: ["request"],
			progressOnly: true,
		});
		expect(new Set(larm.generations.map(({ id }) => id)).size).toBe(2);
		expect([...larm.bindings.values()].map(({ released }) => released)).toEqual(
			[false, true],
		);
		releasePreparation.resolve();
		expect(await preparing).toBe('{"checked":true}');
		expect([...larm.bindings.values()].every(({ released }) => released)).toBe(
			true,
		);
	} finally {
		releasePreparation.resolve();
		await Promise.allSettled([preparing]);
		await inference.close();
		await store.close();
		rmSync(directory, { recursive: true, force: true });
	}
});

test("the two sides of each pair differ in exactly one record or user turn", () => {
	expect(ids.filter((id) => id.startsWith("D"))).toHaveLength(12);
	expect(ids.filter((id) => id.startsWith("M"))).toEqual(
		Object.keys(singleEffects) as PairId[],
	);
	const snapshot = ids.map((id) => {
		const inputs = sides.map((side) => pairs[id](side));
		const rows = inputs.map(({ records, turns }) => [
			...records.map((r) => JSON.stringify(r)),
			...turns,
		]);
		expect(rows[0]).toHaveLength(rows[1]!.length);
		expect(rows[0]!.filter((row, i) => row !== rows[1]![i])).toHaveLength(1);
		return [id, inputs];
	});
	expect(sha256Hex(JSON.stringify([snapshot, singleEffects]))).toBe(
		"f14837e260c13bb9dcc38f1bd02f5ab641de499634862d473d41397b73f55702",
	);
});

test("each pilot uses the real reply loop, isolates the next conversation and discloses only evidence and actual turns", async () => {
	const seen: string[] = [];
	for (const id of pilot) {
		for (const side of sides) {
			const trial = pairs[id](side);
			const records = [...trial.records];
			const calls: string[] = [];
			await runScenario(
				trial,
				async (messages, schema) => {
					expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
					expect(messages[0]!.content).toContain("目的や事実");
					expect(JSON.stringify(schema)).not.toContain("operation");
					const input = JSON.parse(messages[1]!.content);
					expect(input).toEqual({
						materials: records.map((m, i) => ({ ref: `r${i + 1}`, ...m })),
						input: {
							ref: `r${records.length + 1}`,
							text: trial.turns[calls.length],
						},
					});
					calls.push(input.input.text);
					return JSON.stringify({ ...fixed, text: `回答${calls.length}` });
				},
				(reply, index) => {
					records.push(
						{ kind: "user", text: trial.turns[index]! },
						{ kind: "assistant", text: reply.text },
					);
					seen.push(reply.text);
				},
				AbortSignal.timeout(2000),
			);
			expect(calls).toEqual(trial.turns);
			expect(trial.records.length).toBe(records.length - 2 * calls.length);
		}
	}
	expect(seen).toHaveLength(14);
});

test("out-of-scope evidence, side effects, and late results never become the next turn", async () => {
	for (const invalid of [
		{ ...fixed, basis: ["r99"] },
		{ ...fixed, goalRef: "unissued" },
		{ ...fixed, goalRef: "r3" },
		{ ...fixed, operation: "approve" },
		{ ...fixed, toolCalls: [] },
		{ ...fixed, text: " " },
	]) {
		const outputs: unknown[] = [];
		await expect(
			runScenario(
				pairs.D11("A"),
				async () => invalid,
				(a) => outputs.push(a),
				AbortSignal.timeout(1000),
			),
		).rejects.toThrow();
		expect(outputs).toEqual([]);
	}
	const controller = new AbortController();
	await expect(
		consult(
			pairs.D05("A").records,
			"次は？",
			async () => {
				controller.abort(new Error("cancelled"));
				return fixed;
			},
			controller.signal,
		),
	).rejects.toThrow("cancelled");
});
