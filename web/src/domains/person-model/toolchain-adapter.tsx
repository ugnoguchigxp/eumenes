import type {
	PersonModelWorkspaceResource,
	Snapshot,
} from "@eumenes/artifact-ui/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
	decisionTree,
	modelRef,
	revision,
} from "../../../../api/domains/person-model/contracts";
import { queryRoots } from "../../queryKeys";
import {
	createLiveScreen,
	type WebArtifactAdapter,
} from "../toolchain-artifacts/registry";

const ADAPTER = "adapter:person-model@1";
const SOURCE = "person-model-workspace";
const evidence = z.object({
	id: z.string(),
	kind: z.string(),
	quote: z.string(),
});
const item = z.object({
	modelId: modelRef,
	name: z.string(),
	revision,
	generation: revision,
	capturing: z.boolean(),
});
const pane = z.object({
	items: z.array(item),
	model: item
		.extend({
			topics: z.array(z.string()),
			topicProgress: z.array(
				z.object({
					topic: z.string(),
					status: z.enum(["deferred", "confirmed", "pending", "unobserved"]),
					open: revision,
				}),
			),
			trees: z.array(decisionTree),
			evidence: z.array(evidence),
			conflicts: z.array(
				z.object({
					treeId: z.string(),
					nodeId: z.string(),
					evidenceIds: z.array(z.string()),
				}),
			),
			questions: z.array(
				z.object({
					id: z.string(),
					topic: z.string(),
					question: z.string(),
					status: z.enum(["ready", "waiting", "resolved", "deferred"]),
				}),
			),
			versions: z.array(
				z.object({
					version: revision,
					createdAt: z.string(),
					allowed: z.boolean(),
					usable: z.boolean(),
					shared: z.boolean(),
				}),
			),
			replays: z.array(z.object({ id: modelRef, version: revision })),
			captures: z.array(
				z.object({
					runId: z.string(),
					status: z.enum(["queued", "applied", "failed", "stale"]),
				}),
			),
		})
		.nullable(),
	replay: z
		.object({
			replayId: modelRef,
			version: revision,
			revision,
			evidence: z.array(evidence),
			turns: z.array(
				z.object({
					id: z.string(),
					state: z.enum(["queued", "completed", "failed", "cancelled"]),
					available: z.boolean(),
					text: z.string().optional(),
					answer: z
						.object({
							text: z.string(),
							focus: z.string().nullable(),
							reason: z.string().nullable(),
							evidenceIds: z.array(z.string()),
							steps: z.array(z.object({ id: z.string(), text: z.string() })),
						})
						.nullable(),
				}),
			),
		})
		.nullable(),
	evaluation: z
		.object({
			revision,
			state: z.enum([
				"collect",
				"baseline",
				"review",
				"run",
				"score",
				"audit",
				"complete",
			]),
			method: z.enum(["fixed", "adaptive"]),
			rubric: z.string().nullable(),
			rounds: revision,
			next: z.object({ id: z.string(), scene: z.string() }).nullable(),
			pairs: z.array(z.string()),
			trials: z.array(
				z.object({
					trialId: modelRef,
					caseId: z.string(),
					scene: z.string(),
					styleRequired: z.boolean().optional(),
					answers: z.array(z.string()),
					clues: z.array(z.object({ id: z.string(), whenAsked: z.string() })),
					baseline: z
						.object({
							focus: z.string(),
							response: z.string(),
							action: z.string(),
						})
						.optional(),
					method: z.enum(["tree", "excerpts"]).optional(),
					evidence: z.array(evidence).optional(),
				}),
			),
			failed: z.boolean(),
			incompleteReplay: z
				.object({ ready: revision, failed: revision })
				.nullish(),
			canScore: z.boolean(),
			result: z.unknown(),
		})
		.nullable(),
});
const receipt = z.object({ modelId: modelRef, replayId: modelRef.optional() });
const accepted = { status: "accepted" as const, message: "" };
const rejected = {
	status: "rejected" as const,
	message: "この対象を開けません。",
};
const rejectionMessages: Record<string, string> = {
	person_model_version_unavailable:
		"この保存版の利用許可または出典を確認してください。",
	person_model_invalid_selection:
		"根拠を確認し、保存する経路を選んでください。",
	person_model_replay_unavailable:
		"この再現を開けません。保存版から新しく開始してください。",
	person_model_invalid_correction: "訂正内容を確認してください。",
	person_model_unresolved_conflict:
		"判断が食い違う節を確認または訂正してください。",
	person_model_evaluation_case_invalid:
		"登録済みの予備問と場面対を確認してください。",
	person_model_evaluation_plan_invalid:
		"出題、採点基準、割付を確認してください。",
	person_model_evaluation_style_invalid:
		"話し方の評点は、指定された場面で1〜5を入力してください。",
};
const mounted = createLiveScreen<{
	show(ref: string): void;
	current(): { artifactRevisionId: string; targetRef: string } | null;
}>();

export const personModelWebAdapter: WebArtifactAdapter = {
	adapterRef: ADAPTER,
	useArtifact({
		client,
		artifactRevisionId,
		targetRef,
		setTargetRef,
		visible,
	}) {
		const cache = useQueryClient();
		const [replayChoice, setReplayChoice] = useState<{
			modelId: string;
			id: string;
		}>();
		const replayId =
			replayChoice?.modelId === targetRef ? replayChoice?.id : undefined;
		const root = [queryRoots.toolchainArtifacts, client.identity, ADAPTER];
		const query = useQuery({
			queryKey: [
				...root,
				artifactRevisionId,
				targetRef ?? null,
				replayId ?? null,
			],
			queryFn: ({ signal }) =>
				client.toolchainArtifactSource(
					artifactRevisionId,
					SOURCE,
					targetRef,
					signal,
					replayId ? { replayId } : undefined,
				),
			enabled: visible,
			refetchInterval: visible && targetRef ? 1400 : false,
			gcTime: 0,
			placeholderData(previous) {
				const cached = pane.safeParse(previous?.data);
				if (
					!previous ||
					!targetRef ||
					!cached.success ||
					cached.data.model?.modelId !== targetRef
				)
					return undefined;
				return { ...previous, data: { ...cached.data, replay: null } };
			},
		});
		const parsed = pane.safeParse(query.data?.data);
		const data = !query.isError && parsed.success ? parsed.data : null;
		const snapshot: Snapshot =
			data && query.data
				? {
						[SOURCE]: {
							kind: "person-model-workspace",
							revision: query.data.revision,
							...data,
						} satisfies PersonModelWorkspaceResource,
					}
				: {};
		const screen = {
			show: setTargetRef,
			current: () =>
				data?.model
					? { artifactRevisionId, targetRef: data.model.modelId }
					: null,
		};
		const handle = useRef(screen);
		useEffect(() => {
			handle.current = screen;
		});
		useEffect(() => {
			if (visible)
				return mounted.attach({
					show: (id) => handle.current.show(id),
					current: () => handle.current.current(),
				});
		}, [visible]);
		const refresh = () => {
			void cache.invalidateQueries({ queryKey: root });
		};
		return {
			phase: data
				? { kind: "ready" }
				: query.isError || query.data
					? { kind: "error", message: "人物モデルの情報を読み込めません。" }
					: { kind: "loading" },
			snapshot,
			targetOf: () => targetRef,
			local: async (binding, event) => {
				const id = event.values.id;
				if (typeof id !== "string") return rejected;
				if (binding.eventAction === "person-model-select") {
					if (id && !data?.items.some(({ modelId }) => modelId === id))
						return rejected;
					setReplayChoice(undefined);
					setTargetRef(id || undefined);
					return accepted;
				}
				if (binding.eventAction === "person-model-show-replay" && data?.model) {
					if (id && !data.model.replays.some((entry) => entry.id === id))
						return rejected;
					setReplayChoice(id ? { modelId: data.model.modelId, id } : undefined);
					return accepted;
				}
				return rejected;
			},
			settled: (binding, result) => {
				const settled = receipt.safeParse(result.receipt);
				if (settled.success) {
					const { modelId, replayId: opened } = settled.data;
					if (binding.eventAction === "person-model-create")
						setTargetRef(modelId);
					if (
						binding.eventAction === "person-model-delete" &&
						modelId === targetRef
					)
						setTargetRef(undefined);
					if (binding.eventAction === "person-model-replay" && opened)
						setReplayChoice({ modelId, id: opened });
				}
				refresh();
			},
			refresh,
			describeRejection: (code) => (code ? rejectionMessages[code] : undefined),
		};
	},
	async focus(id) {
		const screen = await mounted.waitFor((handle) => handle);
		if (!screen) return false;
		screen.show(id);
		return !!(await mounted.waitFor(
			(handle) => handle.current()?.targetRef === id,
		));
	},
	viewingTarget() {
		return mounted.current()?.current() ?? null;
	},
};
