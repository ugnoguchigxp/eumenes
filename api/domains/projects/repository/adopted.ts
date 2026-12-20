import type { Database } from "bun:sqlite";
import type { ProjectRequest, ProjectMessage } from "../contracts";
import { digestOf } from "../plan";
import * as rows from "./index";

export type Item = {
	id: string;
	messageId: string;
	sourceId: string | null;
	body: string;
};
export function items(db: Database, request: ProjectRequest) {
	return db
		.query<Item, [string, string]>(
			"SELECT id,message_id AS messageId,source_id AS sourceId,body FROM project_requirement_items WHERE project_id=? AND request_id=? AND valid=1 ORDER BY rowid",
		)
		.all(request.projectId, request.id);
}
export function legacy(db: Database, request: ProjectRequest) {
	return rows
		.projectMessages(db, request.projectId)
		.filter(
			(m) =>
				m.requestId === request.id &&
				m.role === "user" &&
				!db
					.query(
						"SELECT 1 FROM project_run_states s JOIN project_intake i ON i.owner=s.owner AND i.id=s.intake_id WHERE i.message_id=?",
					)
					.get(m.id),
		);
}
export function effective(db: Database, request: ProjectRequest) {
	const adopted = items(db, request);
	return adopted.length
		? adopted
		: legacy(db, request).map((m) => ({
				id: m.id,
				messageId: m.id,
				body: m.text,
				sourceId: null,
			}));
}
export function adopt(
	db: Database,
	request: ProjectRequest,
	prior: Item[],
	replace: string[],
	additions: Pick<Item, "body" | "sourceId" | "messageId">[],
) {
	if (
		!additions.length ||
		replace.some((id) => !prior.some((i) => i.id === id))
	)
		throw new Error("project_revision_changed");
	const saved = items(db, request);
	for (const item of saved)
		if (replace.includes(item.id))
			db.run("UPDATE project_requirement_items SET valid=0 WHERE id=?", [
				item.id,
			]);
	for (const item of [
		...prior.filter(
			(i) => !replace.includes(i.id) && !saved.some((s) => s.id === i.id),
		),
		...additions,
	]) {
		db.run("INSERT INTO project_requirement_items VALUES(?,?,?,?,?,?,1)", [
			crypto.randomUUID(),
			request.projectId,
			request.id,
			item.messageId,
			item.sourceId,
			item.body,
		]);
	}
}
export function material(db: Database, request: ProjectRequest) {
	const selected = items(db, request);
	const history = rows
		.projectMessages(db, request.projectId)
		.filter((m) => m.requestId === request.id);
	const messages: ProjectMessage[] = selected.length
		? selected.map((item) => {
				const source = rows
					.projectMessages(db, request.projectId)
					.find((m) => m.id === item.messageId);
				if (!source) throw new Error("project_revision_changed");
				return { ...source, requestId: request.id, text: item.body };
			})
		: history;
	return {
		messages,
		digest: digestOf(selected.length ? selected : messages),
		selected,
	};
}
export function frozen(db: Database, projectId: string, versionId: string) {
	const row = db
		.query<{ adopted: string | null }, [string, string]>(
			"SELECT adopted FROM project_document_versions WHERE project_id=? AND id=?",
		)
		.get(projectId, versionId);
	return row?.adopted
		? (JSON.parse(row.adopted) as { items: Item[]; workspace?: string })
		: null;
}
export function current(
	db: Database,
	request: ProjectRequest,
	workspace?: string,
) {
	if (!request.versionId) return false;
	const saved = frozen(db, request.projectId, request.versionId);
	return (
		(!saved || saved.workspace === workspace) &&
		digestOf(saved?.items ?? []) === digestOf(items(db, request))
	);
}
