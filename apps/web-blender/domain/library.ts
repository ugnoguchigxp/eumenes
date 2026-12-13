import type { Database } from "bun:sqlite";
import type { z } from "zod";
import {
	blenderProject,
	type Live,
	type Job,
	type Outcome,
	type Snapshot,
} from "./contracts";
export type LegacyItem = {
	id: string;
	title: string;
	revision: number;
	version: number;
	draft: boolean;
	parentId?: string | null;
};
type Legacy = { title: string | null; deleted: number; revision: number };
export function linked(db: Database, scene: string, id: string) {
	return db
		.query<{ project: number }, [string, string]>(
			"SELECT project FROM blender_links WHERE scene=? AND legacy=?",
		)
		.get(scene, id)?.project;
}
export function legacyList<T extends LegacyItem>(
	db: Database,
	scene: string,
	items: T[],
) {
	const record = db.query<Legacy, [string]>(
		"SELECT title,deleted,revision FROM blender_legacy WHERE id=?",
	);
	return items.flatMap((item) => {
		const row = record.get(item.id);
		if (row?.deleted && !item.draft) return [];
		return [
			{
				...item,
				title: row?.title ?? item.title,
				revision: item.revision + (row?.revision ?? 0),
				project:
					linked(db, scene, item.id) ??
					(item.parentId ? linked(db, scene, item.parentId) : undefined),
			},
		];
	});
}
function required<T>(value: T | undefined) {
	if (value === undefined) throw Error("invalid_input");
	return value;
}
type ImportSource = { source: string; projectId: string | null; title: string };
export type LibraryCommand = z.infer<typeof blenderProject>;
export function libraryJob(
	db: Database,
	snapshot: Live,
	input: unknown,
	legacy: () => LegacyItem[],
	read: (id: string, version: number, draft: boolean) => ImportSource | null,
):
	| Pick<Job, "operation" | "selectedId" | "proposal" | "manage" | "legacy">
	| { local: Outcome } {
	const command = blenderProject.parse(input);
	const { id, action, title, version, draft } = command;
	const { scene, projects } = snapshot;
	if (!projects || !scene.projectId) throw Error("studio_unavailable");
	if (action === "create")
		return {
			operation: "manual",
			selectedId: null,
			proposal: {
				change: {
					type: "createProject",
					title: required(title),
					source: 'units("mm")\n',
				},
				expectations: [],
			},
		};
	if (!id || !version) throw Error("invalid_input");
	if (action === "import" || action === "renameOld" || action === "deleteOld") {
		const row = legacyList(db, scene.sceneId, legacy()).find(
			(r) => r.id === id && r.draft === !!draft,
		);
		if (!row) throw Error("item_not_found");
		if (action === "import") {
			const original = read(id, version, !!draft);
			if (!original) throw Error("item_not_found");
			const existing =
				row.project ??
				(original.projectId
					? linked(db, scene.sceneId, original.projectId)
					: undefined);
			if (existing && existing !== scene.projectId)
				throw Error("project_not_current");
			const source = original.source;
			return {
				operation: "propose",
				selectedId: null,
				legacy: { id, version, draft: !!draft, projectId: original.projectId },
				proposal: {
					change: existing
						? { type: "replace", source }
						: {
								type: "createProject",
								title: row.title || "無題の3Dモデル",
								source,
							},
					expectations: [],
				},
			};
		}
		if (row.draft || row.project || row.revision !== version)
			throw Error("revision_conflict");
		const next = action === "renameOld" ? required(title) : row.title;
		db.query(
			`INSERT INTO blender_legacy(id,title,deleted,revision) VALUES(?,?,?,1)
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,deleted=excluded.deleted,revision=revision+1`,
		).run(id, next, Number(action === "deleteOld"));
		return {
			local: {
				status: action === "deleteOld" ? "deleted" : "renamed",
				projectTitle: next,
			},
		};
	}
	const project = projects.find((p) => p.id === Number(id));
	if (!project) throw Error("item_not_found");
	if (action === "rename" || action === "delete") {
		if (version !== project.version) throw Error("revision_conflict");
		if (action === "delete" && project.id === scene.projectId)
			throw Error("project_in_use");
		return {
			operation: "manage",
			selectedId: null,
			manage: {
				projectId: project.id,
				version,
				action:
					action === "rename"
						? { type: action, title: required(title) }
						: { type: action },
			},
		};
	}
	if (action === "open") {
		if (project.latest !== version || project.id === scene.projectId)
			throw Error("revision_conflict");
		return {
			operation: "manual",
			selectedId: null,
			proposal: {
				change: {
					type: "openProject",
					projectId: project.id,
					revision: version,
				},
				expectations: [],
			},
		};
	}
	if (action !== "restore" || project.id !== scene.projectId)
		throw Error("revision_conflict");
	return {
		operation: "manual",
		selectedId: null,
		proposal: {
			change: { type: "restore", revision: version },
			expectations: [],
		},
	};
}
export function extent(report: Snapshot["report"]) {
	const parts = Object.values(report.parts);
	if (!parts.length) return;
	return ([0, 1, 2] as const).map((i) =>
		Number(
			(
				Math.max(...parts.map((p) => p.bbox_max[i])) -
				Math.min(...parts.map((p) => p.bbox_min[i]))
			).toFixed(3),
		),
	);
}
export function modelMemory(id: string, ordinal: number, value: Outcome) {
	const title = (value.projectTitle || "無題の3Dモデル").slice(0, 100);
	const size = value.size ? `・外形 ${value.size.join("×")} mm` : "";
	const text =
		value.status === "deleted"
			? `3Dモデル「${title}」を一覧から削除した`
			: `3Dモデル「${title}」を保存した（r${value.revision}${size}）`;
	return {
		source: "web-blender",
		replacePrevious: true,
		id,
		ordinal,
		text: text.slice(0, 200),
	};
}
