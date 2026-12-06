import type {
	Parametric3dWorkspaceResource,
	Resource,
	Snapshot,
} from "@eumenes/artifact-ui/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { z } from "zod";
import { formatResourceUri } from "../../../../api/domains/resources/contracts";
import { focusWhenDrawn } from "../../components/domains/resource-focus";
import { queryRoots } from "../../queryKeys";
import {
	createLiveScreen,
	type WebArtifactAdapter,
} from "../toolchain-artifacts/registry";
import { useSpecialistBridge } from "../toolchain-artifacts/specialist-bridge";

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
	history: z.array(
		z.object({ id: z.string(), title: z.string(), updatedAt: z.number() }),
	),
});

type Studio = z.infer<typeof studioSchema>;
const downloads = (kind: "works" | "projects", id: string) =>
	Object.fromEntries(
		FORMATS.map((format) => [
			format,
			`/api/parametric3d/${kind}/${id}/content?format=${format}`,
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
		artifactRevisionId,
		targetRef,
		setTargetRef,
		visible,
	}) {
		const bridge = useSpecialistBridge();
		const cache = useQueryClient();
		const root = [
			queryRoots.toolchainArtifacts,
			client.identity,
			"parametric3d",
		];
		const studio = useQuery({
			queryKey: [...root, "studio", artifactRevisionId, targetRef ?? null],
			queryFn: ({ signal }) =>
				client.toolchainArtifactSource(
					artifactRevisionId,
					SOURCE,
					targetRef,
					signal,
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
				canReturn: !!bridge?.session,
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
		return {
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
					case "parametric3d-return": {
						if (!bridge) return rejected("この操作は利用できません。");
						const result = await bridge.command("return");
						return result.ok
							? { status: "accepted", message: "通常の会話に戻りました。" }
							: rejected(result.message);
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
				if (binding.eventAction === "parametric3d-save") {
					const savedId = result.resultRefs.find(
						(ref) => ref.owner === "parametric3d",
					)?.id;
					if (savedId) setTargetRef(savedId);
				}
			},
			refresh,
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
