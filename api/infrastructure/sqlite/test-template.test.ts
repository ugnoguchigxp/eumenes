import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./index";
import { shouldUseTestTemplate } from "./test-template";

const dirs: string[] = [];
function tempDb() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-sqlite-tpl-test-"));
	dirs.push(dir);
	return join(dir, "store.sqlite");
}

afterEach(() => {
	while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

test("test template reproduces exact migration state across multiple stores", () => {
	expect(shouldUseTestTemplate(20)).toBe(true);
	expect(shouldUseTestTemplate(5)).toBe(false);
	const migrations = Array.from({ length: 20 }, (_, i) => ({
		id: `m_${String(i).padStart(3, "0")}`,
		sql: `CREATE TABLE t_${i} (id INTEGER PRIMARY KEY, label TEXT NOT NULL); INSERT INTO t_${i} VALUES (${i}, 'v${i}');`,
	}));
	const first = openStore(tempDb(), migrations);
	const second = openStore(tempDb(), migrations);
	try {
		const rowsA = first.read((db) =>
			db
				.query("SELECT id, checksum FROM schema_migrations_v2 ORDER BY id")
				.all(),
		);
		const rowsB = second.read((db) =>
			db
				.query("SELECT id, checksum FROM schema_migrations_v2 ORDER BY id")
				.all(),
		);
		expect(rowsA).toEqual(rowsB);
		expect(rowsA).toHaveLength(20);
		expect(
			second.read((db) => db.query("SELECT label FROM t_19").get()),
		).toEqual({
			label: "v19",
		});
	} finally {
		first.close();
		second.close();
	}
});
