import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import {
	capabilityBundleV1,
	createCapabilities,
	kakudoConstraintCheckInput,
	kakudoEffortInput,
	kakudoFermiInput,
	kakudoInformationValueInput,
	kakudoSloInput,
	kakudoSloScenariosInput,
	kakudoSystemEstimateInput,
	kakudoWorkloadEstimateInput,
} from "../../domains/capabilities";
import { strictInputs } from "../../domains/dialogue/service/routed-choice";
import {
	constraintCheckResult,
	effortResult,
	fermiResult,
	fermiTool,
	informationValueResult,
	sloResult,
	sloScenariosResult,
	systemEstimateResult,
	workloadEstimateResult,
	type KakudoPort,
} from "../../domains/kakudo";
import { createToolchainHistory } from "../../domains/toolchain-history";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import {
	createHostAdapterRegistry,
	createSchemaProvider,
	offlineBundleHost,
} from "../toolchain/toolchain-adapters";
import { createInstantRouting } from "../toolchain/toolchain-instant";
import { createToolchainRouting } from "../toolchain/toolchain-routing";
import { createKakudoAdapter } from "./adapter";

const data = {
	slo: {
		p95Ms: 177.3362307312487,
		sloLimitRps: 39.39763206769194,
		serviceLimitMs: 48.9173,
		status: "within",
	},
	effort: {
		wbs: [{ id: "test", name: "受入テスト" }],
		acceptedPersonDays: { p50: 10, p80: null },
		completionCalendarDays: { p50: 14, p80: null },
		acceptanceRate: 0.72,
	},
};
const slo = kakudoSloInput.parse({
	arrivalRps: 30,
	workers: 2,
	serviceMs: 40,
	targetMs: 300,
});
const effort = kakudoEffortInput.parse({
	problem: "在庫CSV出力",
	items: [{ label: "CSV出力", count: null, type: "feature" }],
	teamSize: 2,
	startDate: "2026-12-06",
	acceptance: "在庫一覧と明細が一致する",
	allowAssumptions: true,
});

test("seed adds the three bindings to a fresh or previously seeded catalog and reconnect restores instant routing", async () => {
	for (const priorSeed of [false, true]) {
		const dir = mkdtempSync(join(tmpdir(), "eumenes-kakudo-integration-"));
		const store = openStore(join(dir, "db"), migrations);
		const clientCalls: unknown[] = [];
		let ready = false;
		const envelope = {
			status: "conditional",
			assumptions: [],
			missingInputs: [],
			provenance: { kakudoVersion: "0.1", inputs: {} },
		};
		const client: KakudoPort = {
			projects: [],
			ready: () => ready,
			testPlan: async () => {
				throw new Error("unexpected");
			},
			async slo(input, options) {
				clientCalls.push([input, options.timeout]);
				return sloResult.parse({
					...envelope,
					schemaVersion: "kakudo.mcp.slo-evaluate.v1",
					data: data.slo,
				});
			},
			async effort(input, options) {
				clientCalls.push([input, options.timeout]);
				return effortResult.parse({
					...envelope,
					schemaVersion: "kakudo.mcp.effort-estimate.v1",
					data: data.effort,
					assumptions: ["CSV出力の件数は未確認。1・3・8件を仮置き。"],
				});
			},
		};
		const notCalled = () => {
			throw new Error("unexpected");
		};
		const adapter = createKakudoAdapter(
			{
				startInTransaction: notCalled,
				controlInTransaction: notCalled,
				viewInTransaction: notCalled,
			},
			client,
		);
		try {
			const prior = createCapabilities(store, new Set(["timer"]), {
				bundleHost: offlineBundleHost,
			});
			if (priorSeed) await prior.seed();
			const caps = createCapabilities(store, new Set(["timer", "kakudo"]), {
				bundleHost: offlineBundleHost,
			});
			const bundle = capabilityBundleV1.parse(
				await Bun.file(
					new URL(
						"../../domains/capabilities/bundles/kakudo.bundle.json",
						import.meta.url,
					),
				).json(),
			);
			if (priorSeed) {
				const previous = {
					...bundle,
					definitions: bundle.definitions.filter(
						({ revision }) => typeof revision === "number" && revision <= 2,
					),
				};
				const imported = await store.write((db) =>
					caps.importBundleInTransaction(db, previous, offlineBundleHost()),
				);
				expect(imported.issues).toEqual([]);
			}
			const catalog = () =>
				store.read((db) =>
					caps.toolchainsInTransaction(db).map((item) => item.revisionId),
				);
			const before = catalog();
			await caps.seed();
			const after = catalog();
			expect(
				after.filter((rev) => rev.startsWith("toolchain:kakudo.")).sort(),
			).toEqual([
				"toolchain:kakudo.constraints.check@1",
				"toolchain:kakudo.effort.estimate@3",
				"toolchain:kakudo.fermi.estimate@1",
				"toolchain:kakudo.information.value@1",
				"toolchain:kakudo.slo.evaluate@3",
				"toolchain:kakudo.slo.scenarios@1",
				"toolchain:kakudo.system.estimate@1",
				"toolchain:kakudo.test.plan@3",
				"toolchain:kakudo.workload.estimate@1",
			]);
			for (const revision of before) {
				if (revision.startsWith("toolchain:kakudo."))
					expect(
						store.read((db) =>
							caps.toolchainBindingInTransaction(db, revision, {
								retained: true,
							}),
						),
					).toBeDefined();
				else expect(after).toContain(revision);
			}
			const repeated = await store.write((db) =>
				caps.importBundleInTransaction(db, bundle, offlineBundleHost(), {
					dryRun: true,
				}),
			);
			expect(repeated.issues).toEqual([]);
			expect(repeated.registered).toEqual([]);
			await caps.seed();
			expect(catalog()).toEqual(after);
			const registry = createHostAdapterRegistry([adapter]);
			const schemas = createSchemaProvider(caps);
			const routing = createInstantRouting({
				capabilities: caps,
				registry,
				schemas,
				fallbackAvailable: () => false,
			});
			const workRouting = createToolchainRouting(
				caps,
				createToolchainHistory(store),
				async () => undefined,
				registry,
				schemas,
			);
			const features = () =>
				store.read((db) => workRouting.workIntakeFeaturesInTransaction!(db));
			const sloRoute = () =>
				store.read((db) => routing.run(db, "toolchain:kakudo.slo.evaluate@3"));
			expect(sloRoute()).toBeUndefined();
			expect(features()).toEqual([]);
			ready = true;
			await Bun.sleep(0);
			expect(
				features()
					.map(({ id }) => id)
					.sort(),
			).toEqual([
				"kakudo.constraints.check",
				"kakudo.effort.estimate",
				"kakudo.fermi.estimate",
				"kakudo.information.value",
				"kakudo.slo.evaluate",
				"kakudo.slo.scenarios",
				"kakudo.system.estimate",
				"kakudo.test.plan",
				"kakudo.workload.estimate",
			]);
			const plan = features().find(({ id }) => id === "kakudo.test.plan");
			expect(plan?.summary).toContain("完了時に依頼した会話へ作業報告");
			expect(plan?.summary).toContain("pytest-args.txt を添付");
			const signal = new AbortController().signal;
			expect(await sloRoute()!.run({ ...slo, workers: 0 }, signal)).toEqual({
				ok: false,
				code: "kakudo_invalid_input",
				issues: [{ path: "workers", reason: "too_small" }],
			});
			const judged = await sloRoute()!.run(slo, signal);
			expect(judged.ok && judged.answer).toContain("177.34 ms");
			expect(judged.ok && judged.answer.length).toBeLessThanOrEqual(1200);
			const estimated = await store
				.read((db) => routing.run(db, "toolchain:kakudo.effort.estimate@3"))!
				.run(effort, signal);
			expect(estimated.ok && estimated.answer).toContain("P80 未算出");
			expect(estimated.ok && estimated.answer).toContain("1・3・8件");
			expect(estimated.ok && estimated.answer.length).toBeLessThanOrEqual(1200);
			const needsInputClient: KakudoPort = {
				...client,
				async effort() {
					return effortResult.parse({
						...envelope,
						status: "needs_input",
						data: null,
						schemaVersion: "kakudo.mcp.effort-estimate.v1",
						missingInputs: [
							{
								field: "items.0.count",
								reason: "count_or_assumption",
								choices: [],
							},
						],
					});
				},
			};
			const needsInputAdapter = createKakudoAdapter(
				{
					startInTransaction: notCalled,
					controlInTransaction: notCalled,
					viewInTransaction: notCalled,
				},
				needsInputClient,
			);
			const needsInputResult = await needsInputAdapter.instant!.run(
				"kakudo.effort.estimate",
				{ ...effort, allowAssumptions: false },
				signal,
			);
			expect(needsInputResult.ok).toBe(true);
			expect(needsInputResult.ok && needsInputResult.needsInput).toBe(true);
			expect(needsInputResult.ok && needsInputResult.answer).toContain(
				"CSV出力の件数",
			);
			const verboseClient: KakudoPort = {
				...client,
				async effort() {
					return effortResult.parse({
						...envelope,
						schemaVersion: "kakudo.mcp.effort-estimate.v1",
						data: data.effort,
						assumptions: Array.from(
							{ length: 20 },
							(_, index) =>
								`長い仮定の説明項目${index + 1}：${"あ".repeat(80)}`,
						),
					});
				},
			};
			const verboseAdapter = createKakudoAdapter(
				{
					startInTransaction: notCalled,
					controlInTransaction: notCalled,
					viewInTransaction: notCalled,
				},
				verboseClient,
			);
			const verboseResult = await verboseAdapter.instant!.run(
				"kakudo.effort.estimate",
				effort,
				signal,
			);
			expect(verboseResult.ok).toBe(true);
			expect(verboseResult.ok && verboseResult.answer).toContain("主要作業:");
			expect(
				verboseResult.ok && verboseResult.answer.length,
			).toBeLessThanOrEqual(1150);
			expect(verboseResult.ok && verboseResult.answer.endsWith("…")).toBe(true);
			expect(clientCalls).toEqual([
				[slo, 10_000],
				[effort, 10_000],
			]);
		} finally {
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	}
});

test("all 6 new kakudo input schemas convert cleanly via strictInputs()", () => {
	const schemas = [
		["fermi", kakudoFermiInput],
		["informationValue", kakudoInformationValueInput],
		["constraints", kakudoConstraintCheckInput],
		["sloScenarios", kakudoSloScenariosInput],
		["workload", kakudoWorkloadEstimateInput],
		["systemEstimate", kakudoSystemEstimateInput],
	] as const;
	for (const [name, schema] of schemas) {
		const { $schema: _, ...json } = z.toJSONSchema(schema) as Record<
			string,
			unknown
		>;
		const strict = strictInputs(json);
		expect(strict, `${name} should produce strictInputs`).not.toBeNull();
	}
});

test("new 6 kakudo adapter operations transform inputs, format concise answers, and respect hasTool()", async () => {
	const baseEnvelope = {
		status: "conditional" as const,
		assumptions: ["前提1"],
		missingInputs: [],
		provenance: { kakudoVersion: "0.1", inputs: {} },
	};
	const receivedWire: Record<string, Record<string, unknown>> = {};
	const mockPort: KakudoPort = {
		projects: [],
		ready: () => true,
		hasTool: (name) => name !== fermiTool,
		testPlan: async () => {
			throw new Error("unexpected");
		},
		effort: async () => {
			throw new Error("unexpected");
		},
		slo: async () => {
			throw new Error("unexpected");
		},
		fermi: async (wire) => {
			receivedWire.fermi = wire;
			return fermiResult.parse({
				...baseEnvelope,
				schemaVersion: "kakudo.mcp.fermi-estimate.v1",
				data: {
					scope: "月間API売上",
					unit: "円/月",
					methods: [
						{
							name: "ボトムアップ",
							central: 1_000_000,
							distribution: {
								p10: 800_000,
								p50: 1_050_000,
								p90: 1_400_000,
								min: 720_000,
								max: 1_800_000,
							},
							sensitivity: [
								{
									id: "users",
									label: "有料ユーザー数",
									atLow: 800_000,
									atHigh: 1_500_000,
									span: 700_000,
								},
							],
						},
					],
					scenarios: [],
				},
			});
		},
		informationValue: async (wire) => {
			receivedWire.iv = wire;
			return informationValueResult.parse({
				...baseEnvelope,
				schemaVersion: "kakudo.mcp.information-value.v1",
				data: {
					title: "認証選定",
					unit: "万円",
					baseline: {
						recommendedActionId: "buy",
						recommendedActionLabel: "SaaS",
						expectedCost: 180,
						perfectInfoCost: 132,
						evpi: 48,
					},
					recommendation: {
						kind: "study",
						studyId: "poc",
						studyTitle: "簡易PoC",
						expectedTotalCost: 155,
						lowerBound: 155,
						researchCost: 15,
						netBenefitVsNow: 25,
						exhaustive: true,
					},
					studies: [
						{
							id: "poc",
							title: "簡易PoC",
							status: "ready",
							cost: 15,
							days: 5,
							evsi: 40,
							netBenefit: 25,
						},
					],
					policyRanking: [
						{
							kind: "study",
							id: "poc",
							label: "簡易PoC",
							expectedTotalCost: 155,
							netBenefitVsNow: 25,
						},
					],
				},
			});
		},
		checkConstraints: async (wire) => {
			receivedWire.constraints = wire;
			return constraintCheckResult.parse({
				...baseEnvelope,
				schemaVersion: "kakudo.mcp.constraint-check.v1",
				data: {
					title: "予算制約",
					costUnit: "円",
					diagnosisStatus: "conflict",
					proof: "UNSAT",
					conflictsComplete: true,
					conflicts: [{ requirement_ids: ["R01", "R02"] }],
					repair: {
						total_cost: 50000,
						changes: [
							{ requirement_id: "R01", action: "relax", new_value: 150000 },
						],
					},
					alternatives: [],
					singleChanges: [],
				},
			});
		},
		sloScenarios: async (wire) => {
			receivedWire.slo = wire;
			return sloScenariosResult.parse({
				...baseEnvelope,
				schemaVersion: "kakudo.mcp.slo-scenarios.v1",
				data: {
					mode: "analytical",
					baseline: {
						arrivalRps: 30,
						workers: 2,
						serviceMs: 40,
						targetMs: 300,
						capacityRps: 50,
						utilization: 0.6,
						p95Ms: 177.34,
						sloLimitRps: 39.4,
						serviceLimitMs: 48.92,
						status: "within",
						minWorkersForSlo: 2,
					},
					scenarios: [
						{
							id: "w3",
							label: "3ワーカー",
							metrics: {
								arrivalRps: 30,
								workers: 3,
								serviceMs: 40,
								targetMs: 300,
								capacityRps: 75,
								utilization: 0.4,
								p95Ms: 125.84,
								sloLimitRps: 64.13,
								serviceLimitMs: 70,
								status: "within",
								minWorkersForSlo: 2,
							},
						},
					],
					serviceRange: [],
				},
			});
		},
		workload: async (wire) => {
			receivedWire.workload = wire;
			return workloadEstimateResult.parse({
				...baseEnvelope,
				schemaVersion: "kakudo.mcp.workload-estimate.v1",
				data: {
					name: "order-api",
					source: "synthetic",
					estimateStatus: "conditional",
					apiCount: 1,
					sqlSites: 0,
					estimates: {
						peak_rps: {
							unit: "RPS",
							mean: 10,
							p50: 9,
							p80: 12,
							p90: 15,
							min: 4,
							max: 25,
						},
					},
					unverified: ["実測未実施"],
				},
			});
		},
		systemEstimate: async (wire) => {
			receivedWire.system = wire;
			return systemEstimateResult.parse({
				...baseEnvelope,
				schemaVersion: "kakudo.mcp.system-estimate.v2",
				data: {
					projectId: "csv",
					versionId: "1",
					engine: "v2",
					scenarioId: "base",
					start: "2026-12-21",
					validUntil: null,
					currency: "JPY",
					effortUnit: "人時",
					durationUnit: "暦日",
					cost: 120000,
					totalCost: 125000,
					spent: 120000,
					hours: 12,
					inputTokens: 10000,
					cachedTokens: 0,
					outputTokens: 2500,
					totalTokens: 12500,
					aiCost: 5000,
					agentHours: 1,
					tokenMode: "base",
					days: 2,
					finish: "2026-12-22",
					feasible: true,
					acceptance: "ok",
					reasons: [],
					requirements: ["R01"],
				},
			});
		},
	};
	const notCalled = () => {
		throw new Error("unexpected");
	};
	const adapter = createKakudoAdapter(
		{
			startInTransaction: notCalled,
			controlInTransaction: notCalled,
			viewInTransaction: notCalled,
		},
		mockPort,
	);
	const signal = new AbortController().signal;
	expect(
		await adapter.instant!.run(
			"kakudo.fermi.estimate",
			{
				scope: "売上",
				unit: "円/月",
				methods: [
					{
						name: "m",
						assumptions: [
							{ id: "u", label: "u", unit: "人", low: 1, base: 2, high: 3 },
						],
						steps: [
							{
								id: "s",
								label: "s",
								unit: "円/月",
								op: "multiply",
								inputs: ["u", "u"],
							},
						],
					},
				],
			},
			signal,
		),
	).toEqual({ ok: false, code: "kakudo_operation_unavailable" });

	const cRes = await adapter.instant!.run(
		"kakudo.constraints.check",
		{
			problem: {
				cost_unit: "円",
				variables: [{ id: "budget", unit: "円", min: 0, max: 500000 }],
				requirements: [
					{
						id: "R01",
						statement: "上限",
						classification: "relaxable",
						bound: { variable: "budget", operator: "<=", value: 100000 },
						relax: { limit: 200000, cost_per_unit: 1 },
					},
				],
			},
		},
		signal,
	);
	expect(cRes.ok && cRes.answer).toContain("UNSAT");
	expect(
		(receivedWire.constraints as { problem: { version: number } }).problem
			.version,
	).toBe(1);
	expect(
		(
			receivedWire.constraints as {
				problem: { requirements: Array<{ class: string }> };
			}
		).problem.requirements[0]!.class,
	).toBe("relaxable");
	const sRes = await adapter.instant!.run(
		"kakudo.slo.scenarios",
		{
			baseline: { arrivalRps: 30, workers: 2, serviceMs: 40, targetMs: 300 },
			scenarios: [{ id: "w3", label: "3ワーカー", workers: 3 }],
		},
		signal,
	);
	expect(sRes.ok && sRes.answer).toContain("最小必要ワーカー 2台");
	expect(sRes.ok && sRes.answer.length).toBeLessThanOrEqual(1150);
	const wRes = await adapter.instant!.run(
		"kakudo.workload.estimate",
		{
			synthetic: { name: "order-api", operations: [{ name: "create_order" }] },
			limits: [{ key: "daily_users", low: 500, base: 1000, high: 2000 }],
		},
		signal,
	);
	expect(wRes.ok && wRes.answer).toContain("peak_rps");
	expect(
		(receivedWire.workload as { limits: Record<string, unknown> }).limits
			.daily_users,
	).toEqual({ low: 500, base: 1000, high: 2000 });
	const sysRes = await adapter.instant!.run(
		"kakudo.system.estimate",
		{
			title: "CSV",
			scope: "CSV出力",
			startDate: "2026-12-21",
			requirements: [{ label: "CSV", acceptance: "一致" }],
			work: [
				{
					stage: "build",
					label: "実装",
					count: { low: 1, base: 1, high: 1 },
					hoursPerItem: { low: 4, base: 6, high: 10 },
				},
			],
		},
		signal,
	);
	expect(sysRes.ok && sysRes.answer).toContain("120,000 円");
	expect((receivedWire.system as { schemaVersion: number }).schemaVersion).toBe(
		2,
	);
});
