import type { TestPlanInput } from "../capabilities";
import type { ExecutionResult } from "../tool-runtime";
import type { TestPlanResult } from "./contracts";

const number = (value: number) =>
	new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 2 }).format(value);

const reasonLabels: Record<string, string> = {
	collection_uncertain: "テスト収集範囲を静的に確定できない",
	unanalysed_files: "未解析のファイルがある",
	outside_git_scope: "Git の確認範囲外に変更がある",
	invalid_baseline: "指定の比較基準を解決できない",
};

/** The conversation sees only files this plan published and that it can still open. */
export function presentPlanResult(
	result: ExecutionResult,
	{ detail, args }: { detail?: string; args?: string },
) {
	if (result.links?.length) {
		const links = result.links.filter(
			(link) => link === detail || link === args,
		);
		if (links.length < result.links.length)
			result.missing.push(
				"一時ファイルの一部または全部が失効しました。必要な場合は計画を再依頼できます。",
			);
		result.links = links;
		const hasArgs = !!args && links.includes(args);
		const filenames = [
			detail && links.includes(detail) ? "kakudo-test-plan.json" : null,
			hasArgs ? "pytest-args.txt" : null,
		].filter(Boolean);
		if (filenames.length)
			result.summary += `\nこの会話に ${filenames.join(" と ")} を添付しました。`;
		if (hasArgs)
			result.summary +=
				"\n実行するときは、添付の pytest-args.txt をダウンロードして作業ツリーのルートに置き、そこで python -m pytest @pytest-args.txt を実行してください。";
	}
	if (result.status === "completed" || result.status === "partial")
		result.completionMessage = [
			"テスト計画を作成しました。",
			result.summary,
			...result.missing,
		].join("\n");
	return result;
}

export function reportFor(
	result: Extract<
		TestPlanResult,
		{ status: "complete" | "conditional" | "partial" }
	>,
	input: TestPlanInput,
): ExecutionResult {
	const { plan, projectName, plannedTime } = result.data;
	const baseline = plan.git.baseline?.slice(0, 12);
	const reasons = plan.impact.expanded_for;
	const unverified = plan.unverified_files;
	const commands = plan.execution.commands.filter(
		(command) => !command.args_file,
	);
	const summary = [
		`${projectName} のテスト計画（${input.baseline}${baseline ? ` / ${baseline}` : ""} 比較、${input.mode}）`,
		`静的に選んだ候補は ${plan.selection.ordered_tests.length} 件${plan.full_runner_scope ? "。コマンドは対象ランナーの全件を収集" : ""}。`,
		reasons.length
			? `選定範囲を広げた理由は ${reasons
					.slice(0, 3)
					.map((reason) => (reasonLabels[reason] ?? reason).slice(0, 100))
					.join("、")}。`
			: "変更から影響を追跡し、指定モードの選定条件と必須テストを適用。",
	];
	if (plan.git.status !== "ok")
		summary.push(
			`Git 比較の状態は ${reasonLabels[plan.git.status] ?? plan.git.status}。`,
		);
	if (plannedTime) {
		const { p50, p80, withinBudgetProbability } = plannedTime;
		const seconds = (value: number | null) =>
			value === null ? "未判定" : `${number(value)} 秒`;
		summary.push(
			`直列実行の推定は P50 ${seconds(p50)}、P80 ${seconds(p80)}。履歴 ${plannedTime.testsWithHistory} 件、個別指定 ${plannedTime.testsWithExplicitDuration} 件、仮置き ${plannedTime.testsWithAssumedDuration} 件。`,
		);
		if (input.budgetSeconds != null)
			summary.push(
				`予算 ${number(input.budgetSeconds)} 秒以内の推定確率は ${withinBudgetProbability === null ? "未判定" : `${number(withinBudgetProbability * 100)}%`}。`,
			);
	} else if (plan.execution.commands.length) {
		summary.push(
			`直列実行時間${input.budgetSeconds != null ? `と ${number(input.budgetSeconds)} 秒以内に終わる確率` : ""}は未判定。`,
		);
	}
	if (commands.length) {
		const visible = commands.slice(0, 3);
		const truncated =
			commands.length > visible.length ||
			visible.some(({ command }) => command.length > 300);
		summary.push(
			"作業ツリーのルートで実行するコマンド候補",
			...visible.map(({ command }) =>
				command.length <= 300
					? command
					: "長いコマンドは明細 JSON の plan.execution.commands を参照。",
			),
		);
		if (truncated) summary.push("すべてのコマンドは明細 JSON を参照。");
	} else if (!plan.execution.commands.length) {
		summary.push(
			plan.git.status === "ok" && !reasons.length
				? "この条件で実行コマンドに対応するテスト候補はありません。"
				: "この条件から実行候補のコマンドを特定できませんでした。",
		);
	}
	const missing = [
		...(plan.scan.status !== "complete"
			? [`走査の状態は ${plan.scan.status}。`]
			: []),
		...(plan.scan.unanalysed.length
			? [`未解析 ${plan.scan.unanalysed.length} 件。内訳は明細 JSON を参照。`]
			: []),
		...(plan.execution.missing_javascript_parser
			? ["JavaScript/TypeScript の構文解析器を利用できませんでした。"]
			: []),
		...(unverified.length
			? [
					`選んだテストとの対応が未確認のファイルは ${unverified.length} 件（${unverified
						.slice(0, 3)
						.map((file) => file.slice(0, 95))
						.join("、")}）。`,
				]
			: []),
	];
	summary.push("テストの実行は行っていません。");
	return {
		status: result.status === "partial" ? "partial" : "completed",
		summary: summary.join("\n"),
		fulfilled: ["差分に対するテスト計画を作成"],
		missing,
		refs: [],
	};
}

const failureMessages: Record<string, string> = {
	kakudo_deadline_exceeded:
		"期限内にテスト計画を確定できませんでした。対象や比較基準を絞って再依頼できます。",
	kakudo_unavailable:
		"Kakudo に接続できませんでした。接続が戻ってから再依頼できます。",
	kakudo_contract_mismatch: "Kakudo と Eumenes の応答形式の版が一致しません。",
	kakudo_result_too_large:
		"計画の明細が転送上限を超えました。比較する差分を小さくするか、quick モードで再依頼できます。",
	kakudo_project_required:
		"テスト計画に使う作業ツリーをローカル設定に登録してください。",
	kakudo_project_changed:
		"登録先を再確認できませんでした。作業ツリーの登録を確認して再依頼できます。",
	kakudo_baseline_unresolved:
		"指定の比較基準を Git で解決できませんでした。ブランチ名やコミットを確認して再依頼できます。",
	kakudo_interrupted:
		"テスト計画の走査が中断されました。現在の差分で再依頼できます。",
	kakudo_cancelled: "テスト計画の依頼を取り消しました。",
	kakudo_invalid_input: "登録先またはテスト計画の入力を検証できませんでした。",
};

export function terminalResult(
	code: string,
	status: ExecutionResult["status"] = "failed",
): ExecutionResult {
	return {
		status,
		code,
		summary:
			failureMessages[code] ?? "Kakudo からテスト計画を取得できませんでした。",
		fulfilled: [],
		missing: [],
		refs: [],
	};
}
