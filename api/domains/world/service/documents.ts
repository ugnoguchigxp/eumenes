import type { Database } from "bun:sqlite";
import { isExcluded } from "../repository/working-set";
import { createWorldMaintenance } from "./maintenance";
import { createWorldReviews } from "./reviews";
import type { WorldService } from "./world-service";
import { sha256Hex } from "../../../infrastructure/digest";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import {
	worldDocumentInput,
	worldDocumentsInput,
	worldDocumentPageInput,
	type WorldDocumentScope,
} from "../contracts/documents";
import {
	insertDocument,
	pageDocuments,
	readDocument,
	searchDocuments,
} from "../repository/documents";

/** Host-owned reference material. Import is not extraction, adoption, or verification of external truth. */
export function createWorldDocuments(store: SqliteStore, world?: WorldService) {
	const unavailable = (db: Database, scope: WorldDocumentScope) => {
		if (!world) return null;
		const status = world.statusInTransaction(db, scope);
		return !status.enabled
			? "world_disabled"
			: !status.usable
				? "world_unavailable"
				: null;
	};
	const api = {
		maintenance: createWorldMaintenance(store, world),
		reviews: createWorldReviews(world),
		listReviewSubjects: (scope: WorldDocumentScope, search?: string) =>
			store.readSnapshot((db) =>
				api.reviews.listSubjectsInTransaction(db, scope, search),
			),
		pageInTransaction(
			db: Database,
			scope: WorldDocumentScope,
			raw: unknown = {},
		) {
			const read = () => {
				const code = unavailable(db, scope);
				if (code) throw new Error(code);
				return pageDocuments(db, scope, worldDocumentPageInput.parse(raw));
			};
			return db.inTransaction ? read() : db.transaction(read)();
		},
		async import(scope: WorldDocumentScope, raw: unknown) {
			const doc = worldDocumentInput.parse(raw);
			if (
				Buffer.byteLength(doc.content) > 262144 ||
				`sha256:${sha256Hex(doc.content)}` !== doc.digest
			)
				throw new Error("document_digest_mismatch");
			return store.write((db) => {
				const previous = readDocument(db, scope, doc.id);
				if (previous) {
					if (previous.withdrawn) throw new Error("document_withdrawn");
					if (
						Object.entries(doc).some(
							([key, value]) => previous[key as keyof typeof doc] !== value,
						)
					)
						throw new Error("document_revision_conflict");
					return { status: "unchanged" as const };
				}
				insertDocument(db, scope, doc);
				return { status: "inserted" as const };
			});
		},
		lookupInTransaction(db: Database, scope: WorldDocumentScope, raw: unknown) {
			const code = unavailable(db, scope);
			if (code) throw new Error(code);
			const input = worldDocumentsInput.parse(raw);
			if (!!input.query === !!input.documentId)
				throw new Error("invalid_input");
			const offset = input.offset ?? 0;
			if (input.query) {
				const found = searchDocuments(db, scope, input.query, offset);
				const documents: Array<{
					id: string;
					title: string;
					collection: string;
				}> = [];
				for (const row of found.slice(0, 10)) {
					const item = {
						id: row.id,
						title: [...row.title].slice(0, 80).join(""),
						collection: [...row.collection].slice(0, 50).join(""),
					};
					if (Buffer.byteLength(JSON.stringify([...documents, item])) > 2400)
						break;
					documents.push(item);
				}
				return {
					kind: "search" as const,
					documents,
					...(found.length > documents.length
						? { nextOffset: offset + documents.length }
						: {}),
				};
			}
			const doc = readDocument(db, scope, input.documentId!);
			if (
				!doc ||
				doc.withdrawn ||
				isExcluded(db, scope, "document", doc.id, doc.revision)
			)
				throw new Error("not_found");
			const chars = [...doc.content];
			if (offset >= chars.length) throw new Error("invalid_offset");
			// At most 8 KiB even for four-byte characters; boundaries never split a code point.
			const end = Math.min(offset + 2048, chars.length);
			const { content: _content, withdrawn: _withdrawn, ...metadata } = doc;
			return {
				kind: "document" as const,
				...metadata,
				text: chars.slice(offset, end).join(""),
				offset,
				end,
				complete: offset === 0 && end === chars.length,
				...(end < chars.length ? { nextOffset: end } : {}),
			};
		},
		isCurrentInTransaction(
			db: Database,
			scope: WorldDocumentScope,
			id: string,
			revision: string,
		) {
			if (unavailable(db, scope)) return false;
			const doc = readDocument(db, scope, id);
			return (
				!!doc &&
				!doc.withdrawn &&
				doc.revision === revision &&
				!isExcluded(db, scope, "document", doc.id, doc.revision)
			);
		},
	};
	return api;
}
export type WorldDocuments = ReturnType<typeof createWorldDocuments>;
