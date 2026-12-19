import { Button } from "@eumenes/design-system";
import type { ActiveTask } from "../../../../api/domains/projects/contracts";

export type ProjectExecution = ActiveTask & { executionId: string };

export const projectAssignee = {
	"claude-code": "Claude Code",
	"codex-cli": "Codex CLI",
};

export function ProjectTasks({
	tasks,
	loading,
	error,
	open,
}: {
	tasks: ActiveTask[];
	loading: boolean;
	error: boolean;
	open(execution: ProjectExecution, trigger: HTMLButtonElement): void;
}) {
	return (
		<section aria-label="アクティブタスク">
			{loading ? (
				<p>読み込み中です。</p>
			) : error ? (
				<p role="alert">タスク一覧を取得できません。</p>
			) : !tasks.length ? (
				<p>実行中のタスクはありません。</p>
			) : (
				<ul className="projects-task-list">
					{tasks.map((task) => (
						<li key={`${task.requestId}:${task.taskId}`}>
							<Button
								variant="ghost"
								size="sm"
								type="button"
								className="projects-task-row"
								title={`${task.projectTitle} · ${task.label} · ${projectAssignee[task.assignee]}`}
								aria-label={`${task.label}、${task.status}（${task.projectTitle}・${projectAssignee[task.assignee]}）`}
								disabled={!task.executionId}
								onClick={(event) => {
									if (task.executionId) {
										open(
											{ ...task, executionId: task.executionId },
											event.currentTarget,
										);
									}
								}}
							>
								<span className="projects-task-content">
									<span className="projects-task-title">{task.label}</span>
									<span className="projects-task-status">{task.status}</span>
								</span>
							</Button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
