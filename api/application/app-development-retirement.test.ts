import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../infrastructure/sqlite";
import { migrations } from "./migrations";

const retirementId = "app-development/0006-retire";
const legacyMigrations = migrations.filter(({ id }) => id !== retirementId);
const directories: string[] = [];
afterEach(() => {
	for (const dir of directories.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function databasePath() {
	const directory = mkdtempSync(join(tmpdir(), "eumenes-retire-apps-"));
	directories.push(directory);
	return join(directory, "fixture.sqlite3");
}

const retiredCatalog = `
INSERT INTO capability_items(key,id,kind,active_revision_id)
 VALUES ('toolchain:app.develop','app.develop','toolchain','toolchain:app.develop@15');
INSERT INTO capability_revisions VALUES
 ('toolchain:app.develop@15','toolchain:app.develop',15,'{}','app-digest',1);
INSERT INTO capability_search VALUES ('toolchain:app.develop','Web application development');
INSERT INTO capability_toolchain_vectors VALUES ('toolchain:app.develop@15',1,'test-space','digest',X'01');
INSERT INTO capability_documents VALUES
 ('artifact:app-development.studio@4','artifact','app-development.studio',4,'digest','{}','app-development',1),
 ('schema:workflow.example@1','schema','workflow.example',1,'digest','{}','workflow-schema:example',1),
 ('artifact:normal@1','artifact','normal',1,'digest','{}','normal',1);
INSERT INTO capability_artifact_pointers VALUES
 ('app-development.studio','artifact:app-development.studio@4',1,1), ('normal','artifact:normal@1',1,1);
`;

test("retirement archives saved versions and results and removes only the retired catalog", async () => {
	const path = databasePath();
	const before = openStore(path, legacyMigrations);
	try {
		await before.write((db) =>
			db.exec(`${retiredCatalog}
INSERT INTO app_development_versions VALUES
 ('default','saved',1,'Original','{"title":"Original"}','v1','{}',1),
 ('default','saved',2,'Saved','{"title":"Saved"}','v2','{}',2);
INSERT INTO app_development_storage(scope,app_id,storage_id,storage_revision,state)
 VALUES ('default','saved','owner-file',1,'active');
INSERT INTO workflow_definition_revisions VALUES ('default','saved',2,'digest','{}');
INSERT INTO workflow_runs(id,scope,workflow_id,definition_revision,origin,operation_id,
 input_digest,inputs_json,state,deadline,version,result_json)
 VALUES ('run','default','saved',2,'manual','operation','digest','{}','completed',1,1,'{"count":3}');
INSERT INTO scheduler_schedules VALUES
 ('timer','request','digest','default','timer.expire',1,'{}','active',0,'once',10,NULL,10,'skip',0,'skip',NULL,1,1,1);
`),
		);
	} finally {
		await before.close();
	}
	for (const _ of [1, 2]) {
		const after = openStore(path, migrations);
		try {
			after.read((db) => {
				expect(
					db
						.query(
							"SELECT title FROM retired_app_development_versions ORDER BY revision",
						)
						.values(),
				).toEqual([["Original"], ["Saved"]]);
				expect(
					db
						.query("SELECT storage_id FROM retired_app_development_storage")
						.values(),
				).toEqual([["owner-file"]]);
				expect(
					db.query("SELECT result_json FROM retired_workflow_runs").values(),
				).toEqual([['{"count":3}']]);
				expect(
					db
						.query("SELECT id FROM scheduler_schedules WHERE state='active'")
						.values(),
				).toEqual([["timer"]]);
				expect(
					db
						.query("SELECT key FROM capability_items WHERE id='app.develop'")
						.get(),
				).toBeNull();
				expect(
					db
						.query(
							"SELECT id FROM capability_revisions WHERE item_key='toolchain:app.develop'",
						)
						.get(),
				).not.toBeNull();
				expect(
					db
						.query(
							"SELECT key FROM capability_search WHERE key='toolchain:app.develop'",
						)
						.get(),
				).toBeNull();
				expect(
					db
						.query("SELECT revision_id FROM capability_toolchain_vectors")
						.get(),
				).toBeNull();
				expect(
					db
						.query("SELECT artifact_id FROM capability_artifact_pointers")
						.values(),
				).toEqual([["normal"]]);
				expect(
					db.query("SELECT id FROM capability_documents").values(),
				).toEqual([["artifact:normal@1"]]);
				expect(
					db
						.query(
							"SELECT id FROM retired_app_development_documents ORDER BY id",
						)
						.values(),
				).toEqual([
					["artifact:app-development.studio@4"],
					["schema:workflow.example@1"],
				]);
				expect(db.query("PRAGMA foreign_key_check").values()).toEqual([]);
				expect(
					db
						.query(
							"SELECT name FROM sqlite_schema WHERE name IN ('app_development_versions','workflow_runs','ui_workflow_screens')",
						)
						.values(),
				).toEqual([]);
			});
		} finally {
			await after.close();
		}
	}
});

test.each([
	[
		"a paused workflow",
		`INSERT INTO scheduler_schedules VALUES
 ('old','request','digest','default','workflow.run',1,'{}','paused',0,'once',10,NULL,10,'skip',0,'skip',NULL,1,1,1);`,
		"app_development_retirement_busy",
	],
	[
		"an enabled dependent capability",
		`INSERT INTO capability_items(key,id,kind,active_revision_id)
 VALUES ('toolchain:dependent','dependent','toolchain','toolchain:dependent@1');
INSERT INTO capability_dependencies VALUES ('toolchain:dependent@1','toolchain:app.develop@15');`,
		"app_development_retirement_dependency",
	],
])(
	"retirement refuses %s without altering the old database",
	async (_label, sql, reason) => {
		const path = databasePath();
		const before = openStore(path, legacyMigrations);
		try {
			await before.write((db) => db.exec(retiredCatalog + sql));
		} finally {
			await before.close();
		}
		expect(() => openStore(path, migrations)).toThrow(reason);
		const reopened = openStore(path, legacyMigrations);
		try {
			reopened.read((db) => {
				expect(
					db
						.query(
							"SELECT artifact_id FROM capability_artifact_pointers WHERE artifact_id='app-development.studio'",
						)
						.get(),
				).not.toBeNull();
				expect(
					db
						.query(
							"SELECT name FROM sqlite_schema WHERE name='app_development_versions'",
						)
						.get(),
				).not.toBeNull();
				expect(
					db
						.query(
							"SELECT name FROM sqlite_schema WHERE name='retired_app_development_documents'",
						)
						.get(),
				).toBeNull();
			});
		} finally {
			await reopened.close();
		}
	},
);
