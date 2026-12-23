import { afterEach, expect, test } from "bun:test";
import {
	mkdtempSync,
	readdirSync,
	renameSync,
	rmSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type SqliteStore } from "../../infrastructure/sqlite";
import { unpackBackup } from "../../infrastructure/sqlite/pre-migration-backup";
import { migrations } from "../migrations";
import { createProjects, workspaceLocks } from "../../domains/projects";
import {
	localWorkspaceGuards,
	reserveWorkspaceInTransaction,
} from "../../domains/kanban";
import { openProjectStorage } from "./storage";
import {
	dedicatedMigrations,
	identity,
	legacyTables,
	storeLink,
} from "./storage-schema";
import { projectJournal } from "./storage-journal";
import { projectDatabasePath } from "./storage-migration";
import { backupDatabaseOnRequest } from "../db-backup";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
	for (const close of cleanup.splice(0).reverse()) await close();
});
function own<T extends { close(): Promise<void> }>(v: T) {
	cleanup.push(() => v.close());
	return v;
}
function files() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-project-storage-"));
	cleanup.push(async () => rmSync(dir, { recursive: true, force: true }));
	const path = join(dir, "eumenes.sqlite3");
	return { dir, path, projectFile: projectDatabasePath(path) };
}
async function pair() {
	const fileset = files();
	const main = own(openStore(fileset.path, migrations));
	const pair = own(await openProjectStorage(main, fileset.path));
	return { ...fileset, ...pair };
}
const lock = {
	workspaceRef: "eumenes",
	ownerRef: "project-owner",
	epoch: "run-1",
	state: "held" as const,
};
const terminal = {
	...lock,
	executorId: "terminal",
	ownerRef: "terminal-owner",
};
function tables(store: SqliteStore) {
	return store.read((db) =>
		db
			.query<{ name: string }, []>(
				"SELECT name FROM sqlite_master WHERE type='table'",
			)
			.all()
			.map((r) => r.name),
	);
}
async function add(store: SqliteStore, text: string) {
	const projects = createProjects({ store });
	const requestId = crypto.randomUUID();
	await projects.stage("owner", { requestId, conversationId: "main", text });
	const { projectId } = await projects.settleProject("owner", requestId);
	return projects.detail("owner", projectId);
}

test("one project writer owns multiple projects including work on Eumenes; host never holds a project lease", async () => {
	const { main, store, dir, projectFile, workspaceOccupied } = await pair();
	let hostCommits = 0;
	main.onCommit(() => hostCommits++);
	const first = await add(store, "Eumenes の案件一覧を改善");
	const second = await add(store, "別の作業先にカンバンを作成");
	expect(first.project.id).not.toBe(second.project.id);
	expect(
		readdirSync(dir)
			.filter((n) => n.endsWith(".sqlite3"))
			.sort(),
	).toEqual(["eumenes.sqlite3", "projects.sqlite3"]);
	expect(statSync(projectFile).mode & 0o777).toBe(0o600);
	expect(() => openStore(projectFile, dedicatedMigrations)).toThrow(
		"database_writer_owned",
	);
	const host = tables(main);
	for (const name of [...legacyTables, "project_workspace_guards"])
		expect(host).not.toContain(name);
	expect(tables(store)).not.toContain("kanban_workspace_guards");
	expect(tables(store)).not.toContain("eumenes_store_links");
	expect(await store.write((db) => workspaceLocks.reserve(db, lock))).toBe(
		true,
	);
	expect(hostCommits).toBe(0);
	expect(main.read((db) => localWorkspaceGuards(db, "eumenes"))).toEqual([]);
	expect(
		await main.write((db) => reserveWorkspaceInTransaction(db, terminal)),
	).toBe(false);
	await store.write((db) =>
		workspaceLocks.release(db, { ...lock, epoch: "old" }),
	);
	expect(store.read((db) => workspaceLocks.read(db, "eumenes"))).toEqual(lock);
	await store.write((db) => workspaceLocks.release(db, lock));
	expect(
		await main.write((db) => reserveWorkspaceInTransaction(db, terminal)),
	).toBe(true);
	expect(workspaceOccupied("eumenes")).toBe(true);
});

test("upgrade backs up the source; interrupted cutover resumes with identical rows and only project locks move", async () => {
	const { dir, path } = files();
	const old = own(
		openStore(
			path,
			migrations.filter((m) => m.id !== "application/0001-project-storage"),
		),
	);
	const before = await add(old, "以前に受け付けた依頼");
	await old.write((db) => {
		expect(
			reserveWorkspaceInTransaction(db, {
				...lock,
				executorId: "project-supervision",
				state: "unknown",
			}),
		).toBe(true);
		expect(
			reserveWorkspaceInTransaction(db, { ...terminal, workspaceRef: "other" }),
		).toBe(true);
	});
	await old.close();
	const main = own(openStore(path, migrations));
	expect(
		readdirSync(dir).some((n) =>
			n.startsWith("eumenes.sqlite3.pre-migration-"),
		),
	).toBe(true);
	await main.write((db) =>
		db.exec(
			"CREATE TRIGGER stop_cutover BEFORE UPDATE OF migrated ON eumenes_store_links BEGIN SELECT RAISE(ABORT, 'fixture_stop'); END",
		),
	);
	await expect(openProjectStorage(main, path)).rejects.toThrow("fixture_stop");
	expect(main.read(storeLink)?.migrated).toBe(0);
	expect(
		createProjects({ store: main }).detail("owner", before.project.id),
	).toEqual(before);
	expect(main.read((db) => localWorkspaceGuards(db, "eumenes"))).toHaveLength(
		1,
	);
	await main.write((db) => db.exec("DROP TRIGGER stop_cutover"));
	const pair = own(await openProjectStorage(main, path));
	expect(main.read(storeLink)?.migrated).toBe(1);
	expect(createProjects(pair).detail("owner", before.project.id)).toEqual(
		before,
	);
	expect(main.read((db) => localWorkspaceGuards(db, "other"))).toHaveLength(1);
	expect(main.read((db) => localWorkspaceGuards(db, "eumenes"))).toEqual([]);
	expect(pair.store.read((db) => workspaceLocks.read(db, "eumenes"))).toEqual({
		...lock,
		state: "unknown",
	});
	await pair.close();
	await main.close();
	const { projectBackupPath } = await backupDatabaseOnRequest(path);
	const unpacked = `${path}.unpacked`;
	await unpackBackup(projectBackupPath!, unpacked);
	const restored = own(openStore(unpacked, dedicatedMigrations));
	expect(
		createProjects({ store: restored }).detail("owner", before.project.id),
	).toEqual(before);
});

test("a missing or mismatched project file cannot silently create an empty installation", async () => {
	const a = await pair(),
		b = await pair();
	await a.close();
	await b.close();
	renameSync(a.projectFile, a.projectFile + ".saved");
	await expect(openProjectStorage(a.main, a.path)).rejects.toThrow(
		"project_database_missing",
	);
	renameSync(b.projectFile, a.projectFile);
	await expect(openProjectStorage(a.main, a.path)).rejects.toThrow(
		"project_database_mismatch",
	);
	renameSync(a.projectFile, b.projectFile);
	renameSync(a.projectFile + ".saved", a.projectFile);
	own(await openProjectStorage(a.main, a.path));
});

test("savepoints, failed host commit and notifications cover both stores", async () => {
	const { main, store, transactions } = await pair();
	const read = () => store.read((db) => workspaceLocks.read(db, "eumenes"));
	const published: unknown[] = [];
	store.onCommit(() => published.push(read()));
	await main.write((db) => {
		db.exec("SAVEPOINT outer");
		workspaceLocks.reserve(transactions.writer(db), lock);
		db.exec("ROLLBACK TO outer; RELEASE outer");
	});
	expect(read()).toBeNull();
	expect(published).toHaveLength(0);
	await main.write((db) => {
		const child = transactions.writer(db);
		workspaceLocks.reserve(child, lock);
		expect(() =>
			db.transaction(() => {
				workspaceLocks.release(child, lock);
				throw Error("nested");
			})(),
		).toThrow("nested");
		expect(
			transactions.read(db, (tx) => workspaceLocks.read(tx, "eumenes")),
		).toEqual(lock);
		expect(read()).toBeNull();
		expect(published).toHaveLength(0);
	});
	expect(published).toEqual([lock]);
	const stop = main.onTransaction!({
		begin() {},
		savepoint() {},
		release() {},
		rollbackTo() {},
		commit() {},
		rollback() {},
		beforeCommit() {
			throw Error("failed_commit");
		},
	});
	await expect(
		main.write((db) => {
			const child = transactions.writer(db);
			workspaceLocks.unknown(child, lock);
			workspaceLocks.release(child, lock);
			workspaceLocks.reserve(child, { ...lock, epoch: "new" });
		}),
	).rejects.toThrow("failed_commit");
	stop();
	expect(read()).toEqual(lock);
	expect(store.read(identity)?.pending).toBeNull();
	expect(published).toEqual([lock]);
});

test.each([false, true])(
	"interruption after project commit respects the host decision (committed=%s)",
	async (committed) => {
		const { main, path, store, close } = await pair();
		await store.maintenance!((db) =>
			db.transaction(() => {
				projectJournal.start(db);
				workspaceLocks.reserve(db, lock);
			})(),
		);
		if (committed)
			await main.write((db) =>
				store.read((target) => projectJournal.prepare(db, target)),
			);
		await close();
		const reopened = own(await openProjectStorage(main, path));
		expect(
			reopened.store.read((db) => workspaceLocks.read(db, "eumenes")),
		).toEqual(committed ? lock : null);
		expect(reopened.store.read(identity)?.pending).toBeNull();
		expect(
			reopened.store.read((db) => db.query("SELECT * FROM store_undo").all()),
		).toEqual([]);
	},
);
