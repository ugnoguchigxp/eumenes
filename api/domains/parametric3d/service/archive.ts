import type { Database } from "bun:sqlite";
import type { FormaInspect } from "../contracts";
import {
	getProject,
	getVersion,
	latestVersion,
	listProjects,
	listVersions,
	work,
} from "../repository";
import { dirtyOf, extentOf, scope, parseJson } from "./shared";

function metrics(json: string | null) {
	const inspect = parseJson<FormaInspect>(json);
	return { size: extentOf(inspect), parts: inspect?.parts.length ?? 0 };
}

// Historical scripts and measurements are immutable. Version numbers are distinct
// from saved_revision, which was advanced on title changes as well.
export function createModelArchive(
	draftOf: (
		db: Database,
		conversationId: string,
	) => { id: string; session: string } | null,
) {
	function draft(db: Database, conversationId: string) {
		const link = draftOf(db, conversationId);
		const row = link && work(db, link.id);
		return row &&
			row.scope === scope &&
			row.session_id === link?.session &&
			row.script.trim() &&
			dirtyOf(db, row)
			? row
			: null;
	}
	return {
		list(db: Database, conversationId: string) {
			const items = listProjects(db, scope, -1).map((row) => ({
				id: row.id,
				title: row.title,
				updatedAt: row.updated_at,
				revision: row.saved_revision,
				version: latestVersion(db, row.id)?.version ?? 0,
				draft: false,
				parentId: null as string | null,
				...metrics(row.inspect_json),
			}));
			const d = draft(db, conversationId);
			if (d)
				items.unshift({
					id: d.id,
					title: d.title || "未保存の下書き",
					updatedAt: d.updated_at,
					revision: d.draft_revision,
					version: d.draft_revision,
					draft: true,
					parentId: d.project_id,
					...metrics(d.inspect_json),
				});
			return items;
		},
		versions(db: Database, id: string) {
			if (getProject(db, id)?.scope !== scope) return [];
			return listVersions(db, id, -1).map((row) => ({
				version: row.version,
				title: row.title,
				createdAt: row.created_at,
				...metrics(row.inspect_json),
			}));
		},
		read(
			db: Database,
			conversationId: string,
			id: string,
			version: number,
			isDraft: boolean,
		) {
			if (isDraft) {
				const row = draft(db, conversationId);
				if (!row || row.id !== id || row.draft_revision !== version)
					return null;
				return {
					title: row.title,
					source: row.script,
					inspect: parseJson<FormaInspect>(row.inspect_json),
					projectId: row.project_id,
				};
			}
			if (getProject(db, id)?.scope !== scope) return null;
			const row = getVersion(db, id, version);
			return row
				? {
						title: row.title,
						source: row.script,
						inspect: parseJson<FormaInspect>(row.inspect_json),
						projectId: id,
					}
				: null;
		},
	};
}
