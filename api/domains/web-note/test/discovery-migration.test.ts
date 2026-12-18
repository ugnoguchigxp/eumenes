import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { migrations } from "../../../application/migrations";

test("adding the discovery owner preserves conversation and goal jobs, their notices and deadlines on disk", async () => {
	const before = migrations.filter(
		(m) => m.id !== "web-note/0003-discovery-owner",
	);
	expect(before.length).toBe(migrations.length - 1);
	const dir = mkdtempSync(join(tmpdir(), "web-note-migration-"));
	const path = join(dir, "test.sqlite3");
	let store = openStore(path, before);
	try {
		await store.write((db) => {
			for (const kind of ["conversation", "goal"])
				db.query(
					"INSERT INTO web_note_runs(id,owner_key,owner_kind,state,revision,deadline,job_id,data_json,notice,created_at,updated_at) VALUES (?,?,?,'queued',4,200,?,?,?,?,?)",
				).run(
					kind,
					"owner-" + kind,
					kind,
					"queue-" + kind,
					JSON.stringify({ owner: kind }),
					kind === "conversation" ? "accepted" : "none",
					1,
					2,
				);
		});
		const rows = () =>
			store.read((db) =>
				db.query("SELECT * FROM web_note_runs ORDER BY id").all(),
			);
		const original = rows();
		await store.close();
		store = openStore(path, migrations);
		expect(rows()).toEqual(original);
		await expect(
			store.write((db) =>
				db.query("UPDATE web_note_runs SET owner_kind='unknown'").run(),
			),
		).rejects.toThrow();
		await store.close();
		store = openStore(path, migrations);
		expect(rows()).toEqual(original);
		expect(
			store.read((db) => db.query("PRAGMA integrity_check").get()),
		).toEqual({ integrity_check: "ok" });
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
