import { z } from "zod";
import type { Database } from "bun:sqlite";
import { headWithin } from "../../../infrastructure/context-budget";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import {
	formatResourceUri,
	RESOURCE_LABEL_MAX,
	type ResourceAdapter,
} from "../../resources";
import { vectorizationAdapterRef, vectorizationKind } from "../contracts";
import { completed, row, svgName, type ConversionRow } from "../repository";

const resultSchema = z.object({ jobId: z.uuid() });
const refOf = (r: ConversionRow) => ({
	kind: vectorizationKind,
	uri: formatResourceUri(vectorizationKind, r.id),
	label: svgName(r.source_name).slice(0, RESOURCE_LABEL_MAX),
	createdAt: new Date(r.created_at).toISOString(),
});
const saved = (db: Database, id: string) => {
	const r = row(db, id);
	return r?.state === "completed" ? r : null;
};
export function createImageVectorizationResourceAdapter(
	store: SqliteStore,
): ResourceAdapter {
	return {
		kind: vectorizationKind,
		fromResultInTransaction(db, result, context) {
			const input = resultSchema.safeParse(result);
			const r = input.success ? saved(db, input.data.jobId) : null;
			return r?.conversation_id === context.conversationId ? [refOf(r)] : [];
		},
		getInTransaction(db, id) {
			const r = saved(db, id);
			return r
				? {
						...refOf(r),
						adapterRef: vectorizationAdapterRef,
						targetRef: r.id,
						actions: ["open", "read"],
					}
				: null;
		},
		async search({ text, since, until, limit }) {
			return store.read((db) =>
				completed(
					db,
					text.trim(),
					since ? Date.parse(since) : 0,
					until ? Date.parse(until) : Number.MAX_SAFE_INTEGER,
					limit,
				).map(refOf),
			);
		},
		async read(id) {
			const r = store.read((db) => saved(db, id));
			if (!r) throw new Error("item_not_found");
			return {
				text: headWithin(
					`${svgName(r.source_name)}\n元画像 ${r.source_name}\nSVG形式で保存済み`,
					560,
				).text,
			};
		},
	};
}
