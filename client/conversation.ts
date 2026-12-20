import {
	conversationSchema,
	attachmentSchema,
	historySearchResultSchema,
	historyReadResultSchema,
	historyTopicsSchema,
	type HistorySearchInput,
	type HistoryReadInput,
	type ArtifactCapture,
} from "../api/domains/conversation/contracts";
import { callJson, json, withQuery, type Transport } from "./transport";
export function conversationClient(transport: Transport) {
	return {
		uploadAttachment: async (
			id: string,
			requestId: string,
			file: File,
			capture?: ArtifactCapture,
		) => {
			const body = new FormData();
			body.set("file", file);
			if (capture) body.set("capture", JSON.stringify(capture));
			return callJson(
				transport,
				attachmentSchema,
				withQuery(`/api/conversations/${encodeURIComponent(id)}/attachments`, {
					requestId,
				}),
				{ method: "POST", body },
			);
		},
		/** A saved library image as a pending attachment; `requestId` becomes its id. */
		attachLibraryImage: async (
			id: string,
			requestId: string,
			imageId: string,
			signal?: AbortSignal,
		) =>
			callJson(
				transport,
				attachmentSchema,
				`/api/conversations/${encodeURIComponent(id)}/attachments/library`,
				{ ...json({ requestId, imageId }), signal },
			),
		attachmentPreview: async (
			id: string,
			attachmentId: string,
			signal?: AbortSignal,
		) =>
			(
				await transport.call(
					withQuery(
						`/api/conversations/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}/content`,
						{ preview: true },
					),
					{ signal },
				)
			).blob(),
		historySearch: async (
			id: string,
			input: HistorySearchInput,
			signal?: AbortSignal,
		) =>
			callJson(
				transport,
				historySearchResultSchema,
				`/api/conversations/${encodeURIComponent(id)}/history/search`,
				{ ...json(input), signal },
			),
		historyRead: async (
			id: string,
			input: HistoryReadInput,
			signal?: AbortSignal,
		) =>
			callJson(
				transport,
				historyReadResultSchema,
				`/api/conversations/${encodeURIComponent(id)}/history/read`,
				{ ...json(input), signal },
			),
		historyTopics: (id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				historyTopicsSchema,
				`/api/conversations/${encodeURIComponent(id)}/history/topics`,
				{ signal },
			),
		identity: transport.identity,
		conversation: async (id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				conversationSchema,
				`/api/conversations/${encodeURIComponent(id)}`,
				{ signal },
			),
	};
}
export type ConversationClient = Pick<
	ReturnType<typeof conversationClient>,
	"identity" | "conversation"
>;

export type {
	HistoryView,
	HistoryScope,
} from "../api/domains/conversation/contracts";
