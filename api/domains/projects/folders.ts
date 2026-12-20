import { ensureChanges } from "./repository/control";
import type { Database } from "bun:sqlite";
import { isAbsolute, relative, sep } from "node:path";
import type { ExecutionPort, ProjectStore } from "./ports";
import { readProject } from "./repository";
import type { DirectoryBaseline } from "./contracts";

type Folder = { id: string; name: string; root: string; identity: string };
type Link = { projectId: string; folderId: string; isDefault: number };
export type ProjectFolderHost = {
	choose?(signal: AbortSignal): Promise<string | null>;
	inspect(root: string): Omit<Folder, "id">;
	current(folder: Folder): boolean;
	snapshotDirectory?(root: string, signal: AbortSignal): DirectoryBaseline;
};

const missing = () => new Error("project_not_found");
const unavailable = () => new Error("project_folder_unavailable");
function contains(parent: string, child: string) {
	const path = relative(parent, child);
	return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
}

function registered(db: Database, owner: string, id: string) {
	return db
		.query<Folder, [string, string]>(
			"SELECT id,name,root,identity FROM project_folders WHERE owner=? AND id=? AND retired_at IS NULL",
		)
		.get(owner, id);
}

function folders(db: Database, owner: string) {
	return db
		.query<Folder, [string]>(
			"SELECT id,name,root,identity FROM project_folders WHERE owner=? AND retired_at IS NULL ORDER BY name,id",
		)
		.all(owner);
}

function links(db: Database, owner: string) {
	return db
		.query<Link, [string]>(
			`SELECT l.project_id AS projectId,l.folder_id AS folderId,l.is_default AS isDefault
			FROM project_folder_links l JOIN projects p ON p.id=l.project_id WHERE p.owner=?`,
		)
		.all(owner);
}

function linked(db: Database, projectId: string, folderId: string) {
	return db
		.query(
			"SELECT 1 FROM project_folder_links WHERE project_id=? AND folder_id=?",
		)
		.get(projectId, folderId);
}

function setLink(
	db: Database,
	projectId: string,
	folderId: string,
	makeDefault: boolean,
) {
	const count = db
		.query("SELECT 1 FROM project_folder_links WHERE project_id=? LIMIT 1")
		.get(projectId);
	const isDefault = makeDefault || !count;
	if (isDefault)
		db.run("UPDATE project_folder_links SET is_default=0 WHERE project_id=?", [
			projectId,
		]);
	db.run(
		`INSERT INTO project_folder_links VALUES(?,?,?)
		ON CONFLICT(project_id,folder_id) DO UPDATE SET is_default=max(is_default,excluded.is_default)`,
		[projectId, folderId, Number(isDefault)],
	);
}

export function createProjectFolders(
	store: ProjectStore,
	host?: ProjectFolderHost,
	execution?: ExecutionPort,
) {
	const checkIdle = (db: Database, projectId: string) => {
		if (execution?.activeInTransaction(db, projectId).length)
			throw new Error("project_folder_busy");
	};
	const publicFolder = ({ id, name, root, identity }: Folder) => ({
		id,
		name,
		root,
		available: host?.current({ id, name, root, identity }) ?? false,
	});
	let browsing = false;
	return {
		async browse(signal: AbortSignal) {
			if (!host?.choose) throw new Error("project_folder_browse_unsupported");
			if (browsing) throw new Error("project_folder_browse_busy");
			if (signal.aborted) return { path: null };
			browsing = true;
			try {
				const chosen = await host.choose(signal).catch(() => {
					throw new Error("project_folder_browse_failed");
				});
				return {
					path:
						signal.aborted || chosen === null
							? null
							: host.inspect(chosen).root,
				};
			} finally {
				browsing = false;
			}
		},
		view(db: Database, owner: string) {
			return {
				canBrowseFolders: Boolean(host?.choose),
				folders: folders(db, owner).map(publicFolder),
				folderLinks: links(db, owner).map((link) => ({
					...link,
					isDefault: !!link.isDefault,
				})),
			};
		},
		candidates(owner: string) {
			return store.read((db) =>
				folders(db, owner).map(({ id, name }) => ({ id, name })),
			);
		},
		register(owner: string, input: { root: string; name?: string }) {
			if (!host) throw unavailable();
			const entry = host.inspect(input.root);
			return store.write((db) => {
				ensureChanges(db);
				if (!host.current({ ...entry, id: "" })) throw unavailable();
				const prior = db
					.query<Folder, [string, string]>(
						"SELECT id,name,root,identity FROM project_folders WHERE owner=? AND root=? AND retired_at IS NULL",
					)
					.get(owner, entry.root);
				if (prior) {
					if (prior.identity !== entry.identity) throw unavailable();
					return publicFolder(prior);
				}
				if (
					folders(db, owner).some(
						({ root }) =>
							contains(root, entry.root) || contains(entry.root, root),
					)
				)
					throw new Error("project_folder_invalid");
				const row = {
					...entry,
					id: crypto.randomUUID(),
					name: input.name ?? entry.name,
				};
				db.run(
					"INSERT INTO project_folders(id,owner,name,root,identity) VALUES(?,?,?,?,?)",
					[row.id, owner, row.name, row.root, row.identity],
				);
				return publicFolder(row);
			});
		},
		set(
			owner: string,
			projectId: string,
			folderId: string,
			makeDefault: boolean,
		) {
			return store.write((db) => {
				ensureChanges(db);
				const folder = registered(db, owner, folderId);
				if (!readProject(db, owner, projectId) || !folder) throw missing();
				if (!host?.current(folder)) throw unavailable();
				setLink(db, projectId, folderId, makeDefault);
			});
		},
		unlink(owner: string, projectId: string, folderId: string) {
			return store.write((db) => {
				ensureChanges(db);
				if (!readProject(db, owner, projectId)) throw missing();
				if (!linked(db, projectId, folderId)) return;
				checkIdle(db, projectId);
				db.run(
					"DELETE FROM project_folder_links WHERE project_id=? AND folder_id=?",
					[projectId, folderId],
				);
			});
		},
		retire(owner: string, folderId: string, at: string) {
			return store.write((db) => {
				ensureChanges(db);
				if (!registered(db, owner, folderId)) throw missing();
				if (execution?.workspaceBusyInTransaction?.(db, `folder:${folderId}`))
					throw new Error("project_folder_busy");
				for (const link of links(db, owner))
					if (link.folderId === folderId) checkIdle(db, link.projectId);
				db.run("DELETE FROM project_folder_links WHERE folder_id=?", [
					folderId,
				]);
				db.run(
					"UPDATE project_folders SET retired_at=? WHERE id=? AND owner=?",
					[at, folderId, owner],
				);
			});
		},
		bind(
			db: Database,
			owner: string,
			projectId: string,
			requestId: string,
			folderId: string,
		) {
			ensureChanges(db);
			checkIdle(db, projectId);
			const folder = registered(db, owner, folderId);
			if (!folder || !host?.current(folder)) throw unavailable();
			if (!linked(db, projectId, folderId))
				setLink(db, projectId, folderId, false);
			db.run(
				"DELETE FROM project_request_folders WHERE project_id=? AND request_id=?",
				[projectId, requestId],
			);
			this.use(db, owner, projectId, requestId, folderId, false);
		},
		use(
			db: Database,
			owner: string,
			projectId: string,
			requestId: string,
			folderId: string,
			creating: boolean,
		) {
			const folder = registered(db, owner, folderId);
			if (!folder || !host?.current(folder)) throw unavailable();
			if (creating) setLink(db, projectId, folderId, true);
			else if (!linked(db, projectId, folderId)) throw unavailable();
			db.run("INSERT INTO project_request_folders VALUES(?,?,?)", [
				projectId,
				requestId,
				folderId,
			]);
		},
		selected(
			db: Database,
			owner: string,
			projectId: string,
			requestId: string,
		) {
			const bound = db
				.query<{ id: string | null }, [string, string]>(
					"SELECT folder_id AS id FROM project_request_folders WHERE project_id=? AND request_id=?",
				)
				.get(projectId, requestId)?.id;
			const choices = links(db, owner).filter(
				(link) => link.projectId === projectId,
			);
			const id =
				bound ??
				choices.find((link) => link.isDefault)?.folderId ??
				(choices.length === 1 ? choices[0]?.folderId : undefined);
			if (!id || !linked(db, projectId, id)) return undefined;
			const folder = registered(db, owner, id);
			return folder && host?.current(folder)
				? {
						workspaceRef: `folder:${folder.id}`,
						root: folder.root,
						name: folder.name,
						...(folder.identity.startsWith("directory:")
							? { directory: true as const }
							: {}),
					}
				: undefined;
		},
		inherit(
			db: Database,
			projectId: string,
			sourceId: string,
			requestId: string,
		) {
			db.run(
				`INSERT INTO project_request_folders
				SELECT project_id,?,folder_id FROM project_request_folders WHERE project_id=? AND request_id=?`,
				[requestId, projectId, sourceId],
			);
		},
		resolve(owner: string, workspaceRef: string, projectId?: string) {
			if (!workspaceRef.startsWith("folder:")) return undefined;
			return store.read((db) => {
				const id = workspaceRef.slice("folder:".length);
				const folder = registered(db, owner, id);
				return folder &&
					(!projectId || linked(db, projectId, id)) &&
					host?.current(folder)
					? folder.root
					: undefined;
			});
		},
	};
}
