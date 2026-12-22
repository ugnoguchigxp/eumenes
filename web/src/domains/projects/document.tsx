import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useProjectScreen, type ReportProjectView } from "./screen";
import type { PublicScreenState } from "../toolchain-artifacts/screen-observation";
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
				document.kind === "plan" && (
					<>
						<h2>設計</h2>
						<p>{document.plan.design}</p>
						<h2>実装計画</h2>
						<p>{document.plan.plan}</p>
						<h3>確認する条件</h3>
						<ul>
							{document.plan.conditions.map(
								({ id, text, verification, mandatory }) => (
									<li key={id}>
										{text}
										{mandatory === false && "（任意）"}
										{verification === "external" && "（別経路での検証が必要）"}
									</li>
								),
							)}
						</ul>
						<h3>担当と検査</h3>
						<ul>
							{document.plan.tasks.map((task) => (
								<li key={task.id}>
									{task.label}（
									{task.assignee === "claude-code"
										? "Claude Code"
										: "Codex CLI"}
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
				)
			)}
			{document.kind !== "report" && document.preparation && (
				<section>
					<h2>事前調査・設計</h2>
					<p>{document.preparation.design}</p>
					<p>調査した版 {document.preparation.sourceRevision}</p>
					<h3>依頼と完了条件</h3>
					<ul>
						{document.preparation.requirements.map((r) => (
							<li key={r.id}>
								{r.id} {r.kind === "constraint" ? "制約" : "成果条件"}{" "}
								{r.excerpt} ／ {r.condition}
							</li>
						))}
					</ul>
					<h3>根拠と設計判断</h3>
					<ul>
						{document.preparation.internal.map((item) => (
							<li key={item.id}>
								{item.id}{" "}
								<code>
									{item.path}:{item.start}–{item.end}
								</code>{" "}
								{item.symbol} {item.fact}
							</li>
						))}
					</ul>
					<p>{document.preparation.externalStatus}</p>
					<ul>
						{document.preparation.external.map((item) => (
							<li key={item.id}>
								{item.id} {item.fact} <a href={item.url}>{item.heading}</a>
								（対象版 {item.version}、確認日 {item.observedOn}）
							</li>
						))}
					</ul>
					<ul>
						{document.preparation.assessment.map((item) => (
							<li key={item.id}>
								{item.id} {item.path} {item.symbol} {item.text}（
								{
									{
										open: "未解消",
										resolved: "解消",
										recheck: "再確認が必要",
										out_of_scope: "対象外",
									}[item.state]
								}
								、評価版 {item.revision}）
							</li>
						))}
					</ul>
					<ul>
						{document.preparation.decisions.map((item) => (
							<li key={item.id}>
								{item.id} {item.text}（{item.basis.join("、")}）
							</li>
						))}
					</ul>
					{document.preparation.outside.length > 0 && (
						<p>変更範囲外 {document.preparation.outside.join("／")}</p>
					)}
					{document.preparation.unknowns.length > 0 && (
						<p>未確認 {document.preparation.unknowns.join("／")}</p>
					)}
					<h3>計画作成の依頼文</h3>
					<p>{document.preparation.instruction}</p>
				</section>
			)}
		</article>
	);
}

function DocumentReader({
	client,
	artifactRevisionId,
	targetRef,
	conversationId,
	reportView,
}: {
	client: EumenesClient;
	artifactRevisionId: string;
	targetRef: string;
	conversationId: string;
	reportView: ReportProjectView;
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
		refetchInterval: 5000,
		gcTime: 0,
		retry: false,
	});
	const doc = query.data?.data as ProjectDocument | undefined;
	useProjectScreen(
		client,
		conversationId,
		reportView,
		query.isError
			? null
			: query.isFetchedAfterMount && doc
				? { kind: "document", target: targetRef, state: doc.state }
				: undefined,
		targetRef,
	);
	if (query.isError) return <p role="alert">この案件文書を開けません。</p>;
	if (!query.isFetchedAfterMount || !query.data)
		return <output>案件文書を読み込んでいます。</output>;
	return <DocumentView document={query.data.data as ProjectDocument} />;
}

export const projectDocumentsWebAdapter: WebArtifactAdapter = {
	adapterRef: PROJECT_DOCUMENT_ADAPTER,
	useArtifact({
		client,
		artifactRevisionId,
		targetRef,
		visible,
		conversationId = "main",
	}) {
		const [screenState, reportView] = useState<PublicScreenState>({
			selection: "loading",
		});
		const render = useCallback(
			() =>
				visible &&
				targetRef && (
					<DocumentReader
						key={targetRef}
						client={client}
						artifactRevisionId={artifactRevisionId}
						targetRef={targetRef}
						conversationId={conversationId}
						reportView={reportView}
					/>
				),
			[visible, targetRef, client, artifactRevisionId, conversationId],
		);
		return {
			phase: targetRef
				? { kind: "ready" }
				: { kind: "blocked", message: "この案件文書を開けません。" },
			screenState,
			hostViews: { "project-document": render },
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
