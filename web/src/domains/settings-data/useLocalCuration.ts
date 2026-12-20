import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { EumenesClient } from "../../../../client";
import type { Settings } from "../../../../api/domains/settings/contracts";
import { queryRoots } from "../../queryKeys";

const reasons = {
	disabled: "整理の対象が未設定",
	unconfigured: "整理用のプロフィールまたはLARM接続先が未設定",
	idle: "未処理の整理対象なし（新着時にLARMを確認）",
	checking: "LARMの確認待ち",
	ready: "LARMのプロフィールを確認済み",
	foreground_busy: "会話や優先する処理が落ち着くまで待機",
	authorization_required: "LARMの認証・権限の確認が必要",
	profile_unavailable: "整理用プロフィールが利用不可",
	capacity_unavailable: "LARMの稼働枠が空くまで待機",
	connection_unavailable: "LARMに再接続できるまで待機",
};

const holdStepLabels = {
	"curate-world": "World抽出",
	"review-memory": "記憶のまとめ",
	"review-world": "知識グラフ点検",
	"curate-topics": "会話の話題整理",
} as const;

const holdReasonLabel = (code: string) => {
	if (
		code === "context_budget_exceeded" ||
		code === "context_window_exceeded" ||
		code === "body_too_large"
	)
		return "入力上限超過";
	if (code === "invalid_output") return "出力形式の不一致";
	return code;
};

export function useLocalCuration(
	client: EumenesClient,
	saved: Settings | undefined,
	active: boolean,
) {
	const [subjectSearch, setSubjectSearch] = useState("");
	const profile = saved?.curationLarmProfile;
	const profiles = useQuery({
		queryKey: [
			queryRoots.larmProfiles,
			client.identity,
			"curation",
			saved?.larm.baseUrl,
		],
		queryFn: ({ signal }) => client.larmProfiles("curation", signal),
		enabled: active && !!saved?.larm.baseUrl,
		staleTime: 15_000,
		retry: false,
	});
	const status = useQuery({
		queryKey: [
			queryRoots.settings,
			client.identity,
			"curation",
			saved?.revision,
		],
		queryFn: ({ signal }) => client.localCurationStatus(signal),
		enabled: active && !!saved,
		refetchInterval: 5_000,
		retry: false,
	});
	const reviewSubjects = useQuery({
		queryKey: [
			queryRoots.settings,
			client.identity,
			"world-review-subjects",
			saved?.world.enabled,
			subjectSearch,
		],
		queryFn: ({ signal }) => client.worldReviewSubjects(subjectSearch, signal),
		enabled: active && !!saved?.world.enabled,
		staleTime: 30_000,
		retry: false,
	});
	const detail = status.data;
	const options = [
		{ value: "", label: "未設定" },
		...(profiles.data ?? []).map(({ profile: id, model }) => ({
			value: id,
			label: model ? `${id}（${model}）` : id,
		})),
	];
	if (profile && !options.some((o) => o.value === profile))
		options.push({
			value: profile,
			label: `${profile}（一覧で確認できません）`,
		});
	const subjectOptions = (reviewSubjects.data?.items ?? []).map(
		({ id, label }) => ({ value: id, label }),
	);
	const counts = [
		detail?.extraction && `Worldの受領イベント ${detail.extraction.count} 件`,
		detail?.memoryReview && `記憶の点検待ち ${detail.memoryReview.count} 組`,
		detail?.history && `履歴の変更通知 ${detail.history.count} 件`,
		detail?.history?.hasRevisits && "再確認が必要な会話履歴あり",
		detail?.uncheckedReview && "知識グラフに未点検の範囲あり",
	].filter(Boolean);
	const holds = (detail?.holds ?? []).map(
		(hold) =>
			`保留中（${holdStepLabels[hold.step]}） ${hold.count} 件・${holdReasonLabel(hold.reason)}`,
	);
	const oldest = [
		detail?.extraction?.oldestAt,
		detail?.history?.oldestAt,
		detail?.memoryReview?.oldestAt,
	]
		.flatMap((at) => (at ? [Date.parse(at)] : []))
		.filter(Number.isFinite);
	return {
		options,
		subjectOptions,
		searchSubjects: (value: string) => setSubjectSearch(value.trim()),
		description: [
			detail
				? detail.active
					? "整理を実行中"
					: reasons[detail.reason]
				: status.isError
					? "整理の待機状況を取得できません"
					: "整理の待機状況を取得中",
			detail?.model && `catalogのモデル ${detail.model}`,
			detail?.lastModel && `直近の実行モデル ${detail.lastModel}`,
			counts.length > 0 && counts.join("／"),
			holds.length > 0 && holds.join("／"),
			oldest.length > 0 &&
				`最も古い未処理 ${new Date(Math.min(...oldest)).toLocaleString("ja-JP")}`,
		]
			.filter(Boolean)
			.join("\n"),
	};
}
