import type {
	Parametric3dWorkspaceResource,
	Resource,
	Snapshot,
} from "@eumenes/artifact-ui/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { formatResourceUri } from "../../../../api/domains/resources/contracts";
import { focusWhenDrawn } from "../../components/domains/resource-focus";
import { queryRoots } from "../../queryKeys";
import { useSpecialistBridge } from "../toolchain-artifacts/specialist-bridge";
import {
	createLiveScreen,
	type WebArtifactAdapter,
} from "../toolchain-artifacts/registry";
import { readSelection, subscribeSelection } from "./selection";

export const PARAMETRIC3D_ADAPTER_REF = "adapter:parametric3d@1";
const SOURCE = "parametric3d-studio";
const FORMATS = ["glb", "stl", "3mf", "obj", "step", "png"] as const;

const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const partSchema = z.object({
	name: z.string(),
	size: vec3,
	bboxMin: vec3.optional(),
	bboxMax: vec3.optional(),
	volume: z.number(),
	surfaceArea: z.number().optional(),
	watertight: z.boolean(),
	components: z.number().optional(),
	tris: z.number(),
});
const inspectSchema = z
	.object({ parts: z.array(partSchema), warnings: z.array(z.string()) })
	.nullable();
const versionItemSchema = z.object({
	version: z.number().int(),
	title: z.string(),
	createdAt: z.number(),
	size: vec3.nullable(),
});
const studioSchema = z.object({
	kind: z.literal("parametric3d"),
	available: z.boolean(),
	work: z
		.object({
			workRef: z.string(),
			title: z.string(),
			revision: z.number().int(),
			savedRef: z.string().nullable(),
			savedRevision: z.number().int(),
			dirty: z.boolean(),
			busy: z.boolean(),
			script: z.string(),
			inspect: inspectSchema,
			rejected: z.unknown().nullable(),
		})
		.nullable(),
	viewing: z
		.object({
			id: z.string(),
			title: z.string(),
			savedRevision: z.number().int(),
			script: z.string(),
			inspect: inspectSchema,
		})
		.nullable(),
	versions: z
		.object({ projectId: z.string(), items: z.array(versionItemSchema) })
		.nullable(),
	version: z
		.object({
			projectId: z.string(),
			version: z.number().int(),
			title: z.string(),
			createdAt: z.number(),
			script: z.string(),
			inspect: inspectSchema,
		})
		.nullable(),
	history: z.array(
		z.object({ id: z.string(), title: z.string(), updatedAt: z.number() }),
	),
});
/** A part name the screen may report as its focus (an identifier, never free text). */
const FOCUS = /^[A-Za-z0-9_]{1,64}$/;

type Studio = z.infer<typeof studioSchema>;
const downloads = (kind: "works" | "projects", id: string, version?: number) =>
	Object.fromEntries(
		FORMATS.map((format) => [
			format,
			`/api/parametric3d/${kind}/${id}/content?format=${format}${version !== undefined ? `&version=${version}` : ""}`,
		]),
	);
const model = (
	title: string,
	script: string,
	inspect: z.infer<typeof inspectSchema>,
) => ({
	title,
	script,
	parts: inspect?.parts ?? [],
	warnings: inspect?.warnings ?? [],
});
/** One isometric render per saved project, made by Forma on request. */
const thumbnail = (id: string) =>
	`/api/parametric3d/projects/${id}/content?format=png&view=iso`;

type Screen = {
	viewingId: string | undefined;
	visible: boolean;
	show(id: string): void;
};
const live = createLiveScreen<{ read(): Screen }>();
const rejected = (message: string) => ({
	status: "rejected" as const,
	message,
});

export const parametric3dWebAdapter: WebArtifactAdapter = {
	adapterRef: PARAMETRIC3D_ADAPTER_REF,
	useArtifact({
		client,
		conversationId,
		artifactRevisionId,
		targetRef,
		setTargetRef,
		visible,
	}) {
		const cache = useQueryClient();
		const session = useSpecialistBridge()?.session;
		const workRef =
			session?.conversationId === conversationId &&
			session?.adapterRef === PARAMETRIC3D_ADAPTER_REF
				? session.workRef
				: null;
		/** The saved version the user chose to look at (shown read-only). */
		const [version, setVersion] = useState<number | undefined>();
		const selection = useSyncExternalStore(subscribeSelection, readSelection);
		const root = [
			queryRoots.toolchainArtifacts,
			client.identity,
			"parametric3d",
		];
		// The draft shown is the one of this conversation's live session.
		const params = {
			...(conversationId ? { conversationId } : {}),
			...(version !== undefined ? { version } : {}),
		};
		const studio = useQuery({
			queryKey: [
				...root,
				"studio",
				artifactRevisionId,
				targetRef ?? null,
				conversationId ?? null,
				workRef,
				version ?? null,
			],
			queryFn: ({ signal }) =>
				client.toolchainArtifactSource(
					artifactRevisionId,
					SOURCE,
					targetRef,
					signal,
					Object.keys(params).length ? params : undefined,
				),
			enabled: visible,
			refetchInterval: (query) => {
				const data = query.state.data?.data as Partial<Studio> | undefined;
				return data?.work?.busy ? 1000 : false;
			},
		});
		const parsed = studioSchema.safeParse(studio.data?.data);
		const data = parsed.success ? parsed.data : null;
		const snapshot: Record<string, Resource> = {};
		if (data && studio.data) {
			snapshot[SOURCE] = {
				kind: "parametric3d",
				revision: studio.data.revision,
				available: data.available,
				...(data.available
					? {}
					: {
							unavailableReason:
								"Forma（3Dモデリングエンジン）を利用できません。",
						}),
				work: data.work
					? {
							...model(data.work.title, data.work.script, data.work.inspect),
							workRef: data.work.workRef,
							revision: data.work.revision,
							dirty: data.work.dirty,
							busy: data.work.busy,
							savedRef: data.work.savedRef,
							downloads: data.work.script
								? downloads("works", data.work.workRef)
								: {},
						}
					: null,
				viewing: data.viewing
					? {
							...model(
								data.viewing.title,
								data.viewing.script,
								data.viewing.inspect,
							),
							id: data.viewing.id,
							savedRevision: data.viewing.savedRevision,
							downloads: downloads("projects", data.viewing.id),
						}
					: null,
				history: data.history.map((item) => ({
					...item,
					thumbnailUrl: thumbnail(item.id),
				})),
				versions: data.versions,
				shownVersion: data.version
					? {
							...model(
								data.version.title,
								data.version.script,
								data.version.inspect,
							),
							projectId: data.version.projectId,
							version: data.version.version,
							createdAt: data.version.createdAt,
							downloads: downloads(
								"projects",
								data.version.projectId,
								data.version.version,
							),
						}
					: null,
			} satisfies Parametric3dWorkspaceResource;
		}
		const refresh = () => {
			void cache.invalidateQueries({ queryKey: root });
		};
		const screen: Screen = {
			viewingId: data?.viewing?.id,
			visible,
			show: setTargetRef,
		};
		const latest = useRef(screen);
		useEffect(() => {
			latest.current = screen;
		});
		useEffect(() => live.attach({ read: () => latest.current }), []);
		// The focus is a part of the draft the screen shows, never of a saved project or version.
		const focus =
			selection &&
			selection.targetKind === "works" &&
			selection.version === undefined &&
			selection.targetId === data?.work?.workRef &&
			!data?.version &&
			FOCUS.test(selection.part)
				? selection.part
				: undefined;
		return {
			...(focus ? { screenState: { focus } } : {}),
			phase:
				studio.isError || (studio.data && !parsed.success)
					? { kind: "error", message: "3Dモデリングの情報を読み込めません。" }
					: studio.data
						? { kind: "ready" }
						: { kind: "loading" },
			snapshot: snapshot as Snapshot,
			targetOf: () => undefined,
			local: async (binding, event) => {
				switch (binding.eventAction) {
					case "parametric3d-select": {
						const id = event.values.id;
						const known =
							typeof id === "string" &&
							(!id || (data?.history.some((item) => item.id === id) ?? false));
						if (!known) return rejected("保存したモデルが見つかりません。");
						setTargetRef(id || undefined);
						return { status: "accepted", message: "" };
					}
					case "parametric3d-refresh":
						refresh();
						return { status: "accepted", message: "更新しました。" };
					case "parametric3d-version": {
						const text = event.values.version;
						if (text === "") {
							setVersion(undefined);
							return { status: "accepted", message: "" };
						}
						const chosen = typeof text === "string" ? Number(text) : NaN;
						const known =
							data?.versions?.items.some((item) => item.version === chosen) ??
							false;
						if (!known) return rejected("保存版が見つかりません。");
						setVersion(chosen);
						return { status: "accepted", message: "" };
					}
					default:
						return rejected("この操作は利用できません。");
				}
			},
			settled: async (binding, result) => {
				refresh();
				if (binding.eventAction === "parametric3d-delete") {
					const deleted = result.resultRefs.find(
						(ref) => ref.owner === "parametric3d",
					)?.id;
					if (deleted === targetRef) setTargetRef(undefined);
				}
				if (binding.eventAction === "parametric3d-restore")
					setVersion(undefined);
				if (binding.eventAction === "parametric3d-save") {
					const savedId = result.resultRefs.find(
						(ref) => ref.owner === "parametric3d",
					)?.id;
					if (savedId) setTargetRef(savedId);
				}
			},
			refresh,
			describeRejection: (code) =>
				code === "generation_in_progress"
					? "担当の作業が終わってから戻せます。"
					: code === "work_unsaved"
						? "下書きに未保存の変更があります。破棄して戻すか、先に保存してください。"
						: code === "no_versions"
							? "まだ保存版がありません。"
							: code === "version_not_found"
								? "保存版が見つかりません。"
								: undefined,
		};
	},
	async focus(projectId) {
		const mounted = await live.waitFor((handle) => handle.read());
		if (!mounted) return false;
		mounted.show(projectId);
		const shown = await live.waitFor(
			(handle) => handle.read().viewingId === projectId,
		);
		if (!shown) return false;
		await focusWhenDrawn(() =>
			document.querySelector<HTMLElement>(".parametric3d-workspace"),
		);
		return true;
	},
	viewing() {
		const screen = live.current()?.read();
		return screen?.visible && screen.viewingId
			? formatResourceUri("parametric3d.model", screen.viewingId)
			: null;
	},
};
