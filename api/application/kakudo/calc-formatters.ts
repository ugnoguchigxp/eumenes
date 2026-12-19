import type {
	KakudoConstraintCheckInput,
	KakudoFermiInput,
	KakudoInformationValueInput,
	KakudoSloScenariosInput,
	KakudoSystemEstimateInput,
	KakudoWorkloadEstimateInput,
} from "../../domains/capabilities";
import type {
	ConstraintCheckResult,
	FermiResult,
	InformationValueResult,
	SloScenariosResult,
	SystemEstimateResult,
	WorkloadEstimateResult,
} from "../../domains/kakudo";

export const INSTANT_SUMMARY_LIMIT = 1150;

export const formatNumber = (value: number) =>
	value !== 0 && (Math.abs(value) < 0.005 || Math.abs(value) >= 1e6)
		? value.toPrecision(4)
		: new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 2 }).format(
				value,
			);

export function valueWithUnit(
	value: number | null | undefined,
	unit: string,
	whenNull = "未算出",
) {
	return value == null ? whenNull : `${formatNumber(value)} ${unit}`;
}

export function clipSummary(text: string) {
	return text.length > INSTANT_SUMMARY_LIMIT
		? `${text.slice(0, INSTANT_SUMMARY_LIMIT - 1)}…`
		: text;
}

function dropEmpty(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(dropEmpty);
	if (!value || typeof value !== "object") return value;
	const out: Record<string, unknown> = {};
	for (const [key, item] of Object.entries(value))
		if (item !== undefined && item !== null) out[key] = dropEmpty(item);
	return out;
}

function missingText(
	missingInputs: ReadonlyArray<{ field: string; reason: string }>,
) {
	return clipSummary(
		missingInputs
			.map(({ field, reason }) => `${field}（${reason}）の確認が必要です。`)
			.join("\n"),
	);
}

export function toFermiWire(input: KakudoFermiInput): Record<string, unknown> {
	return dropEmpty({
		scope: input.scope,
		unit: input.unit,
		methods: input.methods,
		scenarios: input.scenarios?.map((s) => ({
			id: s.id,
			label: s.label,
			...(s.methodIndex !== undefined ? { methodIndex: s.methodIndex } : {}),
			overrides: Object.fromEntries(
				s.overrides.map(({ id, low, base, high }) => [id, { low, base, high }]),
			),
		})),
		checks: input.checks,
	}) as Record<string, unknown>;
}

export function toInformationValueWire(
	input: KakudoInformationValueInput,
): Record<string, unknown> {
	return dropEmpty(input) as Record<string, unknown>;
}

export function toConstraintCheckWire(
	input: KakudoConstraintCheckInput,
): Record<string, unknown> {
	return dropEmpty({
		problem: {
			version: 1,
			...(input.problem.title != null ? { title: input.problem.title } : {}),
			cost_unit: input.problem.cost_unit,
			variables: input.problem.variables,
			requirements: input.problem.requirements.map(
				({ classification, ...rest }) => ({
					...rest,
					class: classification,
				}),
			),
		},
		timeLimitMs: input.timeLimitMs,
		maxConflicts: input.maxConflicts,
		alternatives: input.alternatives,
		hardOverrides: input.hardOverrides,
	}) as Record<string, unknown>;
}

export function toSloScenariosWire(
	input: KakudoSloScenariosInput,
): Record<string, unknown> {
	return dropEmpty(input) as Record<string, unknown>;
}

export function toWorkloadWire(
	input: KakudoWorkloadEstimateInput,
): Record<string, unknown> {
	return dropEmpty({
		projectId: input.projectId,
		source: input.source,
		extraSources: input.extraSources,
		scanSeconds: input.scanSeconds,
		synthetic: input.synthetic,
		preset: input.preset,
		limits: input.limits
			? Object.fromEntries(
					input.limits.map(({ key, low, base, high }) => [
						key,
						{ low, base, high },
					]),
				)
			: undefined,
		database: input.database,
		trials: input.trials,
		seed: input.seed,
		referenceItems: input.referenceItems,
		includeProfile: false,
	}) as Record<string, unknown>;
}

export function toSystemEstimateWire(
	input: KakudoSystemEstimateInput,
): Record<string, unknown> {
	const { confirmed, validUntil, answers, ...draftRest } = input;
	return dropEmpty({
		schemaVersion: 2,
		draft: {
			...draftRest,
			...(answers?.length
				? {
						answers: Object.fromEntries(
							answers.map(({ questionId, choice }) => [questionId, choice]),
						),
					}
				: {}),
		},
		confirmed,
		validUntil,
	}) as Record<string, unknown>;
}

export function fermiAnswer(result: FermiResult): {
	answer: string;
	needsInput?: true;
} {
	if (result.status === "needs_input")
		return { answer: missingText(result.missingInputs), needsInput: true };
	const { data } = result;
	const primary = data.methods[0];
	if (!primary) return { answer: "計算結果が空でした。" };
	const d = primary.distribution;
	const lines = [
		`結論: ${data.scope} の推定は P50 ${valueWithUnit(d.p50, data.unit)}（P10 ${formatNumber(d.p10)}〜P90 ${formatNumber(d.p90)} ${data.unit}、中央値計算 ${formatNumber(primary.central)} ${data.unit}）`,
	];
	if (primary.sensitivity.length) {
		const top = primary.sensitivity
			.slice(0, 3)
			.map((s) => `${s.label}（幅 ${formatNumber(s.span)}）`);
		lines.push(`感度上位: ${top.join("、")}`);
	}
	if (data.methods.length > 1 && data.methodComparison) {
		const second = data.methods[1]!;
		const cmp = data.methodComparison;
		lines.push(
			`2手法比較: ${primary.name} P50 ${formatNumber(d.p50)} vs ${second.name} P50 ${formatNumber(second.distribution.p50)}（差 ${formatNumber(cmp.delta)}、範囲${cmp.rangesOverlap ? "重複あり" : "重複なし"}）`,
		);
	}
	if (data.scenarios.length) {
		const items = data.scenarios
			.slice(0, 4)
			.map(
				(s) =>
					`${s.label}: P50 ${formatNumber(s.distribution.p50)} ${data.unit}（基準比 ${s.delta >= 0 ? "+" : ""}${formatNumber(s.delta)}）`,
			);
		lines.push(`シナリオ比較: ${items.join(" / ")}`);
	}
	lines.push("前提: 三角分布モンテカルロ試算・単位整合検証済み。");
	return { answer: clipSummary(lines.join("\n")) };
}

const ivStatusLabels: Record<string, string> = {
	ready: "実施可",
	late: "期限超過",
	overBudget: "予算超過",
	uninformative: "情報利得なし",
	overlap: "重複",
	observed: "観測済み",
	pending: "保留",
};

export function informationValueAnswer(result: InformationValueResult): {
	answer: string;
	needsInput?: true;
} {
	if (result.status === "needs_input")
		return { answer: missingText(result.missingInputs), needsInput: true };
	const { data } = result;
	const rec = data.recommendation;
	const recText =
		rec.kind === "study"
			? `まず調査「${rec.studyTitle ?? rec.studyId}」を実施`
			: rec.kind === "decision"
				? `直ちに「${rec.actionLabel ?? rec.actionId}」を選択`
				: "追加確認が必要";
	const lines = [
		`結論: ${data.title} — ${recText}（期待総コスト ${valueWithUnit(rec.expectedTotalCost, data.unit)}、即時決定比の純便益 ${formatNumber(rec.netBenefitVsNow)} ${data.unit}）`,
		`基準: 調査なし推奨「${data.baseline.recommendedActionLabel}」（期待コスト ${formatNumber(data.baseline.expectedCost)} ${data.unit}、完全情報価値 EVPI ${formatNumber(data.baseline.evpi)} ${data.unit}）`,
	];
	if (data.studies.length) {
		const list = data.studies
			.slice(0, 4)
			.map(
				(s) =>
					`${s.title}（${ivStatusLabels[s.status] ?? s.status}・費用 ${formatNumber(s.cost)}・EVSI ${s.evsi == null ? "—" : formatNumber(s.evsi)}・純便益 ${s.netBenefit == null ? "—" : formatNumber(s.netBenefit)}）`,
			);
		lines.push(`調査評価: ${list.join(" / ")}`);
	}
	return { answer: clipSummary(lines.join("\n")) };
}

const diagnosisLabels: Record<string, string> = {
	consistent: "両立します（矛盾なし）",
	conflict: "矛盾しています",
	escalation_required: "緩和・削除だけでは解消できず、要件見直しが必要です",
	unknown: "制限時間内に確定できませんでした",
};

function describeConflict(raw: Record<string, unknown>) {
	const ids = Array.isArray(raw.requirement_ids)
		? raw.requirement_ids.map(String)
		: Array.isArray(raw.requirements)
			? raw.requirements.map((item) =>
					item && typeof item === "object"
						? String((item as { id?: unknown }).id ?? item)
						: String(item),
				)
			: [];
	return ids.length ? `[${ids.join(", ")}]` : "（詳細IDなし）";
}

function describeRepair(repair: Record<string, unknown> | null) {
	if (!repair) return undefined;
	const cost =
		typeof repair.total_cost === "number"
			? formatNumber(repair.total_cost)
			: typeof repair.cost === "number"
				? formatNumber(repair.cost)
				: undefined;
	const changes = Array.isArray(repair.changes) ? repair.changes : [];
	const labels = changes.slice(0, 4).map((c) => {
		if (!c || typeof c !== "object") return String(c);
		const r = c as Record<string, unknown>;
		return `${String(r.requirement_id ?? r.id ?? "?")}:${String(r.action ?? r.kind ?? "change")}${r.new_value !== undefined ? `→${String(r.new_value)}` : r.value !== undefined ? `→${String(r.value)}` : ""}`;
	});
	return `${cost ? `最小コスト ${cost} ` : ""}${labels.join("、")}`.trim();
}

export function constraintCheckAnswer(result: ConstraintCheckResult): {
	answer: string;
	needsInput?: true;
} {
	if (result.status === "needs_input")
		return { answer: missingText(result.missingInputs), needsInput: true };
	const { data } = result;
	const lines = [
		`結論: ${data.title ? `${data.title} — ` : ""}${diagnosisLabels[data.diagnosisStatus] ?? data.diagnosisStatus}${data.proof ? `（証明: ${data.proof}）` : ""}`,
	];
	if (data.conflicts.length) {
		lines.push(
			`最小矛盾集合: ${data.conflicts.slice(0, 3).map(describeConflict).join(" / ")}${data.conflictsComplete ? "" : "（一部探索）"}`,
		);
	}
	const repairSummary = describeRepair(data.repair);
	if (repairSummary)
		lines.push(`修正案（単位: ${data.costUnit}）: ${repairSummary}`);
	if (data.alternatives.length)
		lines.push(`代替案: 他 ${data.alternatives.length} 件あり`);
	return { answer: clipSummary(lines.join("\n")) };
}

const sloLabels: Record<string, string> = {
	within: "目標内",
	exceeds: "超過",
	saturated: "飽和",
	unattainable: "達成不能",
};

export function sloScenariosAnswer(result: SloScenariosResult): {
	answer: string;
	needsInput?: true;
} {
	if (result.status === "needs_input")
		return { answer: missingText(result.missingInputs), needsInput: true };
	const { data } = result;
	const lines: string[] = [];
	if (data.baseline) {
		const b = data.baseline;
		lines.push(
			`結論（基準）: ${sloLabels[b.status] ?? b.status}（p95 ${valueWithUnit(b.p95Ms, "ms", "飽和")}、負荷上限 ${valueWithUnit(b.sloLimitRps, "RPS", "達成不能")}、${b.workers}台・${formatNumber(b.arrivalRps)} RPS・平均 ${formatNumber(b.serviceMs)} ms・目標 ${formatNumber(b.targetMs)} ms${b.minWorkersForSlo != null ? `、最小必要ワーカー ${b.minWorkersForSlo}台` : ""}）`,
		);
	} else {
		lines.push("結論: シナリオ比較結果");
	}
	if (data.scenarios.length) {
		const list = data.scenarios.slice(0, 6).map((s) => {
			const m = s.metrics;
			return `${s.label}: ${sloLabels[m.status] ?? m.status}（${m.workers}台・p95 ${valueWithUnit(m.p95Ms, "ms", "飽和")}・上限 ${valueWithUnit(m.sloLimitRps, "RPS", "達成不能")}${m.minWorkersForSlo != null ? `・最小${m.minWorkersForSlo}台` : ""}）`;
		});
		lines.push(`比較: ${list.join(" / ")}`);
	}
	if (data.serviceRange.length) {
		const range = data.serviceRange.map(
			(p) =>
				`${p.id}(${formatNumber(p.metrics.serviceMs)}ms): p95 ${valueWithUnit(p.metrics.p95Ms, "ms", "飽和")}`,
		);
		lines.push(`処理時間レンジ感度: ${range.join(" / ")}`);
	}
	lines.push("前提: ポアソン到着・指数サービス時間モデルの試算。");
	return { answer: clipSummary(lines.join("\n")) };
}

export function workloadAnswer(result: WorkloadEstimateResult): {
	answer: string;
	needsInput?: true;
} {
	if (result.status === "needs_input")
		return { answer: missingText(result.missingInputs), needsInput: true };
	const { data } = result;
	const lines = [
		`結論: ${data.name}（${data.source === "project_scan" ? "コード走査" : "合成仕様"}・状態 ${data.estimateStatus}・API ${data.apiCount}件 / SQL ${data.sqlSites}箇所）`,
	];
	const metricEntries = Object.entries(data.estimates)
		.filter(([, v]) => v != null)
		.slice(0, 6)
		.map(
			([key, v]) =>
				`${key}: P50 ${v!.p50 == null ? "—" : formatNumber(v!.p50)} / P90 ${v!.p90 == null ? "—" : formatNumber(v!.p90)} ${v!.unit}`,
		);
	if (metricEntries.length)
		lines.push(`主要推定: ${metricEntries.join(" / ")}`);
	if (data.unverified.length)
		lines.push(`未確認: ${data.unverified.slice(0, 3).join("、")}`);
	return { answer: clipSummary(lines.join("\n")) };
}

export function systemEstimateAnswer(result: SystemEstimateResult): {
	answer: string;
	needsInput?: true;
} {
	if (result.status === "needs_input")
		return { answer: missingText(result.missingInputs), needsInput: true };
	const { data } = result;
	const lines = [
		`結論: 開発費用 ${formatNumber(data.cost)} 円${data.totalCost != null ? `（総費用 ${formatNumber(data.totalCost)} 円）` : ""}・工数 ${formatNumber(data.hours)} 人時・期間 ${valueWithUnit(data.days, "暦日")}${data.finish ? `（完了予定 ${data.finish}）` : ""}・${data.feasible ? "成立" : "条件超過/未達"}`,
		`AI使用量: 費用 ${formatNumber(data.aiCost)} 円・総トークン ${formatNumber(data.totalTokens)}（入力 ${formatNumber(data.inputTokens)} / 出力 ${formatNumber(data.outputTokens)} / キャッシュ ${formatNumber(data.cachedTokens)}）${data.agentHours != null ? `・Agent ${formatNumber(data.agentHours)} 時間` : ""}`,
	];
	if (data.reasons.length)
		lines.push(`理由・注意: ${data.reasons.slice(0, 3).join(" / ")}`);
	if (result.assumptions.length)
		lines.push(`前提: ${result.assumptions.slice(0, 3).join(" / ")}`);
	return { answer: clipSummary(lines.join("\n")) };
}
