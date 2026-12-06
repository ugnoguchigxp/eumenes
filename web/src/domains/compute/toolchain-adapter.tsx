import { useEffect, useReducer, useRef, useState } from "react";
import type { ComputeWorkspaceResource } from "@eumenes/artifact-ui/contracts";
import { z } from "zod";
import { computeJobView } from "../../../../client/compute";
import { ApiError } from "../../../../client/transport";
import { formatResourceUri } from "../../../../api/domains/resources/contracts";
import { focusWhenDrawn } from "../../components/domains/resource-focus";
import { describeError } from "../../errorMessages";
import {
	createLiveScreen,
	type AdapterState,
	type WebArtifactAdapter,
} from "../toolchain-artifacts/registry";

export const COMPUTE_ADAPTER_REF = "adapter:compute@1";
const historySnapshot = z.object({ jobs: z.array(computeJobView) });
type History = Pick<
	ComputeWorkspaceResource,
	"revision" | "jobs" | "selectedJobId" | "loadError" | "previewVersion"
> & { resolvedTarget?: string };
type ComputeScreen = {
	visible: boolean;
	resolvedTarget?: string;
	selectedJobId?: string;
	showResult(): void;
};
const live = createLiveScreen<{ read(): ComputeScreen }>();

function resultElement() {
	return document.querySelector<HTMLElement>(
		".compute-workspace article[data-job-id]:not([hidden] *)",
	);
}

function shownJobId() {
	return resultElement()?.dataset.jobId;
}

export const computeWebAdapter: WebArtifactAdapter = {
	adapterRef: COMPUTE_ADAPTER_REF,
	useArtifact({ client, artifactRevisionId, visible, targetRef }) {
		const [data, setData] = useState<History>({ revision: 0 });
		const [refreshVersion, refresh] = useReducer(
			(version: number) => version + 1,
			0,
		);
		const [focusRevision, showResult] = useReducer(
			(version: number) => version + 1,
			0,
		);
		const screen = useRef<ComputeScreen>({ visible: false, showResult });
		const resolvedTarget =
			data.resolvedTarget === targetRef ? targetRef : undefined;
		const selectedJobId = resolvedTarget ? data.selectedJobId : undefined;
		useEffect(() => {
			screen.current = {
				visible,
				resolvedTarget,
				selectedJobId,
				showResult,
			};
		}, [visible, resolvedTarget, selectedJobId, showResult]);
		useEffect(() => live.attach({ read: () => screen.current }), []);

		useEffect(() => {
			if (!visible) return;
			const controller = new AbortController();
			const { signal } = controller;
			async function load() {
				try {
					const source = await client.toolchainArtifactSource(
						artifactRevisionId,
						"compute",
						undefined,
						signal,
					);
					const { jobs } = historySnapshot.parse(source.data);
					if (targetRef && !jobs.some((job) => job.id === targetRef)) {
						const target = await client.compute
							.job(targetRef, signal)
							.catch((error: unknown) => {
								if (error instanceof ApiError && error.status === 404)
									return null;
								throw error;
							});
						if (target?.id === targetRef && target.state !== "deleted")
							jobs.push(target);
					}
					if (signal.aborted) return;
					const selectedJob = jobs.find(
						(job) => job.id === targetRef && job.state !== "deleted",
					);
					setData({
						revision: source.revision,
						jobs: jobs.map((job) =>
							job.error?.code === "on_demand_busy"
								? {
										...job,
										error: {
											...job.error,
											message: describeError(job.error.code),
										},
									}
								: job,
						),
						resolvedTarget: targetRef,
						selectedJobId: selectedJob?.id,
						previewVersion: refreshVersion,
						loadError:
							targetRef && !selectedJob
								? "リンク先の計算結果を取得できませんでした。"
								: undefined,
					});
				} catch {
					if (!signal.aborted)
						setData((previous) => ({
							...previous,
							resolvedTarget: targetRef,
							selectedJobId:
								previous.resolvedTarget === targetRef
									? previous.selectedJobId
									: undefined,
							loadError:
								"計算履歴を取得できませんでした。更新して再試行してください。",
						}));
				}
			}
			void load();
			return () => controller.abort();
		}, [client, artifactRevisionId, visible, targetRef, refreshVersion]);

		const phase: AdapterState["phase"] =
			data.jobs || data.loadError ? { kind: "ready" } : { kind: "loading" };
		return {
			phase,
			snapshot: {
				compute: {
					kind: "compute",
					revision: data.revision,
					jobs: data.jobs,
					selectedJobId,
					loadError: data.loadError,
					focusRevision,
					visible,
					previewVersion: data.previewVersion,
				},
			},
			targetOf: () => undefined,
			async local(_binding, event) {
				if (event.source !== "compute")
					return { status: "rejected", message: "参照先が違います。" };
				if (event.action === "compute-refresh") {
					refresh();
					return { status: "accepted", message: "" };
				}
				if (event.action !== "compute-download")
					return { status: "rejected", message: "未対応の操作です。" };
				const job = data.jobs?.find((item) => item.id === event.values.jobId);
				const artifact = job?.artifacts.find(
					(item) => item.id === event.values.artifactId,
				);
				if (!job || !artifact?.ready)
					return { status: "rejected", message: "成果物が見つかりません。" };
				try {
					const url = URL.createObjectURL(
						await client.compute.artifact(job.id, artifact.id),
					);
					const link = document.createElement("a");
					link.href = url;
					link.download = artifact.name;
					link.click();
					setTimeout(() => URL.revokeObjectURL(url), 1000);
					return { status: "accepted", message: "" };
				} catch {
					return {
						status: "rejected",
						message: "成果物を取得できませんでした。",
					};
				}
			},
			settled: () => {},
			refresh,
		};
	},
	async focus(jobId) {
		const target = await live.waitFor((handle) => {
			const screen = handle.read();
			return screen.visible && screen.resolvedTarget === jobId ? screen : null;
		});
		if (target?.selectedJobId !== jobId) return false;
		if (shownJobId() !== jobId) target.showResult();
		return focusWhenDrawn(() => {
			const current = live.current()?.read();
			if (!current?.visible || current.selectedJobId !== jobId) return null;
			const result = resultElement();
			return result?.dataset.jobId === jobId ? result : null;
		});
	},
	viewing() {
		const jobId = live.current()?.read().visible ? shownJobId() : null;
		return jobId ? formatResourceUri("compute.result", jobId) : null;
	},
};
