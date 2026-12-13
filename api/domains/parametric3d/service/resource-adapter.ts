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
import {
	getProject,
	latestVersion,
	listProjects,
	type ProjectRow,
} from "../repository";
import { scope } from "./index";

const KIND = "parametric3d.model";
const SEARCH_WINDOW = 200;
const READ_BUDGET_TOKENS = 560;
const MARK = "…（以下省略）";

const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value);
const titleOf = (row: ProjectRow) => row.title.trim() || "無題の3Dモデル";
const saved = (db: Database, id: string) => {
	const row = getProject(db, id);
	return row?.scope === scope ? row : null;
};

export function createParametric3dResourceAdapter(deps: {
	store: SqliteStore;
	target: (id: string) => { adapterRef: string; targetRef: string };
}): ResourceAdapter {
	const { store } = deps;
	const refOf = (row: ProjectRow): ResourceRef => ({
		uri: formatResourceUri(KIND, row.id),
		kind: KIND,
		label: [...titleOf(row)].slice(0, RESOURCE_LABEL_MAX).join(""),
		createdAt: new Date(row.created_at).toISOString(),
	});
	return {
		kind: KIND,
		fromResultInTransaction(db: Database, result: unknown) {
			if (!isRecord(result)) return [];
			const id =
				result.state === "saved" && typeof result.projectId === "string"
					? result.projectId
					: typeof result.savedRef === "string"
						? result.savedRef
						: null;
			const row = id ? saved(db, id) : null;
			return row ? [refOf(row)] : [];
		},
		getInTransaction(db: Database, id: string) {
			const row = saved(db, id);
			return row
				? {
						...refOf(row),
						...deps.target(row.id),
						actions: ["open", "read"],
						preview: `版${latestVersion(db, row.id)?.version ?? 1}`,
					}
				: null;
		},
		async search(query: ResourceSearch) {
			const words = query.text.split(/\s+/).filter(Boolean);
			const since = query.since ? Date.parse(query.since) : null;
			const until = query.until ? Date.parse(query.until) : null;
			return store
				.read((db) => listProjects(db, scope, SEARCH_WINDOW))
				.filter((row) => {
					if (since !== null && row.created_at < since) return false;
					if (until !== null && row.created_at > until) return false;
					return words.every((word) => titleOf(row).includes(word));
				})
				.slice(0, query.limit)
				.map(refOf);
		},
		async read(id: string) {
			const row = store.read((db) => saved(db, id));
			if (!row) throw new Error("item_not_found");
			const inspect = row.inspect_json
				? (JSON.parse(row.inspect_json) as {
						parts?: Array<{
							name: string;
							size: number[];
							volume: number;
							watertight: boolean;
						}>;
					})
				: null;
			const lines = [
				`3Dモデル「${titleOf(row)}」（版${store.read((db) => latestVersion(db, row.id)?.version) ?? 1}）`,
				`作成: ${new Date(row.created_at).toISOString()}`,
				`更新: ${new Date(row.updated_at).toISOString()}`,
			];
			for (const part of inspect?.parts ?? [])
				lines.push(
					`部位 ${part.name}: 大きさ ${part.size.join(" × ")}、体積 ${Math.round(part.volume)}、${part.watertight ? "水密（多様体）" : "非多様体"}`,
				);
			return {
				text: headWithin(lines.join("\n"), READ_BUDGET_TOKENS, MARK).text,
			};
		},
	};
}
