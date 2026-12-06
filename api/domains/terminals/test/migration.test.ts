import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { migrations } from "../repository";

const insert =
	"INSERT INTO terminal_requests(id,digest,state,owner,target,mode,project_id,task,prompt,origin,created_at,updated_at) VALUES(?,?,'queued','agent','new','work','p','t','x',?,'a','b')";

test("origin 'execution' is accepted after the migration and existing rows and indexes survive", () => {
	const db = new Database(":memory:");
	db.exec("PRAGMA foreign_keys=ON");
	try {
		db.exec(migrations[0]!.sql);
		db.query(insert).run("old", "d", "board");
		expect(() => db.query(insert).run("e", "d2", "execution")).toThrow();
		db.transaction(() => db.exec(migrations[1]!.sql))();
		expect(
			db.query("SELECT id,origin,files_json FROM terminal_requests").all(),
		).toEqual([{ id: "old", origin: "board", files_json: "[]" }]);
		expect(
			db
				.query(
					"SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='terminal_requests' AND name LIKE 'terminal_requests_%' ORDER BY name",
				)
				.all(),
		).toEqual([
			{ name: "terminal_requests_session" },
			{ name: "terminal_requests_state" },
		]);
		db.query(insert).run("new", "d3", "execution");
		expect(() => db.query(insert).run("bad", "d4", "other")).toThrow();
		expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
	} finally {
		db.close();
	}
});

test("a database with the deployed steer migration restarts and retains its queued request", async () => {
	const directory = mkdtempSync(join(tmpdir(), "eumenes-steer-migration-"));
	const path = join(directory, "db.sqlite3");
	const queueMigration = {
		id: "queue/0001-init",
		sql: "CREATE TABLE queue_stub (id TEXT)",
	};
	const previous = openStore(path, [queueMigration, ...migrations.slice(0, 3)]);
	try {
		try {
			await previous.write((db) => {
				expect(
					db
						.query("SELECT checksum FROM schema_migrations_v2 WHERE id = ?")
						.get("terminals/0003-request-steer"),
				).toEqual({
					checksum:
						"0fdf7043c559698b9af2ba224bb0686eb2d3c65a1a8274f94877c2c03610c3c9",
				});
				db.query(insert).run("old-steer", "digest", "conversation");
				db.query(
					"UPDATE terminal_requests SET steer_target_id = ? WHERE id = ?",
				).run("current", "old-steer");
			});
		} finally {
			await previous.close();
		}
		const reopened = openStore(path, [queueMigration, ...migrations]);
		try {
			expect(
				reopened.read((db) =>
					db
						.query(
							"SELECT id, state, steer_target_id, steer_missed FROM terminal_requests",
						)
						.all(),
				),
			).toEqual([
				{
					id: "old-steer",
					state: "queued",
					steer_target_id: "current",
					steer_missed: 0,
				},
			]);
			expect(
				reopened.read((db) =>
					db
						.query("SELECT 1 AS applied FROM schema_migrations_v2 WHERE id = ?")
						.get("terminals/0004-request-steer-missed"),
				),
			).toEqual({ applied: 1 });
		} finally {
			await reopened.close();
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
