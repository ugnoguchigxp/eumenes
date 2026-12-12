import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { createTransport } from "../../../client/transport";
import { useViewportConfirmed } from "../../../web/src/domains/toolchain-artifacts/screen-observation";
import {
	createLiveScreen,
	type WebArtifactAdapter,
} from "../../../web/src/domains/toolchain-artifacts/registry";
import type { CadCamera } from "../../../web/src/domains/parametric3d";
import type { StudioData, Candidate, Scene, BlenderResource } from "./view";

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
	invalid_size: "寸法には正の値を指定してください。",
	studio_unavailable: "Web Blender に接続できません。",
};
export const blenderWebAdapter: WebArtifactAdapter = {
	adapterRef: "adapter:web-blender@1",
	useArtifact({ client, artifactRevisionId, visible }) {
		const cache = useQueryClient();
		const api = useMemo(
			() => createTransport(client.identity),
			[client.identity],
		);
		const [viewId] = useState(() => crypto.randomUUID());
		const [selected, setSelected] = useState<string | null>(null);
		const [rendered, render] = useState<{ id: string; camera: CadCamera }>();
		const [target, show] = useState<string>();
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
		const archived = useQuery({
			queryKey: [key, client.identity, "saved", target],
			enabled: visible && !!target,
			retry: false,
			queryFn: async ({ signal }) =>
				(await (
					await api.call(
						`/api/web-blender/saved/${encodeURIComponent(target!)}`,
						{ signal },
					)
				).json()) as Scene,
		});
		const scene = target ? archived.data : data?.scene;
		const items = target
			? []
			: (data?.candidates.filter(
					(c) => !["cancelled", "discarded", "adopted"].includes(c.status),
				) ?? []);
		const summary = items.find((c) => c.id === chosen) ?? items[0];
		const detail = useQuery({
			queryKey: [
				key,
				client.identity,
				"candidate",
				scene?.sceneId,
				summary?.id,
				summary?.status,
			],
			enabled: visible && !!summary && !!scene,
			retry: false,
			queryFn: async ({ signal }) =>
				(await (
					await api.call(
						`/api/web-blender/${scene!.sceneId}/candidate/${summary!.id}`,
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
		const modelKey = `${path}/glb?hash=${hash}`;
		const ready = rendered?.id === modelKey;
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
		const confirmed = useViewportConfirmed(viewport);
		const focus = Object.keys(scene?.partIds ?? {}).find(
			(name) => scene?.partIds[name] === selected,
		);
		useEffect(() => {
			if (!visible) return;
			return active.attach({ show, shown: ready ? target : undefined });
		}, [visible, ready, target]);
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
						setSelected((name && scene.partIds[name]) || null);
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
			phase: resource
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
				: ({} as Record<string, never>),
			targetOf: () => undefined,
			async local() {
				return { status: "rejected", message: "操作を確認してください。" };
			},
			async settled() {
				await query.refetch();
			},
			refresh,
			describeRejection: (code) => errors[code ?? ""],
		};
	},
	async focus(id) {
		if (!/^[a-f0-9]{32}-[1-9]\d*$/.test(id)) return false;
		const screen = await active.waitFor((s) => s);
		if (!screen) return false;
		screen.show(id);
		return !!(await active.waitFor((s) => s.shown === id));
	},
	viewing() {
		const id = active.current()?.shown;
		return id ? `eumenes://webblender.model/${id}` : null;
	},
};
