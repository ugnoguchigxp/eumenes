import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type SqliteStore } from "../../../infrastructure/sqlite";
import { replyFollowsPresentation } from "../repository";
import { migrations } from "../repository/migrations";

test("upgrading the installed Projects schema preserves project records and removes distillation tables", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-projects-migrate-"));
	const path = join(dir, "state.sqlite");
	const conversation = {
		id: "conversation/0001-init",
		sql: "CREATE TABLE fixture_conversation(id TEXT);",
	};
	let store: SqliteStore | undefined;
	try {
		store = openStore(path, [conversation, migrations[0]!]);
		await store.write((db) =>
			db.exec(`
			INSERT INTO projects VALUES ('p', 'owner', 'title', 'purpose', 'at');
			INSERT INTO project_intake(owner,id,conversation_id,digest,body,route,project_id,message_id,created_at)
			VALUES ('owner','general','c','dg',NULL,'general',NULL,NULL,'at'),
				('owner','pending','c','dp','pending text','pending',NULL,NULL,'at'),
				('owner','settled','c','ds',NULL,'project','p','old','at');
			INSERT INTO project_requests(project_id,id,input_id,conversation_id,presentation_id,version_id)
			VALUES ('p','r','settled','c','open','v');
			INSERT INTO project_messages(rowid,id,project_id,request_id,conversation_id,role,text,created_at)
			VALUES (5,'approved','p','r','c','user','original approval','at'),
				(10,'old','p','r','c','user','older reply','at');
			INSERT INTO project_document_versions VALUES ('v','p','r',NULL,'version-hash','{}');
			INSERT INTO project_presentations VALUES ('closed','p','r','v','c',0), ('open','p','r','v','c',0);
			INSERT INTO project_approvals VALUES ('a','closed','approved','approval-digest','approve','[]','execution');
			INSERT INTO project_distillations VALUES ('p','summary','source-digest');
		`),
		);
		const history = (s: SqliteStore) =>
			s.read((db) =>
				db
					.query("SELECT * FROM schema_migrations_v2 WHERE id=?")
					.get("projects/0001-init"),
			);
		const installed = history(store);
		expect(installed).toMatchObject({
			checksum:
				"fc87a7971bafffdaf98f409a7fbe1dc2840dd0afe622719f654732a3dd7504af",
		});
		const data = (s: SqliteStore) =>
			s.readSnapshot((db) => ({
				projects: db.query("SELECT * FROM projects").all(),
				intake: db
					.query(
						"SELECT owner,id,conversation_id,digest,body,route,project_id,requested_project_id,message_id,created_at FROM project_intake ORDER BY id",
					)
					.all(),
				requests: db
					.query(
						"SELECT project_id,id,input_id,conversation_id,contact_generation,previous_id,presentation_id,version_id FROM project_requests",
					)
					.all(),
				messages: db
					.query(
						"SELECT rowid AS position,id,project_id,request_id,conversation_id,role,text,created_at FROM project_messages ORDER BY rowid",
					)
					.all(),
				versions: db
					.query(
						"SELECT id,project_id,request_id,previous_id,hash,document FROM project_document_versions",
					)
					.all(),
				presentations: db
					.query(
						"SELECT id,project_id,request_id,version_id,conversation_id,contact_generation FROM project_presentations ORDER BY id",
					)
					.all(),
				approvals: db.query("SELECT * FROM project_approvals").all(),
			}));
		const saved = data(store);

		await store.close();
		store = openStore(path, [
			conversation,
			...migrations.slice(
				0,
				migrations.findIndex(
					({ id }) => id === "projects/0008-remove-distillation",
				),
			),
		]);
		expect(history(store)).toEqual(installed);
		expect(data(store)).toEqual(saved);
		expect(
			store.read((db) => db.query("PRAGMA foreign_key_check").all()),
		).toEqual([]);
		expect(
			store.read((db) => replyFollowsPresentation(db, "old", "open")),
		).toBe(false);

		await store.write((db) =>
			db.exec(`
			DELETE FROM project_messages WHERE id='old';
			INSERT INTO project_messages(id,project_id,request_id,conversation_id,role,text,created_at)
			VALUES ('new','p','r','c','user','new reply','at');
		`),
		);
		expect(
			store.read((db) => replyFollowsPresentation(db, "new", "open")),
		).toBe(true);
		expect(
			store.read((db) =>
				db.query("SELECT ordinal FROM project_messages WHERE id='new'").get(),
			),
		).toEqual({ ordinal: 11 });

		await store.write((db) =>
			db.exec(`
				INSERT INTO project_reports VALUES ('report','p','r','v','c','at','completed','verified');
				INSERT INTO project_distillation_work(report_id,due_at) VALUES ('report',1);
			`),
		);
		const projectBeforeCleanup = data(store);
		const report = (s: SqliteStore) =>
			s.read((db) =>
				db.query("SELECT * FROM project_reports WHERE id='report'").get(),
			);
		const savedReport = report(store);
		const distillationTables = (s: SqliteStore) =>
			s.read((db) =>
				db
					.query<{ name: string }, []>(
						`
				SELECT name FROM sqlite_schema WHERE type='table'
				AND name IN ('project_distillation_work', 'project_distillations') ORDER BY name
			`,
					)
					.all()
					.map(({ name }) => name),
			);
		expect(distillationTables(store)).toEqual([
			"project_distillation_work",
			"project_distillations",
		]);

		await store.close();
		store = openStore(path, [conversation, ...migrations]);
		expect(distillationTables(store)).toEqual([]);
		expect(history(store)).toEqual(installed);
		expect(data(store)).toEqual(projectBeforeCleanup);
		expect(
			store.read((db) =>
				db.query("SELECT requirements_question_id FROM project_requests").get(),
			),
		).toEqual({ requirements_question_id: null });
		expect(report(store)).toEqual(savedReport);
		expect(
			store.read((db) =>
				db
					.query("SELECT directory_baseline FROM project_document_versions")
					.get(),
			),
		).toEqual({ directory_baseline: null });
		expect(
			store.read((db) => db.query("PRAGMA foreign_key_check").all()),
		).toEqual([]);
	} finally {
		await store?.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
