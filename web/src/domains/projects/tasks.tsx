import { Button } from "@eumenes/design-system";
import type { EumenesClient } from "../../../../client";

export function ProjectTasks({
	tasks,
	loading,
	error,
	executionId,
	select,
}: {
	tasks: Awaited<ReturnType<EumenesClient["projects"]["workspace"]>>["active"];
	loading: boolean;
	error: boolean;
	executionId: string | null;
	select(id: string | null): void;
}) {
	return (
		<section aria-label="アクティブタスク">
			<h2>アクティブタスク</h2>
			{loading ? (
				<p>読み込み中です。</p>
			) : error ? (
				<p role="alert">タスク一覧を取得できません。</p>
			) : !tasks.length ? (
				<p>実行中のタスクはありません。</p>
			) : (
				<ul>
					{tasks.map((task) => (
						<li key={`${task.requestId}:${task.taskId}`}>
							<Button
								variant="ghost"
								disabled={!task.executionId}
								aria-pressed={
									!!task.executionId && task.executionId === executionId
								}
								onClick={() => select(task.executionId)}
							>
								{task.projectTitle} · {task.label} ·{" "}
								{task.assignee === "claude-code" ? "Claude Code" : "Codex CLI"}{" "}
								· {task.status}
							</Button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
