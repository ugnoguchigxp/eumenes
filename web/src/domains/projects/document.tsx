import { useQuery } from "@tanstack/react-query";
import type { EumenesClient } from "../../../../client";
import {
	PROJECT_DOCUMENT_ADAPTER,
	type ProjectDocument,
} from "../../../../api/domains/projects/contracts";
import { queryRoots } from "../../queryKeys";
import type { WebArtifactAdapter } from "../toolchain-artifacts/registry";
import "./workspace.css";

function DocumentView({ document }: { document: ProjectDocument }) {
	return (
		<article aria-label="案件文書" className="projects-document projects-text">
			{document.state !== "current" && (
				<p>{document.state === "withdrawn" ? "撤回済み" : "旧版"}</p>
			)}
			{document.kind === "report" ? (
				<>
					<h2>{document.title}</h2>
					<p>{document.body}</p>
				</>
			) : (
				<>
					<h2>設計</h2>
					<p>{document.plan.design}</p>
					<h2>実装計画</h2>
					<p>{document.plan.plan}</p>
					<h3>確認する条件</h3>
					<ul>
						{document.plan.conditions.map(({ id, text }) => (
							<li key={id}>{text}</li>
						))}
					</ul>
					<h3>担当と検査</h3>
					<ul>
						{document.plan.tasks.map((task) => (
							<li key={task.id}>
								{task.label}（
								{task.assignee === "claude-code" ? "Claude Code" : "Codex CLI"}
								）
								{task.after.length > 0 && (
									<div>先行タスク {task.after.join("、")}</div>
								)}
								{task.readablePaths.length > 0 && (
									<div>参照 {task.readablePaths.join("、")}</div>
								)}
								{task.writablePaths.length > 0 && (
									<div>編集 {task.writablePaths.join("、")}</div>
								)}
								{task.checks?.map((check, index) => (
									<div key={index}>
										<code>Bun {JSON.stringify(check)}</code>
									</div>
								))}
							</li>
						))}
					</ul>
					{document.plan.delegations.length > 0 && (
						<>
							<h3>任せられる修正</h3>
							<ul>
								{document.plan.delegations.map((item) => (
									<li key={item.id}>
										{item.id} {item.description}
										<div>
											修正 {item.tasks.join("、")}／再検査{" "}
											{item.verificationTasks?.join("、") || "指定なし"}／条件{" "}
											{item.conditions?.join("、") || "指定なし"}
										</div>
										<div>
											上限 {item.maxAttempts}回／期限{" "}
											<time dateTime={new Date(item.expiresAt).toISOString()}>
												{new Date(item.expiresAt).toLocaleString("ja-JP")}
											</time>
										</div>
									</li>
								))}
							</ul>
						</>
					)}
				</>
			)}
		</article>
	);
}

function DocumentReader({
	client,
	artifactRevisionId,
	targetRef,
}: {
	client: EumenesClient;
	artifactRevisionId: string;
	targetRef: string;
}) {
	const query = useQuery({
		queryKey: [
			queryRoots.projectDocuments,
			client.identity,
			artifactRevisionId,
			targetRef,
		],
		queryFn: ({ signal }) =>
			client.toolchainArtifactSource(
				artifactRevisionId,
				"document",
				targetRef,
				signal,
			),
		staleTime: 0,
		gcTime: 0,
		retry: false,
	});
	if (query.isError) return <p role="alert">この案件文書を開けません。</p>;
	if (!query.isFetchedAfterMount || !query.data)
		return <output>案件文書を読み込んでいます。</output>;
	return <DocumentView document={query.data.data as ProjectDocument} />;
}

export const projectDocumentsWebAdapter: WebArtifactAdapter = {
	adapterRef: PROJECT_DOCUMENT_ADAPTER,
	useArtifact({ client, artifactRevisionId, targetRef, visible }) {
		return {
			phase: targetRef
				? { kind: "ready" }
				: { kind: "blocked", message: "この案件文書を開けません。" },
			hostViews: {
				"project-document": () =>
					visible &&
					targetRef && (
						<DocumentReader
							key={targetRef}
							client={client}
							artifactRevisionId={artifactRevisionId}
							targetRef={targetRef}
						/>
					),
			},
			snapshot: { document: { kind: "project-document", revision: 1 } },
			targetOf: () => undefined,
			local: async () => ({
				status: "rejected",
				message: "この操作は利用できません。",
			}),
			settled: () => {},
			refresh: () => {},
		};
	},
};
