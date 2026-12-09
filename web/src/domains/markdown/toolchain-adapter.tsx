import {
	useCallback,
	useEffect,
	useEffectEvent,
	useMemo,
	useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type {
	MarkdownResource,
	Snapshot,
} from "@eumenes/artifact-ui/contracts";
import { markdownCurrentSchema } from "../../../../client/markdown";
import { formatResourceUri } from "../../../../api/domains/resources/contracts";
import {
	createLiveScreen,
	type WebArtifactAdapter,
} from "../toolchain-artifacts/registry";
import { useLibraryManagement } from "./library-management";
import { markdownUploads } from "./uploads";
import { useSpecialistBridge } from "../toolchain-artifacts/specialist-bridge";

const sourceSchema = z.object({
	kind: z.literal("markdown-workspace"),
	revision: z.number(),
	current: markdownCurrentSchema.nullable(),
	documents: z.array(
		z.object({
			id: z.string(),
			title: z.string(),
			updated_at: z.number().optional(),
		}),
	),
	archiveAvailable: z.boolean(),
	openSourceId: z.string().optional(),
	noteArchiveId: z.uuid().optional(),
	preview: z
		.object({
			title: z.string(),
			markdown: z.string(),
			checkId: z.uuid().optional(),
		})
		.optional(),
});
const live = createLiveScreen<{
	id: string | undefined;
	targetRef: string | undefined;
	generatedId: string | undefined;
	visible: boolean;
	artifactRevisionId: string;
	show(id: string): void;
}>();
export const markdownWebAdapter: WebArtifactAdapter = {
	adapterRef: "adapter:markdown@1",
	useArtifact({
		conversationId,
		client,
		artifactRevisionId,
		targetRef,
		setTargetRef,
		visible,
		notify,
	}) {
		const cache = useQueryClient(),
			bridge = useSpecialistBridge();
		const session =
			bridge?.session?.artifactRevisionId === artifactRevisionId
				? bridge.session
				: null;
		const [library, setLibrary] = useState<MarkdownResource["library"]>([]);
		const [libraryStatus, setLibraryStatus] =
			useState<MarkdownResource["libraryStatus"]>("idle");
		const [nextCursor, setNextCursor] = useState<string | null>(null);
		const [namespaces, setNamespaces] = useState<string[]>([]);
		const [openedGenerated, setOpenedGenerated] = useState<{
			targetRef: string;
			documentId: string;
		}>();
		const root = useMemo(
			() => ["markdown-workspace", client.identity, artifactRevisionId],
			[client.identity, artifactRevisionId],
		);
		const query = useQuery({
			queryKey: [...root, targetRef ?? null, session?.workRef ?? null],
			enabled: visible,
			queryFn: ({ signal }) =>
				client.toolchainArtifactSource(
					artifactRevisionId,
					"markdown-workspace",
					targetRef,
					signal,
					session ? { workRef: session.workRef } : {},
				),
			refetchInterval: visible ? 1500 : false,
		});
		const runId = session?.latestUserRunId ?? session?.activeRunId;
		const capabilities = useQuery({
			queryKey: [...root, "capabilities", session?.id, runId, session?.epoch],
			enabled: visible,
			queryFn: ({ signal }) =>
				client.markdownCapabilities(
					signal,
					session?.state === "active" && runId
						? { runId, specialistSessionId: session.id, epoch: session.epoch }
						: undefined,
				),
			refetchInterval: visible ? 60000 : false,
		});
		const refresh = useCallback(() => {
			void cache.invalidateQueries({ queryKey: root });
		}, [cache, root]);
		useEffect(refresh, [refresh, session?.updatedAt, session?.revision]);
		const parsed = sourceSchema.safeParse(query.data?.data);
		const source = parsed.success && !query.isError ? parsed.data : null;
		const noteArchiveId = source?.noteArchiveId;
		const notePreview = useQuery({
			queryKey: [...root, "note-preview", noteArchiveId],
			enabled: visible && !!noteArchiveId,
			queryFn: ({ signal }) =>
				client.markdownNotePreview(noteArchiveId!, signal),
			refetchOnMount: "always",
			gcTime: 0,
			retry: false,
		});
		const data =
			source && noteArchiveId
				? {
						...source,
						current: null,
						preview:
							notePreview.isSuccess && !notePreview.isFetching
								? { ...notePreview.data, checkId: undefined }
								: undefined,
					}
				: source;
		const selected = data?.current?.id;
		const displayedId = data?.preview ? targetRef : selected;
		const generatedId =
			openedGenerated?.documentId === selected
				? openedGenerated?.targetRef
				: undefined;
		const showOpenedGenerated = useEffectEvent(
			(ref: string, documentId: string) => {
				setOpenedGenerated({ targetRef: ref, documentId });
				setTargetRef(documentId);
			},
		);
		const notifyOpenFailed = useEffectEvent(() =>
			notify("Doclingの調査文書を開けませんでした。"),
		);
		useEffect(() => {
			if (visible && noteArchiveId && notePreview.isError) notifyOpenFailed();
		}, [visible, noteArchiveId, notePreview.isError]);
		const openSourceId = data?.openSourceId;
		useEffect(() => {
			if (!visible || !openSourceId || !targetRef?.startsWith("generated-"))
				return;
			const controller = new AbortController();
			void (async () => {
				const signal = controller.signal;
				const remote = await client.markdownPreview(openSourceId, signal);
				let stageId: string | undefined;
				if (remote.document === null) {
					const { importMarkdown } =
						await import("@eumenes/design-system/markdown");
					signal.throwIfAborted();
					stageId = (
						await client.markdownStage(
							{
								document: importMarkdown(remote.markdown),
								markdown: remote.markdown,
							},
							signal,
						)
					).id;
				}
				signal.throwIfAborted();
				const document = await client.markdownOpen(openSourceId, signal, {
					stageId,
					expectedEtag: remote.entry.revision,
				});
				if (!signal.aborted) showOpenedGenerated(targetRef, document.id);
			})().catch(() => {
				if (!controller.signal.aborted) notifyOpenFailed();
			});
			return () => controller.abort();
		}, [visible, openSourceId, targetRef, client]);

		const management = useLibraryManagement({
			client,
			features: capabilities.data?.features,
			namespaces,
			visible,
			selected,
			refresh,
			setTargetRef,
		});
		useEffect(
			() =>
				live.attach({
					id: displayedId,
					targetRef,
					generatedId,
					visible,
					artifactRevisionId,
					show: setTargetRef,
				}),
			[
				displayedId,
				targetRef,
				generatedId,
				visible,
				artifactRevisionId,
				setTargetRef,
			],
		);
		const snapshot: Snapshot = data
			? {
					"markdown-workspace": {
						...data,
						revision: query.data!.revision,
						library,
						libraryStatus,
						files: management.files,
						knownFolders: management.knownFolders,
						filesLoading: management.filesLoading,
						filesError: management.filesError,
						operations: management.operations,
						cacheAvailable: !!conversationId,
						namespaces,
						libraryHasMore: nextCursor !== null,
						libraryNextCursor: nextCursor,
						capabilities: capabilities.data,
						archiveAvailable:
							data.archiveAvailable &&
							capabilities.isSuccess &&
							!capabilities.isError,
						archiveError: capabilities.isError
							? "Docling文書APIに接続できません。接続設定と権限を確認してください。"
							: undefined,
						sessionState:
							session?.state === "active" || session?.state === "suspended"
								? session.state
								: null,
						busy: !!session?.busy,
					} as MarkdownResource,
				}
			: {};
		async function select(id: string) {
			if (session?.state === "active" && bridge) {
				const result = await bridge.retarget(id, false);
				if (!result.ok)
					return { status: "rejected" as const, message: result.message };
			}
			setTargetRef(id);
			refresh();
			return { status: "accepted" as const, message: "" };
		}
		return {
			screenState: {
				selection: displayedId ? "selected" : "none",
				activity: session?.busy ? "running" : undefined,
				dirty: data?.preview ? undefined : data?.current?.dirty,
				contentRevision: data?.preview ? undefined : data?.current?.revision,
			},
			phase:
				query.isError || (query.data && !parsed.success)
					? { kind: "error", message: "文書を読み込めません。" }
					: data
						? { kind: "ready" }
						: { kind: "loading" },
			snapshot,
			targetOf: () => targetRef,
			uploadFile: markdownUploads(
				client,
				conversationId,
				capabilities.data?.maxRequestBytes,
			),
			async local(binding, event) {
				switch (binding.eventAction) {
					case "markdown-files":
					case "markdown-manage":
						return management.local(event);
					case "markdown-check": {
						if (!data?.preview) return management.local(event);
						const id = data.preview.checkId;
						if (!id || id !== event.values.id)
							return {
								status: "rejected",
								message: "確認する文書を開いてください。",
							};
						try {
							const { archive } = await client.markdownCheckGenerated(id);
							refresh();
							return {
								status: "accepted",
								message:
									archive.state === "saved"
										? "Doclingへの保存を確認しました。"
										: archive.state === "unknown"
											? "Doclingの保存結果は未確定です。"
											: "Doclingへの保存を確認できませんでした。",
							};
						} catch {
							return {
								status: "rejected",
								message: "Doclingの保存結果を照会できませんでした。",
							};
						}
					}
					case "markdown-select":
						return select(String(event.values.id));
					case "markdown-reload":
					case "markdown-open": {
						try {
							const sourceId = String(event.values.id),
								remote = await client.markdownPreview(sourceId);
							let stageId: string | undefined;
							if (remote.document === null) {
								const { importMarkdown } =
									await import("@eumenes/design-system/markdown");
								stageId = (
									await client.markdownStage({
										document: importMarkdown(remote.markdown),
										markdown: remote.markdown,
									})
								).id;
							}
							const doc = await client.markdownOpen(sourceId, undefined, {
								stageId,
								expectedEtag: remote.entry.revision,
								...(binding.eventAction === "markdown-reload"
									? { replaceRevision: Number(event.values.revision) }
									: {}),
							});
							return select(doc.id);
						} catch {
							return {
								status: "rejected",
								message:
									"Doclingの文書を開けませんでした。作業中の変更がある場合は先に保存してください。",
							};
						}
					}
					case "markdown-resolve":
						try {
							await client.markdownResolve(
								String(event.values.id),
								Number(event.values.revision),
								String(event.values.etag),
							);
							refresh();
							return {
								status: "accepted",
								message:
									"手元の編集を残しました。内容を確認してDoclingに保存してください。",
							};
						} catch {
							return {
								status: "rejected",
								message:
									"文書の状態が変わりました。手元の編集を保持しています。保存状態を再確認してください。",
							};
						}
					case "markdown-reconcile":
						try {
							await client.markdownReconcile(String(event.values.id));
							refresh();
							return {
								status: "accepted",
								message: "保存状態を確認しました。",
							};
						} catch {
							return {
								status: "rejected",
								message:
									"保存状態を確認できませんでした。後でもう一度確認してください。",
							};
						}
					case "markdown-more":
					case "markdown-library":
						try {
							const more = binding.eventAction === "markdown-more";
							if (more && !nextCursor)
								return { status: "accepted", message: "" };
							setLibraryStatus("loading");
							const page = await client.markdownLibrary(
								undefined,
								more ? nextCursor! : undefined,
							);
							setLibrary((previous) => [
								...new Map(
									[...(more ? previous : []), ...page.items].map((d) => [
										d.sourceId,
										d,
									]),
								).values(),
							]);
							setNamespaces(page.namespaces);
							setNextCursor(page.nextCursor);
							setLibraryStatus("ready");
							if (!more) await management.reload();
							return { status: "accepted", message: "" };
						} catch {
							setLibraryStatus("error");
							return {
								status: "rejected",
								message: "Doclingの一覧を取得できませんでした。",
							};
						}
					case "markdown-return":
					case "markdown-resume": {
						if (!bridge)
							return {
								status: "rejected",
								message: "共同編集の担当が見つかりません。",
							};
						const result = await bridge.command(
							binding.eventAction === "markdown-return" ? "return" : "resume",
						);
						refresh();
						return {
							status: result.ok ? "accepted" : "rejected",
							message: result.ok ? "" : result.message,
						};
					}
					case "markdown-stop": {
						if (bridge) await bridge.stopRun();
						return { status: "accepted", message: "停止を依頼しました。" };
					}
					case "markdown-refresh":
						refresh();
						return { status: "accepted", message: "" };
					default:
						return {
							status: "rejected",
							message: "この操作は利用できません。",
						};
				}
			},
			async settled(binding, result) {
				if (binding.eventAction === "markdown-new") {
					const id = result.resultRefs.find(
						(ref) => ref.owner === "markdown",
					)?.id;
					if (id) {
						const selected = await select(id);
						if (selected.status === "rejected") notify(selected.message);
					}
				}
				refresh();
			},
			refresh,
			describeRejection(code) {
				if (code === "markdown_document_too_large")
					return "Doclingに保存できる容量を超えています。文書を短くしてから保存してください。";
				if (code === "revision_conflict")
					return "別の編集が先に反映されています。入力内容を保持しているので、最新の文書を確認してください。";
				return undefined;
			},
		};
	},
	async focus(id) {
		const screen = await live.waitFor((h) => h);
		if (!screen) return false;
		if (
			screen.id !== id &&
			screen.generatedId !== id &&
			screen.targetRef !== id
		)
			screen.show(id);
		return !!(await live.waitFor((h) => h.id === id || h.generatedId === id));
	},
	viewingTarget() {
		const screen = live.current();
		return screen?.visible && screen.id
			? { artifactRevisionId: screen.artifactRevisionId, targetRef: screen.id }
			: null;
	},
	viewing() {
		const screen = live.current();
		return screen?.visible && screen.id
			? formatResourceUri("markdown.document", screen.id)
			: null;
	},
};
