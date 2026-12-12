import type { SqliteStore } from "../../../api/infrastructure/sqlite";
import {
	formatResourceUri,
	type ResourceAdapter,
} from "../../../api/domains/resources";
import { saved, listSaved, type Saved } from "../domain";
import { feedFor } from "./client";
export const adapterRef = "adapter:web-blender@1";
const kind = "webblender.model";
export const resourceUri = (id: string) => formatResourceUri(kind, id);
const ref = (row: Saved) => ({
	kind,
	uri: resourceUri(row.id),
	createdAt: row.createdAt,
	label: `Web Blender r${row.revision} · ${row.label}`,
});

export function createBlenderResource(store: SqliteStore): ResourceAdapter {
	return {
		kind,
		fromResultInTransaction(db, result) {
			const id = (result as { savedRef?: unknown } | null)?.savedRef;
			const row = typeof id === "string" ? saved(db, id) : null;
			return row ? [ref(row)] : [];
		},
		getInTransaction(db, id) {
			const row = saved(db, id);
			return row
				? {
						...ref(row),
						targetRef: id,
						adapterRef,
						actions: ["open", "read"],
						preview: `GLB SHA-256 ${row.glbHash}`,
					}
				: null;
		},
		async search(query) {
			const words = query.text.split(/\s+/).filter(Boolean);
			return store
				.read(listSaved)
				.filter(
					(row) =>
						(!query.since ||
							Date.parse(row.createdAt) >= Date.parse(query.since)) &&
						(!query.until ||
							Date.parse(row.createdAt) < Date.parse(query.until)) &&
						words.every((w) => ref(row).label.includes(w)),
				)
				.slice(0, query.limit)
				.map(ref);
		},
		async read(id) {
			const row = store.read((db) => saved(db, id));
			if (!row) throw Error("item_not_found");
			const data = await feedFor(store).client.read(row.sceneId, row.revision);
			if (data.glbHash !== row.glbHash) throw Error("content_changed");
			const parts = Object.entries(data.report.parts)
				.slice(0, 24)
				.map(
					([name, p]) =>
						`${name} · ${p.size.map((v) => Number(v.toFixed(3))).join(" × ")} mm`,
				);
			return {
				text: [ref(row).label, `SHA-256 ${row.glbHash}`, ...parts].join("\n"),
			};
		},
	};
}
