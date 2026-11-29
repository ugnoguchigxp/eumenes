import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type SqliteStore } from "./index";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const stop of cleanup.splice(0)) await stop();
});

function setup(): SqliteStore {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-sqlite-tx-hooks-"));
	const store = openStore(join(dir, "db.sqlite3"), [
		"CREATE TABLE items (id TEXT PRIMARY KEY)",
	]);
	cleanup.push(async () => {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	});
	return store;
}

test("onTransaction observes begin, commit, rollback, SAVEPOINT, RELEASE, ROLLBACK TO, and isWriter isolation", async () => {
	const store = setup();
	const events: string[] = [];
	const unsubscribe = store.onTransaction!({
		begin: () => events.push("begin"),
		savepoint: (name) => events.push(`sp:${name}`),
		release: (name) => events.push(`rel:${name}`),
		rollbackTo: (name) => events.push(`rbto:${name}`),
		commit: () => events.push("commit"),
		rollback: () => events.push("rollback"),
	});

	let readerIsWriter = true;
	store.read((db) => {
		readerIsWriter = store.isWriter!(db);
	});
	expect(readerIsWriter).toBe(false);

	let writerIsWriter = false;
	let commitSeenInOrder = false;
	const stopCommit = store.onCommit(() => {
		commitSeenInOrder = events[events.length - 1] === "commit";
	});
	await store.write((db) => {
		writerIsWriter = store.isWriter!(db);
		db.query("INSERT INTO items VALUES ('a')").run();
		db.exec("SAVEPOINT Outer_SP");
		db.run("SAVEPOINT inner_sp");
		db.run("ROLLBACK TO inner_sp");
		db.run("RELEASE inner_sp");
		db.exec("RELEASE SAVEPOINT Outer_SP");
	});
	stopCommit();
	expect(writerIsWriter).toBe(true);
	expect(commitSeenInOrder).toBe(true);
	expect(events).toEqual([
		"begin",
		"sp:outer_sp",
		"sp:inner_sp",
		"rbto:inner_sp",
		"rel:inner_sp",
		"rel:outer_sp",
		"commit",
	]);

	events.length = 0;
	await expect(
		store.write((db) => {
			db.exec("SAVEPOINT s1");
			throw new Error("boom");
		}),
	).rejects.toThrow("boom");
	expect(events).toEqual(["begin", "sp:s1", "rollback"]);

	// After rollback, reader still sees only committed rows and isWriter is false.
	expect(
		store.read((db) => ({
			isWriter: store.isWriter!(db),
			count: (
				db.query("SELECT COUNT(*) AS n FROM items").get() as { n: number }
			).n,
		})),
	).toEqual({ isWriter: false, count: 1 });
	unsubscribe();
});
