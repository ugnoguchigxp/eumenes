import { createLiveScreen } from "../toolchain-artifacts/registry";
import { ConsultationHistory } from "./consultation-history";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@eumenes/design-system";
import { useLayoutEffect, useRef, useState, useCallback } from "react";
import type { EumenesClient } from "../../../../client";
import {
	type ProjectView,
	projectLists,
	taskReferenceOf,
} from "../../../../api/domains/projects/contracts";
import { useProjectScreen, type ReportProjectView } from "./screen";
import { ApiError } from "../../../../client/transport";
import { ProjectExecutionScreen } from "./output";
import { ProjectHistory, ProjectList, ProjectRequestForm } from "./history";
import { ProjectSources } from "./sources";
import { ProjectTasks, type ProjectExecution } from "./tasks";
import {
	ProjectFolders,
	ProjectFolderLinks,
	ProjectToolbar,
	type ProjectTools,
	type ProjectFolderBrowser,
} from "./folders";
import "./workspace.css";

const errors: Record<string, string> = {
	project_not_found: "プロジェクトを開けません。",
	project_requirements_pending: "会話で要件の確認に回答してください。",
	project_directory_unavailable: "作業フォルダーの内容を確認できません。",
	project_revision_changed:
		"プロジェクトが更新されました。内容を確認してからもう一度操作してください。",
	project_planner_unverified: "保存条件を確認できた計画用 Codex がありません。",
	project_preparation_only:
		"事前設計まで保存しました。案件の会話で計画作成に必要な条件を確認できます。",
	project_folder_invalid:
		"登録できる作業フォルダーの絶対パスを入力してください。",
	project_folder_unavailable: "このフォルダーは利用できません。",
	project_folder_busy:
		"このフォルダーに関連するタスクが終了してから操作してください。",
};
const humanError = (err: unknown) =>
	err instanceof ApiError
		? (errors[err.message] ?? "操作を確認できませんでした。")
		: "接続を確認してください。";

const mounted = createLiveScreen<{
	show: (target: string) => boolean;
	visible: (target: string) => boolean;
}>();
export async function projectFocus(ref: string) {
	const ready = await mounted.waitFor((handle) => handle.show(ref));
	return !!ready && !!(await mounted.waitFor((handle) => handle.visible(ref)));
}
function useExecutionView() {
	const [execution, setExecution] = useState<ProjectExecution | null>(null);
	const list = useRef<HTMLDivElement>(null);
	const backButton = useRef<HTMLButtonElement>(null);
	const previous = useRef<{
		offset: number;
		trigger: HTMLButtonElement;
	} | null>(null);

	useLayoutEffect(() => {
		if (execution) {
			backButton.current?.focus({ preventScroll: true });
			return;
		}
		const saved = previous.current;
		if (!saved || !list.current) return;
		previous.current = null;
		list.current.scrollTop = saved.offset;
		const focus =
			saved.trigger.isConnected && !saved.trigger.disabled
				? saved.trigger
				: list.current;
		focus.focus({ preventScroll: true });
	}, [execution]);

	return {
		execution,
		list,
		backButton,
		open(next: ProjectExecution, trigger: HTMLButtonElement) {
			previous.current = { offset: list.current?.scrollTop ?? 0, trigger };
			setExecution(next);
		},
		back: () => setExecution(null),
		reveal: setExecution,
		resetScroll() {
			if (list.current) list.current.scrollTop = 0;
		},
	};
}

function ProjectPlanningAction({
	available,
	hasFolder,
	disabled,
	plan,
}: {
	available: boolean;
	hasFolder: boolean;
	disabled: boolean;
	plan(): void;
}) {
	return available ? (
		<Button variant="secondary" disabled={disabled} onClick={plan}>
			計画を作成
		</Button>
	) : (
		<p>
			{hasFolder
				? "計画を作成するには、作業フォルダーと計画用 Codex の利用条件を確認してください。"
				: "計画を作成するには、作業フォルダーを追加してください。"}
		</p>
	);
}

function useProjectSelection(
	client: EumenesClient,
	conversationId: string,
	report: ReportProjectView | undefined,
	{
		query,
		projectId,
		folderId,
		history,
		execution,
	}: {
		query: string;
		projectId: string | null;
		folderId: string | null;
		history: boolean;
		execution: ProjectExecution | null;
	},
) {
	const workspace = useQuery({
		queryKey: ["projects-workspace", client.identity, query],
		queryFn: ({ signal }) => client.projects.workspace(query, signal),
		refetchInterval: 5000,
	});
	const detail = useQuery({
		queryKey: ["projects-detail", client.identity, projectId],
		queryFn: ({ signal }) => client.projects.detail(projectId!, signal),
		enabled: !!projectId,
		refetchInterval: 5000,
	});
	const latest = detail.data?.requests.find(
		({ sourceState }) => !sourceState || sourceState === "current",
	);

	const lists = projectLists(workspace.data, folderId, projectId);
	const running =
		execution &&
		workspace.data?.active.find(
			(task) =>
				task.projectId === execution.projectId &&
				task.executionId === execution.executionId &&
				task.requestId === execution.requestId,
		);

	function visibleView(): ProjectView | undefined | null {
		if (workspace.isError || (projectId && detail.isError)) return null;
		if (!workspace.data || (projectId && detail.data?.project.id !== projectId))
			return undefined;
		if (execution)
			return running
				? {
						kind: "execution",
						status: running.status,
						task: {
							...taskReferenceOf(execution),
							executionId: execution.executionId,
						},
					}
				: null;
		return {
			kind: "workspace",
			folderId,
			query,
			project:
				projectId && detail.data
					? {
							id: projectId,
							updatedAt: detail.data.project.updatedAt,
							requestId: latest?.id ?? null,
							versionId: latest?.versionId ?? null,
							contactGeneration: latest?.contactGeneration ?? null,
						}
					: null,
			history: history ? lists.visibleProjects.map((p) => p.id) : null,
			requirements: lists.visibleRequirements.map((r) => r.requestId),
			tasks: lists.visibleTasks.map(taskReferenceOf),
		};
	}
	useProjectScreen(
		client,
		conversationId,
		report,
		visibleView(),
		JSON.stringify([
			projectId,
			folderId,
			query,
			history,
			execution?.executionId,
		]),
	);
	const awaitingRequirements = workspace.data?.requirementsPending?.some(
		({ requestId }) => requestId === latest?.id,
	);

	return { workspace, detail, latest, lists, awaitingRequirements, running };
}

function useProjectFocus(
	{
		workspace,
		detail,
		running,
		lists: { visibleTasks },
	}: Pick<
		ReturnType<typeof useProjectSelection>,
		"workspace" | "detail" | "running" | "lists"
	>,
	blocked: boolean,
	reveal: (task: ProjectExecution | null) => void,
	choose: (id: string) => void,
) {
	useLayoutEffect(() =>
		mounted.attach({
			show(target) {
				if (blocked || !workspace.data) return false;
				const task = workspace.data.active.find(
					(t) => t.executionId === target || t.taskId === target,
				);
				const id = task?.projectId ?? target;
				if (!workspace.data.projects.some((p) => p.id === id)) return false;
				choose(id);
				reveal(
					task?.executionId ? { ...task, executionId: task.executionId } : null,
				);
				return true;
			},
			visible: (target) =>
				!!(
					running?.executionId === target ||
					detail.data?.project.id === target ||
					visibleTasks.some((t) => t.taskId === target)
				),
		}),
	);
}
function useProjectNavigation(
	client: EumenesClient,
	conversationId: string,
	reportView: ReportProjectView | undefined,
	folderBrowser: ProjectFolderBrowser | undefined,
) {
	const [query, setQuery] = useState("");
	const [folderId, setFolderId] = useState<string | null>(null);
	const [projectId, setProjectId] = useState<string | null>(null);
	const [tools, setTools] = useState<ProjectTools | null>(null);
	const { execution, list, backButton, open, back, resetScroll, reveal } =
		useExecutionView();
	const [text, setText] = useState("");
	const [pending, setPending] = useState(false);
	const [notice, setNotice] = useState("");
	const dirty = !!(text || folderBrowser?.path || pending);
	const report = useCallback<ReportProjectView>(
		(state) => reportView?.({ ...state, dirty }),
		[reportView, dirty],
	);
	const { workspace, detail, latest, lists, awaitingRequirements, running } =
		useProjectSelection(
			client,
			conversationId,
			reportView ? report : undefined,
			{
				query,
				projectId,
				folderId,
				history: tools === "history",
				execution,
			},
		);
	const {
		folders,
		folder,
		projectLinks,
		visibleProjects,
		visibleRequirements,
		visibleTasks,
	} = lists;
	useProjectFocus(
		{ workspace, detail, running, lists },
		!!(pending || text || folderBrowser?.path),
		reveal,
		(id) => {
			setFolderId(null);
			setProjectId(id);
			setTools("history");
		},
	);
	function select(id: string | null) {
		setProjectId(id);
		setText("");
		setNotice("");
	}
	function openFolder(id: string | null) {
		setFolderId(id);
		select(null);
		resetScroll();
	}
	return {
		query,
		setQuery,
		folderId,
		projectId,
		setProjectId,
		tools,
		setTools,
		execution,
		list,
		backButton,
		open,
		back,
		text,
		setText,
		pending,
		setPending,
		notice,
		setNotice,
		workspace,
		detail,
		latest,
		awaitingRequirements,
		running,
		folders,
		folder,
		projectLinks,
		visibleProjects,
		visibleRequirements,
		visibleTasks,
		select,
		openFolder,
	};
}
export function ProjectWorkspace({
	client,
	conversationId,
	openResource,
	folderBrowser,
	reportView,
}: {
	client: EumenesClient;
	conversationId: string;
	openResource?(uri: string): void;
	folderBrowser?: ProjectFolderBrowser;
	reportView?: ReportProjectView;
}) {
	const {
		query,
		setQuery,
		folderId,
		projectId,
		setProjectId,
		tools,
		setTools,
		execution,
		list,
		backButton,
		open,
		back,
		text,
		setText,
		pending,
		setPending,
		notice,
		setNotice,
		workspace,
		detail,
		latest,
		awaitingRequirements,
		running,
		folders,
		folder,
		projectLinks,
		visibleProjects,
		visibleRequirements,
		visibleTasks,
		select,
		openFolder,
	} = useProjectNavigation(client, conversationId, reportView, folderBrowser);
	const receipt = useRef<{
		text: string;
		projectId: string | null;
		folderId: string | null;
		id: string;
	} | null>(null);
	async function manageFolder(operation: () => Promise<void>, success: string) {
		setPending(true);
		setNotice("");
		try {
			await operation();
			const refreshed = await workspace.refetch();
			if (projectId) {
				const refreshedDetail = await detail.refetch();
				if (
					!refreshed.data?.projects.some(({ id }) => id === projectId) &&
					refreshedDetail.error instanceof ApiError &&
					refreshedDetail.error.message === "project_not_found"
				)
					select(null);
			}
			setNotice(success);
			return true;
		} catch (error) {
			setNotice(humanError(error));
			return false;
		} finally {
			setPending(false);
		}
	}
	async function submit() {
		if (!text.trim() || pending) return;
		setPending(true);
		setNotice("");
		try {
			const body = text.trim();
			const saved = receipt.current;
			const requestId =
				saved?.text === body &&
				saved.projectId === projectId &&
				saved.folderId === folderId
					? saved.id
					: (receipt.current = {
							text: body,
							projectId,
							folderId,
							id: crypto.randomUUID(),
						}).id;
			const result = await client.projects.submit({
				requestId,
				conversationId,
				text: body,
				...(projectId ? { projectId } : folder ? { folderId: folder.id } : {}),
			});
			receipt.current = null;
			setProjectId(result.projectId);
			setText("");
			setNotice("要望をプロジェクトに保存しました。");
			await Promise.all([workspace.refetch(), detail.refetch()]);
		} catch (error) {
			setNotice(humanError(error));
		} finally {
			setPending(false);
		}
	}
	async function plan() {
		if (!latest || pending) return;
		setPending(true);
		setNotice("");
		try {
			await client.projects.plan(latest.projectId, latest.id);
			await detail.refetch();
			setNotice("計画を保存しました。");
		} catch (error) {
			setNotice(humanError(error));
		} finally {
			setPending(false);
		}
	}
	async function moveContact() {
		if (!latest || pending) return;
		setPending(true);
		try {
			await client.projects.moveContact(latest.projectId, latest.id, {
				conversationId,
				generation: latest.contactGeneration,
			});
			await detail.refetch();
			setNotice("この会話を窓口にしました。");
		} catch (error) {
			setNotice(humanError(error));
		} finally {
			setPending(false);
		}
	}
	return (
		<div className="projects-surface">
			<div className="projects-workspace" hidden={execution !== null}>
				<ProjectToolbar
					folders={folders}
					folder={folder}
					disabled={pending || workspace.isPending}
					open={openFolder}
					tools={tools}
					toggle={(next) => setTools((prior) => (prior === next ? null : next))}
				/>
				<div className="projects-list-scroll" ref={list} tabIndex={-1}>
					{tools === "folders" && (
						<ProjectFolders
							folder={folder}
							browser={
								workspace.data?.canBrowseFolders ? folderBrowser : undefined
							}
							disabled={pending}
							register={(root) =>
								manageFolder(async () => {
									const created = await client.projects.registerFolder({
										root,
									});
									openFolder(created.id);
									setTools(null);
								}, "フォルダーを登録しました。")
							}
							retire={(id) =>
								void manageFolder(async () => {
									await client.projects.retireFolder(id);
									openFolder(null);
								}, "フォルダーの登録を解除しました。")
							}
						/>
					)}
					{tools === "history" && (
						<div className="projects-history-panel">
							<ConsultationHistory
								client={client}
								conversationId={conversationId}
							/>
							<ProjectList
								projects={visibleProjects}
								query={query}
								queryChanged={setQuery}
								projectId={projectId}
								select={select}
								disabled={pending}
							/>
							{projectId && detail.isError && (
								<p role="alert">プロジェクトを取得できません。</p>
							)}
							{detail.data && !detail.isError && (
								<section aria-label="選択中のプロジェクト">
									<h2>{detail.data.project.title}</h2>
									<ProjectFolderLinks
										key={projectId}
										folders={folders}
										links={projectLinks}
										disabled={pending}
										link={(id, makeDefault) =>
											void manageFolder(
												() =>
													client.projects.linkFolder(
														detail.data.project.id,
														id,
														makeDefault,
													),
												makeDefault
													? "既定のフォルダーを更新しました。"
													: "作業フォルダーを追加しました。",
											)
										}
										unlink={(id) =>
											void manageFolder(async () => {
												await client.projects.unlinkFolder(
													detail.data.project.id,
													id,
												);
												if (folder?.id === id) openFolder(null);
											}, "作業フォルダーの関連付けを解除しました。")
										}
									/>
									{latest && latest.conversationId !== conversationId && (
										<Button
											variant="secondary"
											disabled={pending}
											onClick={() => void moveContact()}
										>
											この会話を窓口にする
										</Button>
									)}
									<ProjectSources
										key={detail.data.project.id}
										client={client}
										detail={detail.data}
										disabled={pending}
										manage={(operation) =>
											manageFolder(operation, "履歴を更新しました。")
										}
									/>
									<ProjectHistory
										detail={detail.data}
										openResource={openResource}
									/>
									{latest && !awaitingRequirements && (
										<ProjectPlanningAction
											available={detail.data.available.planner}
											hasFolder={projectLinks.length > 0}
											disabled={pending}
											plan={() => void plan()}
										/>
									)}
								</section>
							)}
							<ProjectRequestForm
								existing={projectId !== null}
								text={text}
								disabled={pending}
								change={setText}
								submit={submit}
							/>
						</div>
					)}
					{notice && <output className="projects-notice">{notice}</output>}
					<ProjectTasks
						tasks={visibleTasks}
						requirements={visibleRequirements}
						loading={workspace.isPending}
						error={workspace.isError}
						open={open}
					/>
				</div>
			</div>
			{execution && (
				<ProjectExecutionScreen
					client={client}
					key={execution.executionId}
					execution={execution}
					active={!!running}
					back={back}
					ref={backButton}
				/>
			)}
		</div>
	);
}
