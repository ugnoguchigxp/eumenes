import type { z } from "zod";
import {
	kakudoConstraintCheckInput,
	kakudoEffortInput,
	kakudoFermiInput,
	kakudoInformationValueInput,
	kakudoSloInput,
	kakudoSloScenariosInput,
	kakudoSystemEstimateInput,
	kakudoWorkloadEstimateInput,
	type EffortInput,
	type SloInput,
} from "../../domains/capabilities";
import {
	constraintCheckTool,
	fermiTool,
	informationValueTool,
	sloScenariosTool,
	systemEstimateTool,
	testPlanResult,
	workloadEstimateTool,
	type EffortResult,
	type KakudoPort,
	type SloResult,
} from "../../domains/kakudo";
import type {
	DomainAdapter,
	InstantIssue,
	TaskLifecyclePort,
} from "../../domains/tool-runtime";
import {
	clipSummary,
	constraintCheckAnswer,
	fermiAnswer,
	formatNumber,
	informationValueAnswer,
	sloScenariosAnswer,
	systemEstimateAnswer,
	toConstraintCheckWire,
	toFermiWire,
	toInformationValueWire,
	toSloScenariosWire,
	toSystemEstimateWire,
	toWorkloadWire,
	valueWithUnit,
	workloadAnswer,
} from "./calc-formatters";
import { KakudoToolError } from "./mcp-client";

export const KAKUDO_ADAPTER = "adapter:kakudo@1";
export const kakudoDomainSchemas = {
	"domain:kakudo.test-plan@1": testPlanResult,
};
const EFFORT = "kakudo.effort.estimate";
const SLO = "kakudo.slo.evaluate";
const FERMI = "kakudo.fermi.estimate";
const INFO_VALUE = "kakudo.information.value";
const CONSTRAINTS = "kakudo.constraints.check";
const SLO_SCENARIOS = "kakudo.slo.scenarios";
const WORKLOAD = "kakudo.workload.estimate";
const SYSTEM_ESTIMATE = "kakudo.system.estimate";

export function describeKakudoAdapter(): ReturnType<DomainAdapter["describe"]> {
	return {
		owner: "kakudo",
		availability: "availability:kakudo@1",
		operations: new Map([
			[EFFORT, { inputSchemaRef: "builtin:kakudoEffortInput", effect: "read" }],
			[SLO, { inputSchemaRef: "builtin:kakudoSloInput", effect: "read" }],
			[FERMI, { inputSchemaRef: "builtin:kakudoFermiInput", effect: "read" }],
			[
				INFO_VALUE,
				{
					inputSchemaRef: "builtin:kakudoInformationValueInput",
					effect: "read",
				},
			],
			[
				CONSTRAINTS,
				{
					inputSchemaRef: "builtin:kakudoConstraintCheckInput",
					effect: "read",
				},
			],
			[
				SLO_SCENARIOS,
				{ inputSchemaRef: "builtin:kakudoSloScenariosInput", effect: "read" },
			],
			[
				WORKLOAD,
				{
					inputSchemaRef: "builtin:kakudoWorkloadEstimateInput",
					effect: "read",
				},
			],
			[
				SYSTEM_ESTIMATE,
				{
					inputSchemaRef: "builtin:kakudoSystemEstimateInput",
					effect: "read",
				},
			],
		]),
		queries: new Set(),
		inputAdapters: new Map(),
		projections: new Set(),
		task: true,
		instant: true,
	};
}

const number = formatNumber;

function missingAnswer(
	result: { missingInputs: ReadonlyArray<{ field: string; reason: string }> },
	input?: EffortInput,
) {
	return result.missingInputs
		.map(({ field, reason }) => {
			const item = /^items\.(\d+)\./.exec(field);
			const label = item ? input?.items[Number(item[1])]?.label : undefined;
			if (reason === "count_or_assumption")
				return `${label ?? "対象"}の件数を教えてください。概算なら 1・3・8 件を仮置きできます。`;
			if (reason === "complexity_detail")
				return `${label ?? "対象"}の複雑さに影響する条件を教えてください。`;
			if (reason === "dependency_detail")
				return "待つ相手と、必要な回答や承認を教えてください。";
			return `${field} の条件を確認してください。`;
		})
		.join("\n");
}

function zodIssues(error: z.ZodError): InstantIssue[] {
	return error.issues.slice(0, 8).map((issue) => ({
		path: issue.path.map(String).join(".") || "inputs",
		reason: issue.code,
	}));
}

function effortAnswer(
	input: EffortInput,
	result: EffortResult,
): { answer: string; needsInput?: true } {
	if (result.status === "needs_input")
		return {
			answer: clipSummary(missingAnswer(result, input)),
			needsInput: true,
		};
	const {
		acceptedPersonDays: effort,
		completionCalendarDays: days,
		acceptanceRate,
		wbs,
	} = result.data;
	const p80 = acceptanceRate < 0.8 ? "未算出（到達率80%未満）" : "未算出";
	const tasks = wbs
		.slice(0, 5)
		.map(({ id, name }) => (typeof name === "string" ? name : id).slice(0, 55));
	const scope = input.items
		.slice(0, 5)
		.map(
			({ label, count }) =>
				`${label.slice(0, 45)}（${count == null ? "件数未確認" : `${count}件`}）`,
		);
	const lines = [
		`結論: 工数 P50 ${valueWithUnit(effort.p50, "人日")} / P80 ${valueWithUnit(effort.p80, "人日", p80)}、期間 P50 ${valueWithUnit(days.p50, "暦日")} / P80 ${valueWithUnit(days.p80, "暦日", p80)}（到達率 ${number(acceptanceRate * 100)}%）`,
		`条件: 従来開発・${input.teamSize} 人・${input.startDate} 起算。対象は ${scope.join("、")}${input.items.length > scope.length ? ` ほか ${input.items.length - scope.length} 項目` : ""}。受入: ${input.acceptance.slice(0, 140).replace(/[。！？\s]+$/u, "")}。`,
	];
	if (tasks.length)
		lines.push(
			`主要作業: ${tasks.join("、")}${wbs.length > tasks.length ? ` ほか ${wbs.length - tasks.length} 件` : ""}`,
		);
	const assumptions = result.assumptions.filter(
		(line) => !line.startsWith("既存の従来開発用"),
	);
	lines.push(
		assumptions.length
			? `前提・仮置き: Kakudo 同梱の合成人材・単位工数（土日休み）。${assumptions.join(" / ")}`
			: "前提・仮置き: Kakudo 同梱の合成人材・単位工数（土日休み）。",
	);
	return { answer: clipSummary(lines.join("\n")) };
}

const sloLabels = {
	within: "目標内です",
	exceeds: "目標を超えます",
	saturated: "想定負荷で飽和します",
	unattainable: "待ち時間がゼロでも目標に届きません",
};

function sloAnswer(
	input: SloInput,
	result: SloResult,
): { answer: string; needsInput?: true } {
	if (result.status === "needs_input")
		return { answer: clipSummary(missingAnswer(result)), needsInput: true };
	const { data } = result;
	return {
		answer: clipSummary(
			[
				`結論: モデル上は${sloLabels[data.status]}（p95 ${valueWithUnit(data.p95Ms, "ms", "算出不能（飽和）")}、負荷上限 ${valueWithUnit(data.sloLimitRps, "RPS", "達成不能")}）`,
				`条件: ${number(input.arrivalRps)} RPS・ワーカー ${input.workers} 基・平均占有 ${number(input.serviceMs)} ms・p95 目標 ${number(input.targetMs)} ms`,
				`許容値: この負荷での平均占有時間上限は ${number(data.serviceLimitMs)} ms`,
				"前提: ポアソン到着・指数サービス時間、同等な並列ワーカーを仮定したモデル試算。",
			].join("\n"),
		),
	};
}

export function createKakudoAdapter(
	task: TaskLifecyclePort,
	client?: KakudoPort,
): DomainAdapter {
	return {
		ref: KAKUDO_ADAPTER,
		describe: describeKakudoAdapter,
		availableInTransaction: () => client?.ready() === true,
		snapshotInTransaction: () => null,
		invokeInTransaction() {
			throw new Error("kakudo_operation_unavailable");
		},
		readInTransaction: () => null,
		sourceInTransaction: () => null,
		targetInput: () => ({}),
		task,
		instant: {
			async run(operation, raw, signal, context) {
				if (!client?.ready()) return { ok: false, code: "kakudo_unavailable" };
				const options = { signal, timeout: 10_000 };
				try {
					context?.assertCurrent?.();
					if (operation === EFFORT) {
						const input = kakudoEffortInput.safeParse(raw);
						if (!input.success)
							return {
								ok: false,
								code: "kakudo_invalid_input",
								issues: zodIssues(input.error),
							};
						const result = await client.effort(input.data, options);
						context?.assertCurrent?.();
						return { ok: true, ...effortAnswer(input.data, result) };
					}
					if (operation === SLO) {
						const input = kakudoSloInput.safeParse(raw);
						if (!input.success)
							return {
								ok: false,
								code: "kakudo_invalid_input",
								issues: zodIssues(input.error),
							};
						const result = await client.slo(input.data, options);
						context?.assertCurrent?.();
						return { ok: true, ...sloAnswer(input.data, result) };
					}
					const optionalRun = async <S, R>(
						toolName: string,
						schema: z.ZodType<S>,
						call:
							| ((
									wire: Record<string, unknown>,
									opts: { signal: AbortSignal; timeout: number },
							  ) => Promise<R>)
							| undefined,
						toWire: (data: S) => Record<string, unknown>,
						format: (res: R) => { answer: string; needsInput?: true },
						timeout = 15_000,
					) => {
						if (!call || client.hasTool?.(toolName) === false)
							return {
								ok: false as const,
								code: "kakudo_operation_unavailable",
							};
						const parsed = schema.safeParse(raw);
						if (!parsed.success)
							return {
								ok: false as const,
								code: "kakudo_invalid_input",
								issues: zodIssues(parsed.error),
							};
						const result = await call(toWire(parsed.data), { signal, timeout });
						context?.assertCurrent?.();
						return { ok: true as const, ...format(result) };
					};
					if (operation === FERMI)
						return await optionalRun(
							fermiTool,
							kakudoFermiInput,
							client.fermi,
							toFermiWire,
							fermiAnswer,
						);
					if (operation === INFO_VALUE)
						return await optionalRun(
							informationValueTool,
							kakudoInformationValueInput,
							client.informationValue,
							toInformationValueWire,
							informationValueAnswer,
						);
					if (operation === CONSTRAINTS)
						return await optionalRun(
							constraintCheckTool,
							kakudoConstraintCheckInput,
							client.checkConstraints,
							toConstraintCheckWire,
							constraintCheckAnswer,
							35_000,
						);
					if (operation === SLO_SCENARIOS)
						return await optionalRun(
							sloScenariosTool,
							kakudoSloScenariosInput,
							client.sloScenarios,
							toSloScenariosWire,
							sloScenariosAnswer,
						);
					if (operation === WORKLOAD)
						return await optionalRun(
							workloadEstimateTool,
							kakudoWorkloadEstimateInput,
							client.workload,
							toWorkloadWire,
							workloadAnswer,
							65_000,
						);
					if (operation === SYSTEM_ESTIMATE)
						return await optionalRun(
							systemEstimateTool,
							kakudoSystemEstimateInput,
							client.systemEstimate,
							toSystemEstimateWire,
							systemEstimateAnswer,
						);
					return { ok: false, code: "kakudo_operation_unavailable" };
				} catch (error) {
					signal.throwIfAborted();
					const code =
						error instanceof Error && /^kakudo_[a-z_]+$/.test(error.message)
							? error.message
							: "kakudo_call_failed";
					if (error instanceof KakudoToolError && error.issues?.length)
						return { ok: false, code, issues: error.issues };
					return { ok: false, code };
				}
			},
		},
	};
}
