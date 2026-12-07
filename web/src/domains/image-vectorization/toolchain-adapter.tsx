import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type {
	Receipt,
	VectorizationResource,
} from "@eumenes/artifact-ui/contracts";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
	vectorizationAdapterRef,
	vectorizationJobInput,
	vectorizationKind,
	type ConversionJob,
} from "../../../../api/domains/image-vectorization/contracts";
import {
	formatResourceUri,
	parseResourceUri,
} from "../../../../api/domains/resources/contracts";
import type { EumenesClient } from "../../../../client";
import { imageVectorizationArtifactPath } from "../../../../client/image-vectorization";
import {
	imageContentUrl,
	libraryLoadError,
	libraryPickerItems,
	useImageLibrary,
} from "../../media/use-image-library";
import {
	createLiveScreen,
	type WebArtifactAdapter,
} from "../toolchain-artifacts/registry";

const source = "vectorization";
const live = createLiveScreen<{
	show(id: string): void;
	contains(id: string): boolean;
	viewing(): string | null;
}>();
const status = {
	starting: ["pending", "LARMの起動を待っています"],
	converting: ["running", "SVGに変換しています"],
	cancelling: ["running", "変換を取り消しています"],
	completed: ["completed", "保存済み"],
	failed: ["failed", "変換できませんでした"],
	cancelled: ["cancelled", "取消済み"],
} as const;
const errors: Record<string, string> = {
	vectorization_busy: "別の画像を変換中です。完了後に実行できます。",
	provider_busy: "LARMで別の処理が実行中です。",
	vectorization_input_limit:
		"4 MiB、4,194,304画素、一辺8192 px以内の画像を選んでください。",
	vectorization_invalid_image: "PNG・JPEG・WebPの静止画を1枚選んでください。",
	vectorization_image_unavailable:
		"元画像を取得できませんでした。画像を選び直してください。",
	vectorization_truncated:
		"出力の上限に達しました。変換オプションで最大出力トークンを増やせます。",
	vectorization_credential_expired:
		"LARMの変換資格が失効しました。再度、変換を実行できます。",
	connection_idle_released: "待機中にLARM接続が回収されました。",
	vectorization_outcome_unknown:
		"通信が途切れたため、LARMの変換結果を受け取れませんでした。",
	vectorization_invalid_response: "LARMから有効なSVGを受け取れませんでした。",
	vectorization_start_timeout: "LARMの起動待ちが時間切れになりました。",
	generation_timeout: "変換時間の上限に達しました。",
	vectorization_source_changed: "処理中にLARMの接続設定が変わりました。",
	backend_restarted: "処理中にEumenesが再起動しました。",
};
const unavailable = {
	unconfigured: "設定でLARMに接続してください。",
	unsupported: "接続先のLARMでSVG変換を利用できません。",
	unreachable: "LARMのSVG変換に接続できません。",
};

function sourceUrl(ref: string) {
	const value = parseResourceUri(ref);
	if (value?.kind === "scratch")
		return `/api/scratch/${encodeURIComponent(value.id)}/content`;
	if (value?.kind === "image") return imageContentUrl(value.id);
	return undefined;
}
function usePreviews(
	client: EumenesClient,
	conversationId: string,
	jobId?: string,
) {
	const [preview, setPreview] = useState<{
		client: EumenesClient;
		conversationId: string;
		id: string;
		svg?: string;
		raster?: string;
		error?: string;
	}>();
	useEffect(() => {
		if (!jobId) return;
		const controller = new AbortController();
		const urls: string[] = [];
		const read = async (kind: "svg" | "source") => {
			const blob = await client.imageVectorization.artifact(
				conversationId,
				jobId,
				kind,
				controller.signal,
			);
			controller.signal.throwIfAborted();
			const url = URL.createObjectURL(blob);
			urls.push(url);
			return url;
		};
		void Promise.allSettled([read("svg"), read("source")]).then(
			([svg, raster]) => {
				if (controller.signal.aborted) return;
				setPreview({
					client,
					conversationId,
					id: jobId,
					svg: svg.status === "fulfilled" ? svg.value : undefined,
					raster: raster.status === "fulfilled" ? raster.value : undefined,
					error:
						svg.status === "rejected" || raster.status === "rejected"
							? "プレビューを読み込めませんでした。"
							: undefined,
				});
			},
		);
		return () => {
			controller.abort();
			for (const url of urls) URL.revokeObjectURL(url);
		};
	}, [client, conversationId, jobId]);
	return preview?.client === client &&
		preview.conversationId === conversationId &&
		preview.id === jobId
		? preview
		: undefined;
}

const receipt = z.object({
	action: z.enum(["convert", "cancel"]),
	jobId: z.uuid(),
});
function describeJob(
	job: ConversionJob,
	preview: ReturnType<typeof usePreviews>,
): VectorizationResource["selectedJob"] {
	const [state, title] = status[job.state];
	const description = [
		job.state === "failed" && job.errorCode
			? (errors[job.errorCode] ?? "LARMまたは画像の状態を確認してください。")
			: "",
		job.releaseUnconfirmed ? "LARM接続の解放を確認できませんでした。" : "",
		preview?.error ?? "",
	]
		.filter(Boolean)
		.join(" ");
	return {
		id: job.id,
		source: {
			...job.source,
			url: preview?.raster ?? sourceUrl(job.source.ref),
		},
		options: job.options,
		status: state,
		statusTitle: title,
		description,
		cancelling: job.state === "cancelling",
		artifact: job.artifact
			? { name: job.artifact.name, url: preview?.svg }
			: undefined,
	};
}
export const imageVectorizationWebAdapter: WebArtifactAdapter = {
	adapterRef: vectorizationAdapterRef,
	useArtifact({
		client,
		targetRef,
		setTargetRef,
		visible,
		conversationId = "main",
	}) {
		const workspace = useQuery({
			queryKey: [
				"image-vectorization",
				client.identity,
				conversationId,
				targetRef,
			],
			queryFn: ({ signal }) =>
				client.imageVectorization.workspace(conversationId, targetRef, signal),
			enabled: visible,
			refetchInterval: ({ state }) => (state.data?.busy ? 800 : 3000),
			placeholderData: keepPreviousData,
			retry: false,
		});
		const library = useImageLibrary(client, false, visible);
		const { data } = workspace;
		const jobs = data?.jobs ?? [];
		const activeJob = jobs.find((job) =>
			["starting", "converting", "cancelling"].includes(job.state),
		);
		const selected =
			jobs.find((job) => job.id === targetRef) ?? activeJob ?? jobs[0];
		const preview = usePreviews(
			client,
			conversationId,
			visible && selected?.artifact ? selected.id : undefined,
		);
		const current = {
			show: (id: string) => setTargetRef(id),
			contains: (id: string) =>
				jobs.some((job) => job.id === id && !!job.artifact),
			viewing: () =>
				visible && selected?.artifact
					? formatResourceUri(vectorizationKind, selected.id)
					: null,
		};
		const latest = useRef(current);
		useEffect(() => {
			latest.current = current;
		});
		useEffect(
			() =>
				live.attach({
					show: (id) => latest.current.show(id),
					contains: (id) => latest.current.contains(id),
					viewing: () => latest.current.viewing(),
				}),
			[],
		);
		const resource: VectorizationResource = {
			kind: "vectorization-workspace",
			revision: jobs.reduce((revision, job) => revision + job.revision, 0),
			available: data?.availability === "available",
			busy: data?.busy ?? false,
			attachments: (data?.attachments ?? []).map((item) => ({
				...item,
				url: sourceUrl(item.ref),
			})),
			savedImages: libraryPickerItems(library.data).map((item) => ({
				...item,
				id: formatResourceUri("image", item.id),
			})),
			savedImagesLoading: library.isLoading,
			savedImagesError: library.isError ? libraryLoadError : undefined,
			selectedJob: selected ? describeJob(selected, preview) : undefined,
			history: jobs.map((job) => ({
				id: job.id,
				title: job.artifact?.name ?? job.source.name,
				createdAt: job.createdAt,
				statusTitle: status[job.state][1],
				downloadable: !!job.artifact,
				thumbnailUrl: job.artifact
					? imageVectorizationArtifactPath(conversationId, job.id, "svg")
					: undefined,
			})),
			message: workspace.isError
				? "変換の状態を取得できませんでした。"
				: data && data.availability !== "available"
					? unavailable[data.availability]
					: undefined,
		};
		return {
			phase: workspace.isLoading ? { kind: "loading" } : { kind: "ready" },
			snapshot: { [source]: resource },
			targetOf: () => undefined,
			async local(_binding, event): Promise<Receipt> {
				if (event.source !== source)
					return { status: "rejected", message: "参照先が違います。" };
				if (event.action === "vectorization-refresh") {
					await library.refetch();
					return { status: "accepted", message: "" };
				}
				const input = vectorizationJobInput.safeParse(event.values);
				const job =
					input.success && jobs.find((entry) => entry.id === input.data.jobId);
				if (!job)
					return {
						status: "rejected",
						message: "変換履歴に見つかりませんでした。",
					};
				if (event.action === "vectorization-select") setTargetRef(job.id);
				else if (event.action === "vectorization-download" && job.artifact) {
					try {
						const blob = await client.imageVectorization.artifact(
							conversationId,
							job.id,
							"svg",
						);
						const url = URL.createObjectURL(blob);
						const link = document.createElement("a");
						link.href = url;
						link.download = job.artifact.name;
						link.click();
						setTimeout(() => URL.revokeObjectURL(url), 1000);
					} catch {
						return {
							status: "rejected",
							message: "SVGをダウンロードできませんでした。",
						};
					}
				} else
					return { status: "rejected", message: "この操作を利用できません。" };
				return { status: "accepted", message: "" };
			},
			settled(_binding, result) {
				const value = receipt.safeParse(result.receipt);
				if (result.outcome === "completed" && value.success)
					setTargetRef(value.data.jobId);
				void workspace.refetch();
			},
			refresh() {
				void workspace.refetch();
			},
			describeRejection: (code) => (code ? errors[code] : undefined),
		};
	},
	async focus(id) {
		const current = await live.waitFor((screen) => screen);
		current?.show(id);
		return !!(await live.waitFor((screen) => screen.contains(id)));
	},
	viewing: () => live.current()?.viewing() ?? null,
};
