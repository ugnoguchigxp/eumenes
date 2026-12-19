import { Button, Input, Textarea } from "@eumenes/design-system";
import {
	PROJECT_DOCUMENT_KIND,
	projectDocumentTarget,
} from "../../../../api/domains/projects/contracts";
import { formatResourceUri } from "../../../../api/domains/resources/contracts";
import type { EumenesClient } from "../../../../client";

export function ProjectHistory({
	detail,
	openResource,
}: {
	detail: Awaited<ReturnType<EumenesClient["projects"]["detail"]>>;
	openResource?(uri: string): void;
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
	const documents = [
		...detail.reports.map((report) => ({
			kind: "report" as const,
			id: report.id,
			label:
				(report.status === "completed" ? "完了報告" : "作業報告と残件") +
				stateOf(report.versionId),
		})),
		...detail.versions.map(({ id }, index) => ({
			kind: "plan" as const,
			id,
			label:
				`設計・実装計画書 第${detail.versions.length - index}版` + stateOf(id),
		})),
	];
	if (!openResource || !documents.length) return null;
	return (
		<ul aria-label="案件文書">
			{documents.map(({ kind, id, label }) => (
				<li key={id}>
					<Button
						variant="secondary"
						onClick={() =>
							openResource(
								formatResourceUri(
									PROJECT_DOCUMENT_KIND,
									projectDocumentTarget(kind, id),
								),
							)
						}
					>
						{label}
					</Button>
				</li>
			))}
		</ul>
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
				<Input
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

export function ProjectRequestForm({
	existing,
	text,
	disabled,
	change,
	submit,
}: {
	existing: boolean;
	text: string;
	disabled: boolean;
	change(text: string): void;
	submit(): Promise<void>;
}) {
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			<label>
				{existing ? "このプロジェクトの続き" : "作りたいもの"}
				<Textarea
					rows={4}
					value={text}
					maxLength={4000}
					disabled={disabled}
					onChange={(event) => change(event.target.value)}
				/>
			</label>
			<Button type="submit" disabled={disabled || !text.trim()}>
				要望を保存
			</Button>
		</form>
	);
}
