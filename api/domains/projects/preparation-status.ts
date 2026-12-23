import type { Database } from "bun:sqlite";
import * as rows from "./repository";
import { stopped } from "./repository/control";
import type { ProjectPreparationProgress } from "./preparation-contracts";

export const preparationRoleName = {
	internal: "内部調査",
	evaluation: "差分評価",
	external: "外部調査",
	design: "事前設計",
	planner: "担当への計画作成依頼",
};

export function describePreparation(
	progress: ProjectPreparationProgress,
	plan: string | null,
) {
	const { status, assignee, reason, steps, versionId } = progress;
	const worker =
		assignee === "claude-code"
			? "Claude Code"
			: assignee === "codex-cli"
				? "Codex"
				: "計画担当";
	const finished = steps.filter(
		(step) => step.status === "completed" && step.role !== "planner",
	);
	const adopted = finished.length
		? [...new Set(finished.map(({ role }) => preparationRoleName[role]))].join(
				"、",
			) + "を確認しました。"
		: "";
	const skip = steps.find(
		({ role, status }) => role === "external" && status === "skipped",
	)?.reason;
	const done =
		adopted +
		(steps.some(
			({ role, status }) => role === "evaluation" && status === "reused",
		)
			? "確認済みの評価を再利用しました。"
			: "") +
		(skip === "local_only"
			? "依頼条件により外部検索を省略しました。"
			: skip === "unneeded"
				? "外部調査が必要な論点はありませんでした。"
				: "");
	const active = steps.find((step) => step.status === "running");
	if (active)
		return (
			done +
			(active.role === "planner"
				? worker + "への引渡しと計画作成を進めています。"
				: preparationRoleName[active.role] + "の担当が作業中です。")
		);
	if (status === "queued" || status === "running")
		return done + "事前準備の次の工程を待っています。";
	if (status === "cancelled") return done + "事前準備を取り消しました。";
	if (status === "failed" || status === "interrupted")
		return done + "準備または計画作成が中断しました。";
	if (reason === "external_unconfirmed")
		return (
			done +
			"必要な論点について、適用版の一次資料を確認できず、計画作成は保留中です。"
		);
	if (reason === "worker_unavailable")
		return (
			done + worker + "の起動または計画の確認ができず、計画作成は保留中です。"
		);
	if (versionId)
		return (
			done +
			(progress.goal === "plan"
				? worker + "の実装計画を提示済みです。"
				: (plan ?? "実装計画を提示済みです。"))
		);
	return done + "事前設計を提示済みです。";
}

export function describePlan(
	db: Database,
	request: ReturnType<typeof rows.readRequest>,
	conversationId: string,
	{
		old,
		planning,
		accepted,
		running,
		reported,
		decision,
		canDecide,
		currentPlan,
	}: {
		old: boolean;
		planning: boolean;
		accepted: boolean;
		running: boolean;
		reported: boolean;
		decision?: string | null;
		canDecide: boolean;
		currentPlan: boolean;
	},
) {
	const versions = request ? rows.versions(db, request.projectId) : [];
	const currentIndex = versions.findIndex((v) => v.id === request?.versionId);
	const currentVersion =
		currentIndex < 0 ? undefined : versions.length - currentIndex;
	const edition = currentVersion ? "第" + currentVersion + "版" : null;
	return !request
		? null
		: [
				old ? "表示中の計画は旧版です。現行版を確認してください。" : "",
				edition
					? request.presentationId
						? edition + "を提示済みです。"
						: edition + "が作成済みです。"
					: request.versionId
						? "現行版を確認できません。"
						: planning
							? ""
							: "現行の計画はありません。",
				planning ? "計画を作成中です。" : "",
				accepted
					? running
						? "実行中です。"
						: reported
							? "担当から報告があります。"
							: "実行を受け付けました。"
					: decision === "hold"
						? "保留中です。再提示を依頼できます。"
						: decision === "decline"
							? "実装を見送りました。"
							: request.conversationId !== conversationId
								? "別の会話が窓口です。"
								: canDecide && !stopped(db)
									? "実装は了承待ちです。"
									: edition && !old && !planning
										? !currentPlan
											? "現在の要望・作業先と提示を確認し、必要なら再計画してください。"
											: "この状態では開始できません。"
										: "",
			].join("");
}
