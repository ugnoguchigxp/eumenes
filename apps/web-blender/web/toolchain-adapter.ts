import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useCallback } from "react";
import { createTransport } from "../../../client/transport";
import { useViewportConfirmed } from "../../../web/src/domains/toolchain-artifacts/screen-observation";
import {
	createLiveScreen,
	type WebArtifactAdapter,
} from "../../../web/src/domains/toolchain-artifacts/registry";
import type { CadCamera } from "../../../web/src/domains/parametric3d";
import type { StudioData, Candidate, Scene, BlenderResource } from "./view";

import { useLibrary } from "./library";
const active = createLiveScreen<{
	show(id: string | undefined): void;
	shown?: string;
}>();
const key = "web-blender";
const errors: Record<string, string> = {
	revision_conflict:
		"版が進みました。現行版に戻り、会話で変更を頼み直してください。",
	candidate_missing: "候補が見つかりません。最新の一覧を確認してください。",
	selection_changed: "選択を確認してください。",
	screen_closed: "画面を開き直してください。",
	project_not_current: "作品一覧から元の作品の編集を再開してください。",
	project_in_use: "編集中の作品です。別の作品を開いてください。",
	invalid_size: "寸法には正の値を指定してください。",
	studio_unavailable: "Web Blender に接続できません。",
};
export const blenderWebAdapter: WebArtifactAdapter = {
	adapterRef: "adapter:web-blender@1",
	useArtifact({ client, artifactRevisionId, visible, conversationId }) {
		const cache = useQueryClient();
		const api = useMemo(
			() => createTransport(client.identity),
			[client.identity],
		);
		const [viewId] = useState(() => crypto.randomUUID());
		const [selected, setSelected] = useState<string | null>(null);
		const [rendered, render] = useState<{ id: string; camera: CadCamera }>();
		const [target, display] = useState<string>();
		const [legacy, old] = useState<string>();
		const show = useCallback((id?: string) => {
			if (id?.startsWith("old-")) {
				old(id.slice(4));
				display(undefined);
			} else {
				old(undefined);
				display(id);
			}
		}, []);
		const [chosen, choose] = useState<string>();
		const [preview, compare] = useState<string>();
		const [connected, connect] = useState(false);
		const query = useQuery<StudioData | null>({
			queryKey: [key, client.identity, artifactRevisionId],
			enabled: visible && connected,
			retry: false,
			refetchInterval: (q) => (connected && !q.state.data ? 1000 : false),
			queryFn: async ({ signal }) =>
				(
					await client.toolchainArtifactSource(
						artifactRevisionId,
						"blender",
						undefined,
						signal,
					)
				).data as StudioData | null,
		});
		const refresh = () => {
			void query.refetch();
		};
		useEffect(() => {
			if (!visible) return;
			const control = new AbortController();
			const { signal } = control;
			let timer: ReturnType<typeof setTimeout>;
			const read = async () => {
				try {
					const response = await api.call("/api/web-blender/events", {
						signal,
					});
					const reader = response
						.body!.pipeThrough(new TextDecoderStream())
						.getReader();
					let pending = "";
					while (!signal.aborted) {
						const { value, done } = await reader.read();
						if (done) break;
						pending += value;
						const lines = pending.split("\n");
						pending = lines.pop()!;
						for (const line of lines) {
							if (line.startsWith("data:")) {
								connect(line.slice(5).trim() === "refresh");
								void cache.invalidateQueries({
									queryKey: ["blender-library", client.identity, "index"],
								});
								void cache.invalidateQueries({
									queryKey: [key, client.identity, artifactRevisionId],
								});
							}
						}
					}
				} catch {
					/* On reconnect the host issues a full source refresh. */
				}
				if (!signal.aborted) {
					connect(false);
					timer = setTimeout(read, 1500);
				}
			};
			void read();
			return () => {
				control.abort();
				clearTimeout(timer);
			};
		}, [api, artifactRevisionId, visible, client.identity, cache]);
		const data = query.data;
		const library = useLibrary(
			api,
			client.identity,
			visible,
			conversationId ?? "",
			data?.scene.sceneId,
			data?.projects,
			data?.libraryVersion,
			legacy,
		);
		const archived = useQuery({
			queryKey: [key, client.identity, "saved", target, data?.scene.sceneId],
			enabled:
				visible &&
				!!target &&
				(!target.startsWith("version-") || !!data?.scene.sceneId),
			retry: false,
			queryFn: async ({ signal }) =>
				(await (
					await api.call(
						target!.startsWith("version-")
							? `/api/web-blender/${data?.scene.sceneId}/version/${target!.slice(8)}`
							: `/api/web-blender/saved/${encodeURIComponent(target!)}`,
						{ signal },
					)
				).json()) as Scene,
		});
		const opening = !!target && archived.isPending;
		const scene = target && !opening ? archived.data : data?.scene;
		const items = target
			? []
			: [...library.imports, ...(data?.candidates ?? [])].filter(
					(c) => !["cancelled", "discarded", "adopted"].includes(c.status),
				);
		const summary = items.find((c) => c.id === chosen) ?? items[0];
		const detail = useQuery({
			queryKey: [
				key,
				client.identity,
				"candidate",
				conversationId,
				scene?.sceneId,
				summary?.id,
				summary?.status,
			],
			enabled: visible && !!summary && !!scene,
			retry: false,
			queryFn: async ({ signal }) =>
				(await (
					await api.call(
						`/api/web-blender/${scene!.sceneId}/candidate/${summary!.id}?conversation=${encodeURIComponent(conversationId ?? "")}`,
						{ signal },
					)
				).json()) as Candidate,
		});
		const candidate =
			summary && detail.data?.id === summary.id ? detail.data : undefined;
		const comparing =
			!!candidate?.hash &&
			candidate.baseRevision === scene?.revision &&
			preview === candidate.id;
		const path =
			scene &&
			(comparing
				? `/api/web-blender/${scene.sceneId}/candidate/${candidate!.id}`
				: `/api/web-blender/${scene.sceneId}/revision/${scene.revision}`);
		const hash = comparing ? candidate!.hash : scene?.glbHash;
		const modelKey = `${path}/glb?hash=${hash}${comparing ? "&conversation=" + encodeURIComponent(conversationId ?? "") : ""}`;
		const ready = !opening && rendered?.id === modelKey;
		const online = connected && !query.isError;
		const viewport =
			scene &&
			rendered &&
			online &&
			rendered.id.startsWith(`/api/web-blender/${scene.sceneId}/`)
				? {
						...rendered.camera,
						sceneId: scene.sceneId,
						viewId,
						archived: !!target,
						comparing,
					}
				: undefined;
		const confirmed = useViewportConfirmed(viewport, scene?.revision);
		const focus =
			comparing && selected?.startsWith("candidate:")
				? selected.slice(10)
				: Object.keys(scene?.partIds ?? {}).find(
						(name) => scene?.partIds[name] === selected,
					);
		useEffect(() => {
			if (!visible) return;
			return active.attach({
				show,
				shown:
					legacy && library.reference?.id === legacy
						? `old-${legacy}`
						: ready
							? target
							: undefined,
			});
		}, [visible, ready, target, legacy, library.reference, show]);
		const content = useMemo(
			() => ({
				content: async (
					_kind: "works" | "projects",
					_id: string,
					signal?: AbortSignal,
				) => (await api.call(modelKey, { signal })).arrayBuffer(),
			}),
			[api, modelKey],
		);
		const resource: BlenderResource | undefined = scene
			? {
					kind: "web-blender",
					library,
					opening,
					revision: scene.revision,
					viewId,
					scene,
					items,
					candidate,
					comparing,
					archived: !!target,
					focus,
					content,
					modelKey,
					online,
					ready,
					confirmed,
					operations: data?.operations ?? [],
					saved: data?.saved ?? [],
					show(id) {
						compare(undefined);
						show(id);
					},
					pick(name) {
						setSelected(
							name
								? comparing
									? `candidate:${name}`
									: (scene.partIds[name] ?? null)
								: null,
						);
					},
					select(id) {
						choose(id);
						compare(undefined);
					},
					compare(value) {
						compare(value ? candidate?.id : undefined);
					},
					camera(id, camera) {
						render((prev) =>
							prev?.id === id &&
							JSON.stringify(prev.camera) === JSON.stringify(camera)
								? prev
								: { id, camera },
						);
					},
					error: detail.isError ? "候補を取得できません。" : undefined,
					async download(format) {
						const blob =
							format === "json" || format === "forma"
								? new Blob(
										[
											format === "json"
												? JSON.stringify(scene, null, 2)
												: scene.source,
										],
										{ type: "text/plain;charset=utf-8" },
									)
								: await (
										await api.call(
											`/api/web-blender/${scene.sceneId}/revision/${scene.revision}/${format}?hash=${scene.glbHash}`,
										)
									).blob();
						const url = URL.createObjectURL(blob);
						const link = document.createElement("a");
						link.href = url;
						link.download = `scene-r${scene.revision}.${format}`;
						link.click();
						setTimeout(() => URL.revokeObjectURL(url), 30000);
					},
				}
			: undefined;
		return {
			phase:
				resource || (!target && (library.old.length || library.reference))
					? { kind: "ready" }
					: target && archived.isError
						? {
								kind: "error",
								message:
									"保存版のデータが見つからないか、ハッシュが一致しません。",
							}
						: (connected && query.isPending) || (target && archived.isPending)
							? { kind: "loading" }
							: {
									kind: "blocked",
									message:
										"Web Blender に接続できません。同じ端末の Web Blender が起動すると自動で再接続します。",
								},
			screenState:
				scene && viewport && ready
					? {
							contentRevision: scene.revision,
							selection: focus ? "selected" : "none",
							focus,
							viewport,
						}
					: { selection: "loading", viewport },
			snapshot: resource
				? { blender: resource }
				: library.old.length || library.reference
					? {
							blender: {
								kind: "web-blender" as const,
								scene: null,
								revision: 0,
								library,
							},
						}
					: ({} as Record<string, never>),
			targetOf: () => undefined,
			async local() {
				return { status: "rejected", message: "操作を確認してください。" };
			},
			async settled() {
				await Promise.all([query.refetch(), library.refresh()]);
			},
			refresh,
			describeRejection: (code) => errors[code ?? ""],
		};
	},
	async focus(id) {
		if (!/^[a-f0-9]{32}-[1-9]\d*$/.test(id) && !/^old-[0-9a-f-]{36}$/.test(id))
			return false;
		const screen = await active.waitFor((s) => s);
		if (!screen) return false;
		screen.show(id);
		return !!(await active.waitFor((s) => s.shown === id));
	},
	viewing() {
		const id = active.current()?.shown;
		return id?.startsWith("old-")
			? `eumenes://parametric3d.model/${id.slice(4)}`
			: id && !id.startsWith("version-")
				? `eumenes://webblender.model/${id}`
				: null;
	},
};
