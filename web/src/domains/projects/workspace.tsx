import { useQuery } from "@tanstack/react-query";
import { Button } from "@eumenes/design-system";
import { useLayoutEffect, useRef, useState } from "react";
import type { EumenesClient } from "../../../../client";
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
		resetScroll() {
			if (list.current) list.current.scrollTop = 0;
		},
	};
}

function projectLists(
	workspace:
		Awaited<ReturnType<EumenesClient["projects"]["workspace"]>> | undefined,
	folderId: string | null,
	projectId: string | null,
) {
	const {
		folders = [],
		folderLinks = [],
		active = [],
		requirementsPending = [],
		projects = [],
	} = workspace ?? {};
	const folder = folders.find(({ id }) => id === folderId);
	const inFolder = (id: string) =>
		!folder ||
		folderLinks.some(
			(link) => link.folderId === folder.id && link.projectId === id,
		);
	return {
		folders,
		folder,
		projectLinks: folderLinks.filter((link) => link.projectId === projectId),
		visibleProjects: projects.filter(({ id }) => inFolder(id)),
		visibleRequirements: requirementsPending.filter(
			(requirement) =>
				(!projectId || requirement.projectId === projectId) &&
				inFolder(requirement.projectId) &&
				(!folder ||
					!requirement.folderId ||
					requirement.folderId === folder.id),
		),
		visibleTasks: active.filter(
			(task) =>
				(!projectId || task.projectId === projectId) &&
				inFolder(task.projectId) &&
				(!folder ||
					!task.workspaceRef?.startsWith("folder:") ||
					task.workspaceRef === `folder:${folder.id}`),
		),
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

export function ProjectWorkspace({
	client,
	conversationId,
	openResource,
	folderBrowser,
}: {
	client: EumenesClient;
	conversationId: string;
	openResource?(uri: string): void;
	folderBrowser?: ProjectFolderBrowser;
}) {
	const [query, setQuery] = useState("");
	const [folderId, setFolderId] = useState<string | null>(null);
	const [projectId, setProjectId] = useState<string | null>(null);
	const [tools, setTools] = useState<ProjectTools | null>(null);
	const { execution, list, backButton, open, back, resetScroll } =
		useExecutionView();
	const [text, setText] = useState("");
	const [pending, setPending] = useState(false);
	const [notice, setNotice] = useState("");
	const receipt = useRef<{
		text: string;
		projectId: string | null;
		folderId: string | null;
		id: string;
	} | null>(null);
	const workspace = useQuery({
		queryKey: ["projects-workspace", client.identity, query],
		queryFn: ({ signal }) => client.projects.workspace(query, signal),
		refetchInterval: 5000,
	});
	const detail = useQuery({
		queryKey: ["projects-detail", client.identity, projectId],
		queryFn: ({ signal }) => client.projects.detail(projectId!, signal),
		enabled: !!projectId,
	});
	const latest = detail.data?.requests.find(
		({ sourceState }) => !sourceState || sourceState === "current",
	);
	const {
		folders,
		folder,
		projectLinks,
		visibleProjects,
		visibleRequirements,
		visibleTasks,
	} = projectLists(workspace.data, folderId, projectId);
	const awaitingRequirements = workspace.data?.requirementsPending?.some(
		({ requestId }) => requestId === latest?.id,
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
					active={
						workspace.data?.active.some(
							(task) =>
								task.projectId === execution.projectId &&
								task.executionId === execution.executionId,
						) ?? false
					}
					back={back}
					ref={backButton}
				/>
			)}
		</div>
	);
}
