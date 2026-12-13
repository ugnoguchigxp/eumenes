import type { SqliteStore } from "../../infrastructure/sqlite";
import { documentName } from "../../infrastructure/markdown-filename";
import type { ConversationService } from "../../domains/conversation";
import type { DialogueService } from "../../domains/dialogue";
import {
	agentControl,
	agentSystemMessage,
	type PlanningInference,
	type Receipt,
} from "../../domains/inference";
import type { ComposeHost, ComposeSources } from "../../domains/markdown";
import type { MemoryService } from "../../domains/memory";
import { scratchUri, type ScratchStore } from "../../domains/scratch";
import type { NoteDocumentPort } from "../agency/host-types";

export function markdownComposeHost(options: {
	store: SqliteStore;
	conversation: ConversationService;
	dialogue: Pick<
		DialogueService,
		"executionSourceInTransaction" | "recordRunFailureInTransaction"
	>;
	memory?: Pick<MemoryService, "isSourceRevokedInTransaction">;
	inference: PlanningInference;
	notes: Pick<
		NoteDocumentPort,
		"listComposeSourcesInTransaction" | "readComposeSourceInTransaction"
	>;
	scratch?: ScratchStore;
}): ComposeHost<Receipt> | undefined {
	const { store, conversation, dialogue, memory, inference, notes, scratch } =
		options;
	if (
		!scratch ||
		!inference.captureUserControlInTransaction ||
		!inference.executeControl ||
		!inference.acceptInTransaction ||
		!notes.listComposeSourcesInTransaction ||
		!notes.readComposeSourceInTransaction
	)
		return undefined;
	const source: ComposeSources = {
		validInTransaction(db, input) {
			const authority = dialogue.executionSourceInTransaction(db, input.runId);
			return (
				authority?.conversationId === input.conversationId &&
				authority.messageId === input.messageId &&
				authority.digest === input.digest &&
				authority.request === input.request
			);
		},
		search(db, input, taskId, query) {
			const key = `markdown-compose:${taskId}`;
			try {
				const found = conversation.historySearchInTransaction(
					db,
					{
						key,
						conversationId: input.conversationId,
						deadline: Date.now() + 30_000,
						excludeMessageId: input.messageId,
					},
					{
						query: query.text,
						limit: 20,
						...(query.from ? { from: query.from } : {}),
						...(query.until ? { until: query.until } : {}),
					},
				);
				return found.candidates
					.filter(
						(item) => !memory?.isSourceRevokedInTransaction(db, item.messageId),
					)
					.map((item) => ({
						id: item.messageId,
						role: item.speaker,
						at: item.createdAt,
						excerpt: item.text.slice(0, 350),
					}));
			} finally {
				conversation.releaseHistory(key);
			}
		},
		range(db, input, first, after) {
			const page = conversation.historyRangeInTransaction(
				db,
				input.conversationId,
				{ first, before: input.messageId, after },
			);
			if (memory?.isSourceRevokedInTransaction(db, first))
				throw new Error("markdown_compose_source_changed");
			return {
				next: page.next,
				items: page.items
					.filter(({ id }) => !memory?.isSourceRevokedInTransaction(db, id))
					.map(({ id, role, at, text, digest, revision, truncated }) => ({
						id,
						kind: "message",
						label: role === "user" ? "利用者" : "Eumenes",
						at,
						text,
						digest,
						revision,
						truncated,
					})),
			};
		},
		notes(db, input, limit) {
			const message = conversation.messageInTransaction(
				db,
				input.messageId,
			)?.message;
			return message
				? notes.listComposeSourcesInTransaction!(
						db,
						input.conversationId,
						Date.parse(message.createdAt),
						limit,
					)
				: [];
		},
		note: notes.readComposeSourceInTransaction!,
		response(db, input, messageId) {
			const reply = conversation.messageInTransaction(db, messageId)?.message;
			if (!reply?.runId || reply.runId === input.runId) return null;
			const authority = dialogue.executionSourceInTransaction(db, reply.runId);
			return authority?.conversationId === input.conversationId &&
				authority.messageId === messageId
				? { messageId, digest: authority.digest, text: authority.request }
				: null;
		},
		validReferenceInTransaction(db, input, ref) {
			if (ref.kind === "note") {
				const note = source.note(db, input, ref.id);
				return note?.revision === ref.revision && note.digest === ref.digest;
			}
			const message = conversation.sourceInTransaction(db, ref.id);
			return (
				message.state === "available" &&
				message.message.conversationId === input.conversationId &&
				message.revision === ref.revision &&
				message.digest === ref.digest &&
				!memory?.isSourceRevokedInTransaction(db, ref.id)
			);
		},
	};
	return {
		sources: source,
		async complete(input, signal) {
			const id = await store.write((db) => {
				signal.throwIfAborted();
				input.assertCurrent(db);
				return inference.captureUserControlInTransaction!(db, {
					subject: input.subject,
					deadline: Math.min(input.deadline, Date.now() + input.attemptMs),
					attemptMs: input.attemptMs,
					maxOutputTokens: input.phase === "write" ? 8_000 : 1_000,
					route: "subagent",
					structuredOutput: true,
				});
			});
			const control = agentControl({
				profile: input.profile,
				skills: input.skills,
				rules: "",
				tools: [],
				outputSchema: input.schema,
			});
			const receipt = await inference.executeControl!(
				id,
				[
					agentSystemMessage(control),
					{
						role: "user",
						content: JSON.stringify({ phase: input.phase, data: input.data }),
					},
				],
				signal,
				control,
			);
			return { value: receipt.value, receipt };
		},
		acceptInTransaction: inference.acceptInTransaction,
		async writeLocal(input, signal) {
			signal.throwIfAborted();
			if (!("conversationId" in input))
				throw new Error("markdown_owner_mismatch");
			const item = await scratch.put({
				id: input.id,
				conversationId: input.conversationId,
				name: `${documentName(input.title) || "まとめ"}.md`,
				mime: "text/markdown",
				data: new TextEncoder().encode(input.markdown),
				origin: "written",
				maker: "Markdown文書作成",
				internal: true,
			});
			return scratchUri(item.id);
		},
		hasLocal: (id) => !!scratch.get(id),
		forgetLocal(id) {
			const item = scratch.get(id);
			if (item) scratch.forgetWritten(id, item.conversationId);
		},
		onArchiveFailureInTransaction(db, source, archive) {
			if (archive.code)
				dialogue.recordRunFailureInTransaction(db, {
					runId: source.runId,
					operation: "markdown.archive",
					code: archive.code,
					status: archive.httpStatus,
				});
		},
	};
}
