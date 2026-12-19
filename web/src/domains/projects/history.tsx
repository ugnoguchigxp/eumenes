import { Button } from "@eumenes/design-system";
import type { EumenesClient } from "../../../../client";

export function ProjectHistory({
	detail,
}: {
	detail: Awaited<ReturnType<EumenesClient["projects"]["detail"]>>;
}) {
	const stateOf = (versionId: string) => {
		const version = detail.versions.find(({ id }) => id === versionId);
		const request = detail.requests.find(({ id }) => id === version?.requestId);
		if (request?.sourceState === "withdrawn") return "（撤回済み）";
		if (
			request?.sourceState === "superseded" ||
			(request && request.versionId !== versionId)
		)
			return "（旧版）";
		return "";
	};
	return (
		<>
			{detail.reports.map((report) => (
				<details id={report.id} key={report.id}>
					<summary>
						{report.status === "completed" ? "完了報告" : "作業報告と残件"}
						{stateOf(report.versionId)}
					</summary>
					<p className="projects-text">{report.body}</p>
				</details>
			))}
			{detail.versions.map((version, index) => (
				<details key={version.id}>
					<summary>
						設計と実装計画 第{detail.versions.length - index}版
						{stateOf(version.id)}
					</summary>
					<p className="projects-text">{version.payload.design}</p>
					<p className="projects-text">{version.payload.plan}</p>
					<ul>
						{version.payload.tasks.map((task) => (
							<li key={task.id} className="projects-text">
								{task.label} ·{" "}
								{task.assignee === "claude-code" ? "Claude Code" : "Codex CLI"}
								{task.checks?.map((args, i) => (
									<code key={i}>{`\nBun ${JSON.stringify(args)}`}</code>
								))}
							</li>
						))}
					</ul>
				</details>
			))}
		</>
	);
}

export function ProjectList({
	projects,
	query,
	queryChanged,
	projectId,
	select,
	disabled,
}: {
	projects: Awaited<
		ReturnType<EumenesClient["projects"]["workspace"]>
	>["projects"];
	query: string;
	queryChanged(value: string): void;
	projectId: string | null;
	select(id: string | null): void;
	disabled: boolean;
}) {
	return (
		<section aria-label="プロジェクト履歴">
			<h2>プロジェクト履歴</h2>
			<label>
				検索{" "}
				<input
					type="search"
					value={query}
					maxLength={120}
					onChange={(event) => queryChanged(event.target.value)}
				/>
			</label>
			<ul>
				{projects.map((item) => (
					<li key={item.id}>
						<Button
							variant="ghost"
							disabled={disabled}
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
				disabled={disabled}
				onClick={() => select(null)}
			>
				新しいプロジェクト
			</Button>
		</section>
	);
}
