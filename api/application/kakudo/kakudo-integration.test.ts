import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	capabilityBundleV1,
	createCapabilities,
	kakudoEffortInput,
	kakudoSloInput,
} from "../../domains/capabilities";
import { effortResult, type KakudoPort, sloResult } from "../../domains/kakudo";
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
				"toolchain:kakudo.effort.estimate@3",
				"toolchain:kakudo.slo.evaluate@3",
				"toolchain:kakudo.test.plan@3",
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
				"kakudo.effort.estimate",
				"kakudo.slo.evaluate",
				"kakudo.test.plan",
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
