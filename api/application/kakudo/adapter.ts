import {
	kakudoEffortInput,
	kakudoSloInput,
	type EffortInput,
	type SloInput,
} from "../../domains/capabilities";
import {
	type EffortResult,
	type KakudoPort,
	type SloResult,
	testPlanResult,
} from "../../domains/kakudo";
import type {
	DomainAdapter,
	TaskLifecyclePort,
} from "../../domains/tool-runtime";

export const KAKUDO_ADAPTER = "adapter:kakudo@1";
export const kakudoDomainSchemas = {
	"domain:kakudo.test-plan@1": testPlanResult,
};
const EFFORT = "kakudo.effort.estimate";
const SLO = "kakudo.slo.evaluate";

export function describeKakudoAdapter(): ReturnType<DomainAdapter["describe"]> {
	return {
		owner: "kakudo",
		availability: "availability:kakudo@1",
		operations: new Map([
			[EFFORT, { inputSchemaRef: "builtin:kakudoEffortInput", effect: "read" }],
			[SLO, { inputSchemaRef: "builtin:kakudoSloInput", effect: "read" }],
		]),
		queries: new Set(),
		inputAdapters: new Map(),
		projections: new Set(),
		task: true,
		instant: true,
	};
}

const number = (value: number) =>
	value !== 0 && (Math.abs(value) < 0.005 || Math.abs(value) >= 1e6)
		? value.toPrecision(4)
		: new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 2 }).format(
				value,
			);

function valueWithUnit(
	value: number | null,
	unit: string,
	whenNull = "未算出",
) {
	return value === null ? whenNull : `${number(value)} ${unit}`;
}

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
		.join("\n")
		.slice(0, 1900);
}

function effortAnswer(input: EffortInput, result: EffortResult) {
	if (result.status === "needs_input") return missingAnswer(result, input);
	const {
		acceptedPersonDays: effort,
		completionCalendarDays: days,
		acceptanceRate,
		wbs,
	} = result.data;
	const p80 = acceptanceRate < 0.8 ? "未算出（到達率80%未満）" : "未算出";
	const tasks = wbs
		.slice(0, 5)
		.map(({ id, name }) => (typeof name === "string" ? name : id).slice(0, 65));
	const scope = input.items
		.slice(0, 5)
		.map(
			({ label, count }) =>
				`${label.slice(0, 55)}（${count == null ? "件数未確認" : `${count}件`}）`,
		);
	const lines = [
		`工数の概算（従来開発、${input.teamSize} 人、${input.startDate} 起算）`,
		`対象は ${scope.join("、")}${input.items.length > scope.length ? ` ほか ${input.items.length - scope.length} 項目` : ""}。受入条件は ${input.acceptance.slice(0, 200).replace(/[。！？\s]+$/u, "")}。`,
		`工数は P50 ${valueWithUnit(effort.p50, "人日")}、P80 ${valueWithUnit(effort.p80, "人日", p80)}。`,
		`期間は P50 ${valueWithUnit(days.p50, "暦日")}、P80 ${valueWithUnit(days.p80, "暦日", p80)}。受入到達率は全試行の ${number(acceptanceRate * 100)}%。`,
		`主要作業は ${tasks.join("、")}${wbs.length > tasks.length ? ` ほか ${wbs.length - tasks.length} 件` : ""}。`,
		"Kakudo 同梱の合成人材・単位工数による試算です。土日は休みです。",
	];
	const assumptions = result.assumptions.filter(
		(line) => !line.startsWith("既存の従来開発用"),
	);
	if (assumptions.length) lines.push(...assumptions);
	return lines.join("\n").slice(0, 1950);
}

const sloLabels = {
	within: "目標内です",
	exceeds: "目標を超えます",
	saturated: "想定負荷で飽和します",
	unattainable: "待ち時間がゼロでも目標に届きません",
};

function sloAnswer(input: SloInput, result: SloResult) {
	if (result.status === "needs_input") return missingAnswer(result);
	const { data } = result;
	return [
		`負荷 ${number(input.arrivalRps)} RPS、ワーカー ${input.workers} 基、平均占有時間 ${number(input.serviceMs)} ms、p95 目標 ${number(input.targetMs)} ms で試算しました。`,
		`モデル上は${sloLabels[data.status]}。p95 は ${valueWithUnit(data.p95Ms, "ms", "算出不能（飽和）")}、目標を守れる負荷上限は ${valueWithUnit(data.sloLimitRps, "RPS", "達成不能")} です。`,
		`この負荷で許容される平均占有時間は ${number(data.serviceLimitMs)} ms です。ポアソン到着・指数サービス時間を仮定しています。`,
	].join("\n");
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
							return { ok: false, code: "kakudo_invalid_input" };
						const result = await client.effort(input.data, options);
						context?.assertCurrent?.();
						return { ok: true, answer: effortAnswer(input.data, result) };
					}
					if (operation === SLO) {
						const input = kakudoSloInput.safeParse(raw);
						if (!input.success)
							return { ok: false, code: "kakudo_invalid_input" };
						const result = await client.slo(input.data, options);
						context?.assertCurrent?.();
						return { ok: true, answer: sloAnswer(input.data, result) };
					}
					return { ok: false, code: "kakudo_operation_unavailable" };
				} catch (error) {
					signal.throwIfAborted();
					const code =
						error instanceof Error && /^kakudo_[a-z_]+$/.test(error.message)
							? error.message
							: "kakudo_call_failed";
					return { ok: false, code };
				}
			},
		},
	};
}
