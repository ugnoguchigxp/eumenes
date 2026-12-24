import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./index";
import { configureLogging } from "../logger";

test("a blocked writer distinguishes queue time from its own work and identifies the caller without data", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-wait-"));
	const store = openStore(join(dir, "db.sqlite3"), [
		"CREATE TABLE items(s TEXT)",
	]);
	const lines: string[] = [];
	configureLogging({
		level: "warn",
		destination: { write: (line) => void lines.push(line) },
	});
	try {
		const first = store.write(() => Bun.sleepSync(215));
		const second = store.write((db) =>
			db.query("INSERT INTO items VALUES (?)").run("非公開資料"),
		);
		await Promise.all([first, second]);
		const events = lines
			.map((l) => JSON.parse(l))
			.filter((r) => r.event === "sqlite.slow_operation");
		expect(
			events.some(
				(r) =>
					r.phase === "write" &&
					r.durationMs >= 200 &&
					r.errorFrames.some((s: string) => s.includes("commit.test.ts")),
			),
		).toBeTrue();
		expect(
			events.some(
				(r) =>
					r.phase === "writer_wait" &&
					r.durationMs >= 200 &&
					r.errorFrames.some((s: string) => s.includes("commit.test.ts")),
			),
		).toBeTrue();
		expect(lines.join("")).not.toMatch(/INSERT INTO items|非公開資料/);
	} finally {
		configureLogging({ level: "silent" });
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("queued writes yield to I/O without changing FIFO or commit visibility", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-writer-fairness-"));
	const store = openStore(join(dir, "db.sqlite3"), [
		"CREATE TABLE items(n INTEGER)",
	]);
	const observed: number[] = [];
	store.onCommit(() => {
		observed.push(
			store.read(
				(db) =>
					(db.query("SELECT count(*) AS n FROM items").get() as { n: number })
						.n,
			),
		);
	});
	let countAtTick = -1;
	const tick = new Promise<void>((resolve) =>
		setTimeout(() => {
			countAtTick = observed.length;
			resolve();
		}, 0),
	);
	try {
		await Promise.all(
			Array.from({ length: 24 }, (_, i) =>
				store.write((db) => {
					const until = performance.now() + 2;
					while (performance.now() < until) {
						/* Representative synchronous work. */
					}
					db.query("INSERT INTO items VALUES(?)").run(i);
				}),
			),
		);
		await tick;
		expect(countAtTick).toBeLessThan(24);
		expect(observed).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
		expect(
			store.read((db) => db.query("SELECT n FROM items ORDER BY rowid").all()),
		).toEqual(Array.from({ length: 24 }, (_, n) => ({ n })));
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("commit notifications see persisted state, exclude idle scans/rollback, and cannot fail writes", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-commit-"));
	const store = openStore(join(dir, "db.sqlite3"), [
		"CREATE TABLE items(value TEXT)",
	]);
	const observed: unknown[] = [];
	const stop = store.onCommit(() =>
		observed.push(
			store.read((db) => db.query("SELECT value FROM items").all()),
		),
	);
	store.onCommit(() => {
		throw new Error("listener_failed");
	});
	try {
		await store.write((db) => db.query("SELECT value FROM items").all());
		await expect(
			store.write((db) => {
				db.query("INSERT INTO items VALUES('rolled back')").run();
				throw new Error("rollback");
			}),
		).rejects.toThrow("rollback");
		await store.write((db) =>
			db.query("UPDATE items SET value='none' WHERE value='missing'").run(),
		);
		expect(observed).toHaveLength(0);
		await store.write((db) =>
			db.query("INSERT INTO items VALUES('saved')").run(),
		);
		expect(observed).toEqual([[{ value: "saved" }]]);
		stop();
		await store.write((db) =>
			db.query("INSERT INTO items VALUES('later')").run(),
		);
		expect(observed).toHaveLength(1);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("cache maintenance runs in writer order outside a transaction and does not notify commits", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-maintenance-"));
	const store = openStore(
		join(dir, "db.sqlite3"),
		["CREATE TABLE items(value TEXT)"],
		{ incrementalVacuum: true },
	);
	let notifications = 0;
	store.onCommit(() => notifications++);
	try {
		const write = store.write((db) =>
			db.query("INSERT INTO items VALUES('saved')").run(),
		);
		const maintain = store.maintenance!((db) => {
			expect(db.inTransaction).toBe(false);
			expect(db.query("SELECT value FROM items").all()).toEqual([
				{ value: "saved" },
			]);
			expect(
				db.query<{ auto_vacuum: number }, []>("PRAGMA auto_vacuum").get()!
					.auto_vacuum,
			).toBe(2);
			db.exec(
				"PRAGMA wal_checkpoint(TRUNCATE); PRAGMA incremental_vacuum(256)",
			);
		});
		await write;
		await maintain;
		expect(notifications).toBe(1);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
