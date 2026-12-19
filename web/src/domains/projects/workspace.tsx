import { useQuery } from "@tanstack/react-query";
import { Button } from "@eumenes/design-system";
import { useRef, useState } from "react";
import type { EumenesClient } from "../../../../client";
import { ApiError } from "../../../../client/transport";
import { ProjectOutput } from "./output";
import "./workspace.css";

const errors: Record<string, string> = {
	project_not_found: "プロジェクトを開けません。",
	project_revision_changed:
		"プロジェクトが更新されました。内容を確認してからもう一度操作してください。",
	project_planner_unverified: "保存条件を確認できた計画用 Codex がありません。",
};
const humanError = (err: unknown) =>
	err instanceof ApiError
		? (errors[err.message] ?? "操作を確認できませんでした。")
		: "接続を確認してください。";

export function ProjectWorkspace({
	client,
	conversationId,
}: {
	client: EumenesClient;
	conversationId: string;
}) {
	const [query, setQuery] = useState("");
	const [projectId, setProjectId] = useState<string | null>(null);
	const [executionId, setExecutionId] = useState<string | null>(null);
	const [text, setText] = useState("");
	const [pending, setPending] = useState(false);
	const [notice, setNotice] = useState("");
	const receipt = useRef<{
		text: string;
		projectId: string | null;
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
	const latest = detail.data?.requests[0];
	const opened = workspace.data?.active.find(
		(task) => task.executionId === executionId && executionId,
	);
	function select(id: string | null) {
		setProjectId(id);
		setText("");
		setNotice("");
	}
	async function submit() {
		if (!text.trim() || pending) return;
		setPending(true);
		setNotice("");
		try {
			const body = text.trim();
			const saved = receipt.current;
			const requestId =
				saved?.text === body && saved.projectId === projectId
					? saved.id
					: (receipt.current = {
							text: body,
							projectId,
							id: crypto.randomUUID(),
						}).id;
			const result = await client.projects.submit({
				requestId,
				conversationId,
				text: body,
				...(projectId ? { projectId } : {}),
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
			<section aria-label="アクティブタスク">
				<h2>アクティブタスク</h2>
				{workspace.isPending ? (
					<p>読み込み中です。</p>
				) : workspace.isError ? (
					<p role="alert">タスク一覧を取得できません。</p>
				) : !workspace.data.active.length ? (
					<p>実行中のタスクはありません。</p>
				) : (
					<ul>
						{workspace.data.active.map((task) => (
							<li key={`${task.requestId}:${task.taskId}`}>
								<Button
									variant="ghost"
									disabled={!task.executionId}
									aria-pressed={
										!!task.executionId && task.executionId === executionId
									}
									onClick={() => setExecutionId(task.executionId)}
								>
									{task.projectTitle} · {task.label} ·{" "}
									{task.assignee === "claude-code"
										? "Claude Code"
										: "Codex CLI"}{" "}
									· {task.status}
								</Button>
							</li>
						))}
					</ul>
				)}
			</section>
			{opened?.executionId && (
				<ProjectOutput
					key={opened.executionId}
					client={client}
					projectId={opened.projectId}
					executionId={opened.executionId}
					label={opened.label}
				/>
			)}
			<section aria-label="プロジェクト履歴">
				<h2>プロジェクト履歴</h2>
				<label>
					検索{" "}
					<input
						type="search"
						value={query}
						maxLength={120}
						onChange={(event) => setQuery(event.target.value)}
					/>
				</label>
				<ul>
					{workspace.data?.projects.map((item) => (
						<li key={item.id}>
							<Button
								variant="ghost"
								disabled={pending}
								aria-pressed={projectId === item.id}
								onClick={() => select(item.id)}
							>
								{item.title}
							</Button>
						</li>
					))}
				</ul>
				<Button
					variant="secondary"
					disabled={pending}
					onClick={() => select(null)}
				>
					新しいプロジェクト
				</Button>
			</section>
			{projectId && detail.isError && (
				<p role="alert">プロジェクトを取得できません。</p>
			)}
			{detail.data && (
				<section aria-label="選択中のプロジェクト">
					<h2>{detail.data.project.title}</h2>
					{latest && latest.conversationId !== conversationId && (
						<Button
							variant="secondary"
							disabled={pending}
							onClick={() => void moveContact()}
						>
							この会話を窓口にする
						</Button>
					)}
					<ul>
						{detail.data.messages.map((line) => (
							<li key={line.id} className="projects-text">
								{line.text}
							</li>
						))}
					</ul>
					{detail.data.versions.map((version, index) => (
						<details key={version.id}>
							<summary>
								設計と実装計画 第{detail.data.versions.length - index}版
							</summary>
							<p className="projects-text">{version.payload.design}</p>
							<p className="projects-text">{version.payload.plan}</p>
						</details>
					))}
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
			{workspace.data && !workspace.data.plannerAvailable && (
				<p>計画用 Codex は、履歴を残さない実行経路の確認待ちです。</p>
			)}
			{notice && <output>{notice}</output>}
		</div>
	);
}
