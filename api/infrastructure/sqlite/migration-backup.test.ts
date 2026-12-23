import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, orderMigrations } from "./index";
import {
	backupOnRequest,
	BACKUPS_KEPT,
	compressBackup,
	DatabaseIntegrityError,
	unpackBackup,
} from "./pre-migration-backup";

const first = "CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)";
const second = "ALTER TABLE t ADD COLUMN extra TEXT";
const temp = () => mkdtempSync(join(tmpdir(), "eumenes-backup-"));
const backups = (dir: string) =>
	readdirSync(dir).filter((name) => name.includes(".pre-migration-"));

const renamed = {
	id: "sample/0001-init",
	previousId: "sample/init",
	sql: first,
};
const following = { id: "sample/0002-extra", after: [renamed.id], sql: second };

test("previous names cannot shadow ids, collide or act as dependencies", () => {
	for (const conflict of [
		{ ...following, id: renamed.previousId },
		{ ...following, previousId: renamed.id },
		{ ...following, previousId: renamed.previousId },
	]) {
		expect(() => orderMigrations([renamed, conflict])).toThrow(
			"migration_duplicate_id:",
		);
	}
	expect(() =>
		orderMigrations([renamed, { ...following, after: [renamed.previousId] }]),
	).toThrow("migration_after_unknown:sample/0002-extra");
});

test("the previous name satisfies a dependency without a second execution or a spurious backup", async () => {
	const dir = temp();
	const file = join(dir, "db.sqlite3");
	try {
		const old = openStore(file, [{ id: renamed.previousId, sql: first }]);
		await old.write((db) => db.exec("INSERT INTO t (v) VALUES ('kept')"));
		await old.close();
		await openStore(file, [renamed]).close();
		expect(backups(dir)).toEqual([]);
		for (let i = 0; i < 2; i++) {
			const store = openStore(file, [renamed, following]);
			try {
				expect(
					store.read((db) => db.query("SELECT v, extra FROM t").all()),
				).toEqual([{ v: "kept", extra: null }]);
				expect(
					store.read((db) =>
						db
							.query("SELECT id FROM schema_migrations_v2 ORDER BY rowid")
							.all(),
					),
				).toEqual([{ id: renamed.previousId }, { id: following.id }]);
			} finally {
				await store.close();
			}
		}
		expect(backups(dir)).toHaveLength(1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("reject changed SQL and duplicate history before backing up or applying pending SQL", async () => {
	const dir = temp();
	const file = join(dir, "db.sqlite3");
	try {
		await openStore(file, [{ id: renamed.previousId, sql: first }]).close();
		expect(() =>
			openStore(file, [{ ...renamed, sql: "SELECT 1" }, following]),
		).toThrow("migration_checksum_mismatch:sample/init");
		const db = new Database(file);
		try {
			db.query(
				"INSERT INTO schema_migrations_v2 SELECT ?, checksum, applied_at FROM schema_migrations_v2",
			).run(renamed.id);
		} finally {
			db.close();
		}
		expect(() => openStore(file, [renamed, following])).toThrow(
			"migration_duplicate_applied:sample/0001-init",
		);
		expect(backups(dir)).toEqual([]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a fresh database is migrated without a snapshot", async () => {
	const dir = temp();
	try {
		const store = openStore(join(dir, "db.sqlite3"), [first, second]);
		await store.close();
		expect(backups(dir)).toEqual([]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("pending migrations on an existing database take a private consistent snapshot first", async () => {
	const dir = temp();
	const file = join(dir, "db.sqlite3");
	try {
		const old = openStore(file, [first]);
		await old.write((db) => db.exec("INSERT INTO t (v) VALUES ('kept')"));
		await old.close();
		// Reopening with the same migrations has nothing pending: no snapshot.
		await openStore(file, [first]).close();
		expect(backups(dir)).toEqual([]);

		const store = openStore(file, [first, second]);
		await store.close();
		const [name, ...others] = backups(dir);
		expect(others).toEqual([]);
		const snapshot = join(dir, name!);
		expect(statSync(snapshot).mode & 0o777).toBe(0o600);
		expect(snapshot).toEndWith(".bak.zst");
		await unpackBackup(snapshot, join(dir, "unpacked"));
		const copy = new Database(join(dir, "unpacked"), { readonly: true });
		try {
			// The snapshot predates the pending migration.
			expect(copy.query("SELECT v FROM t").all()).toEqual([{ v: "kept" }]);
			expect(
				(copy.query("PRAGMA table_info(t)").all() as { name: string }[]).map(
					(c) => c.name,
				),
			).toEqual(["id", "v"]);
		} finally {
			copy.close();
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("only a bounded number of snapshots is kept", async () => {
	const dir = temp();
	const file = join(dir, "db.sqlite3");
	try {
		const list = [first];
		await openStore(file, list).close();
		for (let n = 0; n < BACKUPS_KEPT + 2; n++) {
			list.push(`CREATE TABLE extra_${n} (id INTEGER PRIMARY KEY)`);
			await Bun.sleep(2);
			await openStore(file, list).close();
		}
		expect(backups(dir)).toHaveLength(BACKUPS_KEPT);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a database that fails the integrity check is not migrated", async () => {
	const dir = temp();
	const file = join(dir, "db.sqlite3");
	try {
		const old = openStore(file, [first]);
		await old.write((db) => {
			db.exec("CREATE INDEX t_v ON t (v)");
			for (let n = 0; n < 300; n++)
				db.query("INSERT INTO t (v) VALUES (?)").run(`value-${n}`);
		});
		await old.close();
		// Damage an index page in the main file (WAL is checkpointed on close).
		const bytes = readFileSync(file);
		const pageSize = 4096;
		for (let page = 2; page * pageSize < bytes.length; page++)
			bytes.fill(0xff, page * pageSize + 100, page * pageSize + 200);
		writeFileSync(file, bytes);
		expect(() => openStore(file, [first, second])).toThrow(
			DatabaseIntegrityError,
		);
		expect(backups(dir)).toEqual([]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("requested backups are private, separately named, and the newest few are kept", async () => {
	const dir = temp();
	const file = join(dir, "db.sqlite3");
	try {
		const store = openStore(file, [first]);
		await store.write((db) => db.exec("INSERT INTO t (v) VALUES ('kept')"));
		const paths: string[] = [];
		for (let n = 0; n < BACKUPS_KEPT + 2; n++)
			paths.push(
				await store.maintenance!((db) =>
					backupOnRequest(db, file, { now: () => new Date(n * 1000) }),
				),
			);
		await store.close();
		expect(backups(dir)).toEqual([]);
		expect(
			readdirSync(dir)
				.filter((name) => name.includes(".manual-"))
				.map((name) => join(dir, name))
				.sort(),
		).toEqual(paths.slice(-BACKUPS_KEPT).sort());
		const newest = paths.at(-1)!;
		expect(statSync(newest).mode & 0o777).toBe(0o600);
		const restored = join(dir, "restored");
		await unpackBackup(newest, restored);
		expect(statSync(restored).mode & 0o777).toBe(0o600);
		const copy = new Database(restored, { readonly: true });
		try {
			expect(copy.query("SELECT v FROM t").all()).toEqual([{ v: "kept" }]);
		} finally {
			copy.close();
		}
		// A file already there is never replaced, and a backup cut short leaves none.
		await expect(unpackBackup(newest, restored)).rejects.toThrow("EEXIST");
		const cut = join(dir, "cut.bak.zst");
		writeFileSync(cut, readFileSync(newest).subarray(0, -40));
		await expect(unpackBackup(cut, join(dir, "half"))).rejects.toThrow();
		expect(readdirSync(dir).filter((name) => /half|part/.test(name))).toEqual(
			[],
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a backup of several pieces comes back byte for byte, and one that cannot be compressed stays", async () => {
	const dir = temp();
	try {
		const bytes = Buffer.alloc(16 * 1024 * 1024 * 2 + 12345, "eumenes");
		crypto.getRandomValues(bytes.subarray(0, 60_000));
		const file = join(dir, "a.bak");
		writeFileSync(file, bytes);
		const packed = compressBackup(file);
		expect(readdirSync(dir)).toEqual(["a.bak.zst"]);
		await unpackBackup(packed, join(dir, "back"));
		expect(readFileSync(join(dir, "back")).equals(bytes)).toBe(true);

		const other = join(dir, "b.bak");
		writeFileSync(other, "database");
		mkdirSync(`${other}.zst`);
		expect(compressBackup(other)).toBe(other);
		expect(readFileSync(other, "utf8")).toBe("database");
		await unpackBackup(other, join(dir, "plain"));
		expect(readFileSync(join(dir, "plain"), "utf8")).toBe("database");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);
