import { z } from "zod";
import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import { headWithin } from "../../../infrastructure/context-budget";
import {
	formatResourceUri,
	type ResourceAdapter,
	type ResourceRef,
} from "../../resources";
import {
	generatedRow,
	generatedValue,
	generatedReceipt,
} from "../repository/generated";
import { row, list, type Workspace } from "../repository";
import type { MarkdownService } from "./index";
import { NOTE_ARCHIVE_TARGET } from "./note-search";

export function createMarkdownResourceAdapter(
	store: SqliteStore,
	hasLocal?: (id: string) => boolean,
	generated?: Pick<
		MarkdownService["generated"],
		"localPreviewInTransaction" | "visibleInTransaction"
	>,
	noteSearch?: MarkdownService["noteSearch"],
): ResourceAdapter {
	const local = (
		db: Database,
		value: NonNullable<ReturnType<typeof generatedRow>>,
	) =>
		generatedValue(value).retention === "local"
			? !!generated?.localPreviewInTransaction(db, value.id)
			: hasLocal?.(value.id) === true;
	const available = (
		db: Database,
		value: NonNullable<ReturnType<typeof generatedRow>>,
	) => {
		const receipt = generatedReceipt(value);
		return (
			value.state === "settled" &&
			generated?.visibleInTransaction(db, value.id) !== false &&
			(receipt.archive.state === "saved" ||
				(receipt.local.state === "saved" && local(db, value)))
		);
	};
	const ref = (value: Workspace): ResourceRef => ({
		uri: formatResourceUri("markdown.document", value.id),
		kind: "markdown.document",
		label: [...value.title].slice(0, 120).join(""),
		createdAt: new Date(value.created_at).toISOString(),
	});
	const generatedRef = (db: Database, id: string) => {
		const value = generatedRow(db, id);
		if (!value || !available(db, value)) return null;
		return {
			uri: formatResourceUri("markdown.document", `generated-${id}`),
			kind: "markdown.document",
			label: [...generatedValue(value).title].slice(0, 120).join(""),
			createdAt: new Date(value.created_at).toISOString(),
		};
	};
	return {
		kind: "markdown.document",
		fromResultInTransaction(db, result, context) {
			if (!result || typeof result !== "object") return [];
			const parsed = z
				.object({
					document: z.object({
						id: z.uuid(),
						title: z.string(),
						path: z.string(),
						archive: z.object({
							state: z.string(),
							sourceId: z.string().optional(),
						}),
						local: z.object({ state: z.string() }).optional(),
					}),
				})
				.safeParse(result);
			if (parsed.success) {
				const output = parsed.data;
				const r = generatedRow(db, output.document.id),
					ref = generatedRef(db, output.document.id);
				if (!r || !ref) return [];
				const input = generatedValue(r),
					saved = generatedReceipt(r);
				return "conversationId" in input &&
					input.conversationId === context.conversationId &&
					input.sourceRunId === context.runId &&
					output.document.title === input.title &&
					output.document.path === input.path &&
					((output.document.archive.state === "saved" &&
						saved.archive.state === "saved" &&
						output.document.archive.sourceId === saved.archive.sourceId) ||
						(output.document.local?.state === "saved" &&
							saved.local.state === "saved" &&
							local(db, r)))
					? [ref]
					: [];
			}
			const r = result as { documentId?: string; savedRef?: string };
			const value = row(db, r.documentId ?? r.savedRef ?? "");
			return value ? [ref(value)] : [];
		},
		getInTransaction(db, id) {
			if (id.startsWith(NOTE_ARCHIVE_TARGET)) {
				const documentId = id.slice(NOTE_ARCHIVE_TARGET.length);
				const ref = generatedRef(db, documentId);
				return ref &&
					noteSearch?.provenanceInTransaction(db, documentId) &&
					noteSearch.linkArchiveInTransaction(db, documentId)
					? {
							...ref,
							uri: formatResourceUri("markdown.document", id),
							adapterRef: "adapter:markdown@1",
							targetRef: id,
							actions: ["open", "read"],
							preview: "調査文書",
						}
					: null;
			}
			if (id.startsWith("generated-")) {
				const ref = generatedRef(db, id.slice("generated-".length));
				return ref
					? {
							...ref,
							adapterRef: "adapter:markdown@1",
							targetRef: id,
							actions: ["open", "read"],
							preview: "調査文書",
						}
					: null;
			}
			const value = row(db, id);
			return value
				? {
						...ref(value),
						adapterRef: "adapter:markdown@1",
						targetRef: id,
						actions: ["open", "read"],
						preview: value.source_id
							? "Docling Deskの文書（作業中の変更を含む）"
							: "作業用下書き",
					}
				: null;
		},
		async search(query) {
			return store
				.read((db) => list(db).map((item) => row(db, item.id)!))
				.filter(
					(value) =>
						(!query.text || value.title.includes(query.text)) &&
						(!query.since || value.updated_at >= Date.parse(query.since)) &&
						(!query.until || value.updated_at <= Date.parse(query.until)),
				)
				.slice(0, query.limit)
				.map(ref);
		},
		async read(id, signal) {
			if (id.startsWith(NOTE_ARCHIVE_TARGET)) {
				if (!noteSearch) throw new Error("item_not_found");
				const note = await noteSearch.archivePreview(
					id.slice(NOTE_ARCHIVE_TARGET.length),
					signal ?? AbortSignal.timeout(30000),
				);
				return {
					text: headWithin(
						note.markdown,
						560,
						"…（全文は文書画面で確認できます）",
					).text,
				};
			}
			if (id.startsWith("generated-")) {
				const r = store.read((db) => {
					const row = generatedRow(db, id.slice("generated-".length));
					return row && available(db, row) ? row : null;
				});
				if (!r) throw new Error("item_not_found");
				return {
					text: headWithin(
						generatedValue(r).markdown,
						560,
						"…（全文は文書画面で確認できます）",
					).text,
				};
			}
			const value = store.read((db) => row(db, id));
			if (!value) throw new Error("item_not_found");
			return {
				text: headWithin(
					JSON.stringify({
						title: value.title,
						revision: value.revision,
						storage: value.source_id ? "Docling Desk" : "draft",
						document: JSON.parse(value.content_json),
					}),
					560,
					"…（以下省略）",
				).text,
			};
		},
	};
}
