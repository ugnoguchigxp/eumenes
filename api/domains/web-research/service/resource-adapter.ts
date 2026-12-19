import type { Database } from "bun:sqlite";
import { headWithin } from "../../../infrastructure/context-budget";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import {
	formatResourceUri,
	RESOURCE_LABEL_MAX,
	type ResourceAdapter,
	type ResourceRef,
	type ResourceSearch,
} from "../../resources";
import { byId, finishedRuns, type RunRow } from "../repository";

/**
 * Web research runs have no screen of their own; a run is read, not opened. This placeholder is never offered
 * (the view lists `read` only), and names where a screen would be registered.
 */
const WEB_RESEARCH_RESOURCE_ADAPTER_REF = "adapter:web-research@1";
const KIND = "report";
/** The kind is shared with other owners; this domain's ids carry this prefix. */
const WEB_RESEARCH_ID_PREFIX = "web-research:";
/** A search reads at most this many finished runs, newest first. */
const SEARCH_WINDOW = 300;
const MARK = "…（以下省略）";

const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value);

/** What the run asked: the search words, or the page address without its query. Gone once the input is scrubbed (14 days). */
function subjectOf(row: RunRow): {
	operation: "lookup" | "read";
	text: string;
} {
	let input: Record<string, unknown> = {};
	try {
		const parsed: unknown = JSON.parse(row.input_json);
		if (isRecord(parsed)) input = parsed;
	} catch {
		// A scrubbed or unreadable input reads as unknown.
	}
	if (row.operation === "lookup")
		return {
			operation: "lookup",
			text: typeof input.query === "string" ? input.query.trim() : "",
		};
	let text = "";
	if (typeof input.url === "string")
		try {
			const url = new URL(input.url);
			text = `${url.host}${url.pathname === "/" ? "" : url.pathname}`;
		} catch {
			// An unreadable address reads as unknown.
		}
	return { operation: "read", text };
}

const labelOf = (row: RunRow) => {
	const { operation, text } = subjectOf(row);
	const prefix = operation === "lookup" ? "Web検索" : "Webページ";
	return [...(text ? `${prefix}: ${text}` : `${prefix}（内容は期限切れ）`)]
		.slice(0, RESOURCE_LABEL_MAX)
		.join("");
};

const idOf = (id: string) =>
	id.startsWith(WEB_RESEARCH_ID_PREFIX)
		? id.slice(WEB_RESEARCH_ID_PREFIX.length)
		: null;

/**
 * Read-only historical report adapter for retired `web_research_runs` rows (`report`, ids `web-research:<runId>`).
 * The delivery buffer is gone, so `read` always reports the run metadata and that its body has expired.
 */
export function createWebResearchResourceAdapter(deps: {
	store: SqliteStore;
}): ResourceAdapter {
	const { store } = deps;
	const finished = (db: Database, id: string) => {
		const runId = idOf(id);
		const row = runId ? byId(db, runId) : null;
		return row && (row.status === "completed" || row.status === "partial")
			? row
			: null;
	};
	const refOf = (row: RunRow): ResourceRef => ({
		uri: formatResourceUri(KIND, `${WEB_RESEARCH_ID_PREFIX}${row.id}`),
		kind: KIND,
		label: labelOf(row),
		createdAt: new Date(row.created_at_ms).toISOString(),
	});
	return {
		kind: KIND,
		fromResultInTransaction(db: Database, result: unknown) {
			if (!isRecord(result)) return [];
			const ids = [
				...(typeof result.runId === "string" ? [result.runId] : []),
				...(Array.isArray(result.runIds)
					? result.runIds.filter((id): id is string => typeof id === "string")
					: []),
				...(typeof result.id === "string" &&
				typeof result.operation === "string"
					? [result.id]
					: []),
			];
			return [...new Set(ids)].flatMap((runId) => {
				const row = finished(db, `${WEB_RESEARCH_ID_PREFIX}${runId}`);
				return row ? [refOf(row)] : [];
			});
		},
		getInTransaction(db: Database, id: string) {
			const row = finished(db, id);
			return row
				? {
						...refOf(row),
						adapterRef: WEB_RESEARCH_RESOURCE_ADAPTER_REF,
						targetRef: `${WEB_RESEARCH_ID_PREFIX}${row.id}`,
						actions: ["read"],
						preview:
							subjectOf(row).operation === "lookup" ? "検索" : "ページ読み取り",
					}
				: null;
		},
		async search(query: ResourceSearch) {
			const words = query.text.split(/\s+/).filter(Boolean);
			const since = query.since ? Date.parse(query.since) : null;
			const until = query.until ? Date.parse(query.until) : null;
			return store
				.read((db) => finishedRuns(db, SEARCH_WINDOW))
				.filter((row) => {
					if (since !== null && row.created_at_ms < since) return false;
					if (until !== null && row.created_at_ms > until) return false;
					const { text } = subjectOf(row);
					return words.every((word) => text.includes(word));
				})
				.slice(0, query.limit)
				.map(refOf);
		},
		async read(id: string) {
			const row = store.read((db) => finished(db, id));
			if (!row) throw new Error("item_not_found");
			const subject = subjectOf(row);
			const head = [
				`${subject.operation === "lookup" ? "Web検索" : "Webページ読み取り"}（${row.status === "partial" ? "一部のみ" : "完了"}）`,
				`実施: ${new Date(row.created_at_ms).toISOString()}`,
				subject.text
					? `対象: ${headWithin(subject.text, 60, MARK).text}`
					: "対象: 記録の期限切れ",
			].join("\n");
			return {
				text: `${head}\n結果の本文は保持期限を過ぎています。`,
			};
		},
	};
}
