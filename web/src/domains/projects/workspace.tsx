import { useQuery } from "@tanstack/react-query";
import { Button } from "@eumenes/design-system";
import { useRef, useState } from "react";
import type { EumenesClient } from "../../../../client";
import { ApiError } from "../../../../client/transport";
import { ProjectOutput } from "./output";
import { ProjectHistory, ProjectList } from "./history";
import { ProjectSources } from "./sources";
import { ProjectTasks } from "./tasks";
import { ProjectFolders, ProjectFolderLinks } from "./folders";
import "./workspace.css";

const errors: Record<string, string> = {
	project_not_found: "プロジェクトを開けません。",
	project_revision_changed:
		"プロジェクトが更新されました。内容を確認してからもう一度操作してください。",
	project_planner_unverified: "保存条件を確認できた計画用 Codex がありません。",
	project_folder_invalid:
		"登録できる Git リポジトリの絶対パスを入力してください。",
	project_folder_unavailable: "このフォルダーは利用できません。",
	project_folder_busy:
		"このフォルダーに関連するタスクが終了してから操作してください。",
};
const humanError = (err: unknown) =>
	err instanceof ApiError
		? (errors[err.message] ?? "操作を確認できませんでした。")
		: "接続を確認してください。";

export function ProjectWorkspace({
	client,
	conversationId,
	openResource,
}: {
	client: EumenesClient;
	conversationId: string;
	openResource?(uri: string): void;
}) {
	const [query, setQuery] = useState("");
	const [folderId, setFolderId] = useState<string | null>(null);
	const [projectId, setProjectId] = useState<string | null>(null);
	const [executionId, setExecutionId] = useState<string | null>(null);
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
	const folders = workspace.data?.folders ?? [];
	const links = workspace.data?.folderLinks ?? [];
	const folder = folders.find(({ id }) => id === folderId);
	const projectLinks = links.filter((link) => link.projectId === projectId);
	const visibleInFolder = (id: string) =>
		!folder ||
		links.some((link) => link.folderId === folder.id && link.projectId === id);
	const visibleTasks = workspace.data?.active.filter(
		(task) =>
			(!projectId || task.projectId === projectId) &&
			visibleInFolder(task.projectId) &&
			(!folder ||
				!task.workspaceRef?.startsWith("folder:") ||
				task.workspaceRef === `folder:${folder.id}`),
	);
	const opened = visibleTasks?.find(
		(task) => task.executionId === executionId && executionId,
	);
	function select(id: string | null) {
		setProjectId(id);
		setExecutionId(null);
		setText("");
		setNotice("");
	}
	function openFolder(id: string | null) {
		setFolderId(id);
		select(null);
	}
	async function manageFolder(operation: () => Promise<void>, success: string) {
		setPending(true);
		setNotice("");
		try {
			await operation();
			const refreshed = await workspace.refetch();
			if (
				projectId &&
				refreshed.data?.projects.some(({ id }) => id === projectId)
			) {
				await detail.refetch();
			} else if (projectId) {
				const refreshedDetail = await detail.refetch();
				if (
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
		<div className="projects-workspace">
			<div className="projects-navigation">
				<ProjectFolders
					folders={folders}
					folder={folder}
					disabled={pending}
					open={openFolder}
					register={(root) =>
						manageFolder(async () => {
							const created = await client.projects.registerFolder({ root });
							openFolder(created.id);
						}, "フォルダーを登録しました。")
					}
					retire={(id) =>
						void manageFolder(async () => {
							await client.projects.retireFolder(id);
							openFolder(null);
						}, "フォルダーの登録を解除しました。")
					}
				/>
				<ProjectList
					projects={
						workspace.data?.projects.filter(({ id }) => visibleInFolder(id)) ??
						[]
					}
					query={query}
					queryChanged={setQuery}
					projectId={projectId}
					select={select}
					disabled={pending}
				/>
			</div>
			<ProjectTasks
				tasks={visibleTasks ?? []}
				loading={workspace.isPending}
				error={workspace.isError}
				executionId={executionId}
				select={setExecutionId}
			/>
			{opened?.executionId && (
				<ProjectOutput
					key={opened.executionId}
					client={client}
					projectId={opened.projectId}
					executionId={opened.executionId}
					label={opened.label}
				/>
			)}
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
								await client.projects.unlinkFolder(detail.data.project.id, id);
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
							manageFolder(async () => {
								await operation();
								setExecutionId(null);
							}, "履歴を更新しました。")
						}
					/>
					<ProjectHistory detail={detail.data} openResource={openResource} />
					{latest && detail.data.available.planner && (
						<Button
							variant="secondary"
							disabled={pending}
							onClick={() => void plan()}
						>
							計画を作成
						</Button>
					)}
				</section>
			)}
			<form
				onSubmit={(event) => {
					event.preventDefault();
					void submit();
				}}
			>
				<label>
					{projectId ? "このプロジェクトの続き" : "作りたいもの"}
					<textarea
						rows={4}
						value={text}
						maxLength={4000}
						disabled={pending}
						onChange={(event) => setText(event.target.value)}
					/>
				</label>
				<Button type="submit" disabled={pending || !text.trim()}>
					要望を保存
				</Button>
			</form>
			{detail.data && latest && !detail.data.available.planner && (
				<p>
					{projectLinks.length
						? "計画を作成するには、作業フォルダーと計画用 Codex の利用条件を確認してください。"
						: "計画を作成するには、作業フォルダーを追加してください。"}
				</p>
			)}
			{notice && <output>{notice}</output>}
		</div>
	);
}
