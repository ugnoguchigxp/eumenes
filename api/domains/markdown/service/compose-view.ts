import type { QueueService } from "../../queue";
import { formatResourceUri } from "../../resources";
import { composeAnswer } from "../contracts/compose";
import type { GeneratedReceipt } from "../contracts/generated";
import type { Composition } from "../repository/compose";
import { z } from "zod";

const answerSchema = z.toJSONSchema(composeAnswer);

export function compositionView(input: {
	work: Composition;
	document: GeneratedReceipt | null;
	job: ReturnType<QueueService["getInTransaction"]>;
	accessible: boolean;
	bindingAvailable: boolean;
}) {
	const { work, document, job, accessible, bindingAvailable } = input;
	const { id } = work;
	const saved =
		accessible &&
		work.adopted &&
		document?.state === "settled" &&
		(document.local.state === "saved" || document.archive.state === "saved");
	const unfinished =
		accessible && bindingAvailable && work.deadline > Date.now();
	const status =
		work.state === "cancelled"
			? ("cancelled" as const)
			: saved
				? work.draft?.missing.length
					? ("partial" as const)
					: ("completed" as const)
				: unfinished && work.state === "waiting_user"
					? ("waiting_user" as const)
					: unfinished && document?.state === "pending"
						? ("waiting_child" as const)
						: unfinished && work.state === "active" && job?.state === "queued"
							? ("queued" as const)
							: unfinished &&
								  work.state === "active" &&
								  job?.state === "running"
								? ("deciding" as const)
								: ("failed" as const);
	const code = !bindingAvailable
		? "capability_revoked"
		: !accessible
			? "markdown_compose_source_changed"
			: (work.code ??
				document?.archive.code ??
				job?.errorCode ??
				(unfinished
					? "markdown_compose_unavailable"
					: "markdown_compose_deadline"));
	const archiveStatus =
		document?.archive.state === "saved"
			? "Doclingに保存しました。"
			: document?.archive.state === "unknown"
				? "一時ファイルを作成しました。Doclingの保存結果は未確定です。"
				: `一時ファイルを作成しました。Doclingへの保存は未完了です（${code}）。`;
	return {
		id,
		conversationId: work.source.conversationId,
		request: work.request,
		revision: work.revision,
		status,
		deadline: work.deadline,
		question:
			status === "waiting_user" && work.question
				? {
						...work.question,
						expiresAt: work.deadline,
						inputSchema: answerSchema,
					}
				: null,
		result:
			saved && document && work.draft
				? {
						status: work.draft.missing.length
							? ("partial" as const)
							: ("completed" as const),
						title: document.title,
						summary: `${work.draft.summary} ${archiveStatus}`,
						fulfilled: ["Markdown文書を作成"],
						missing: work.draft.missing,
						refs: [],
						links: [formatResourceUri("markdown.document", `generated-${id}`)],
					}
				: status === "failed"
					? {
							status,
							summary: `Markdown文書を作成できませんでした（${code}）。`,
							fulfilled: [],
							missing: [],
							refs: [],
							code,
						}
					: null,
	};
}
