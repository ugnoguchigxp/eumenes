import { useQuery } from "@tanstack/react-query";
import type { EumenesClient } from "../../../../client";
import type { Settings } from "../../../../api/domains/settings/contracts";
import { queryRoots } from "../../queryKeys";

const reasons = {
	disabled: "整理の対象が未設定",
	unconfigured: "整理用のプロフィールまたはLARM接続先が未設定",
	checking: "LARMの確認待ち",
	ready: "LARMのプロフィールを確認済み",
	foreground_busy: "会話や優先する処理が落ち着くまで待機",
	authorization_required: "LARMの認証・権限の確認が必要",
	profile_unavailable: "整理用プロフィールが利用不可",
	capacity_unavailable: "LARMの稼働枠が空くまで待機",
	connection_unavailable: "LARMに再接続できるまで待機",
};

export function useLocalCuration(
	client: EumenesClient,
	saved: Settings | undefined,
	active: boolean,
) {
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
	const counts = [
		detail?.extraction && `Worldの受領イベント ${detail.extraction.count} 件`,
		detail?.history && `履歴の変更通知 ${detail.history.count} 件`,
		detail?.history?.hasRevisits && "再確認が必要な会話履歴あり",
		detail?.uncheckedReview && "知識グラフに未点検の範囲あり",
	].filter(Boolean);
	const oldest = [detail?.extraction?.oldestAt, detail?.history?.oldestAt]
		.flatMap((at) => (at ? [Date.parse(at)] : []))
		.filter(Number.isFinite);
	return {
		options,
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
			oldest.length > 0 &&
				`最も古い未処理 ${new Date(Math.min(...oldest)).toLocaleString("ja-JP")}`,
		]
			.filter(Boolean)
			.join("\n"),
	};
}
