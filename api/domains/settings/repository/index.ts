import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import { settingsSchema, type Settings } from "../contracts";
import { migrateStoredSettings } from "./migrate-stored";
export { persistStoredMigration } from "./migrate-stored";
export const migration = `
CREATE TABLE settings_document (id INTEGER PRIMARY KEY CHECK(id=1), document TEXT NOT NULL);
CREATE TABLE settings_credentials (id TEXT PRIMARY KEY, encrypted TEXT NOT NULL);
CREATE TABLE settings_requests (id TEXT PRIMARY KEY, digest TEXT NOT NULL, result TEXT NOT NULL);
`;
export const epochsMigration = `CREATE TABLE settings_connection_epochs (id TEXT PRIMARY KEY,epoch INTEGER NOT NULL);`;
/** The stored document, migrated from older shapes, then strictly parsed. */
export function parseStored(db: Database, document: string): Settings {
	return settingsSchema.parse(
		migrateStoredSettings(db, JSON.parse(document)).document,
	);
}

// Voice frames and their parents each check permissions. Always read the transaction's
// actual document and give each caller a fresh copy. Only an exact round trip proves
// the stored text already has the validated shape. Legacy migrations can consult
// credential rows, so never reuse their result for an unconverted document.
const validatedDocument = new WeakMap<Database, string>();

export function read(db: Database): Settings {
	const row = db
		.query("SELECT document FROM settings_document WHERE id=1")
		.get() as { document: string };
	if (validatedDocument.get(db) === row.document)
		return JSON.parse(row.document) as Settings;
	const settings = parseStored(db, row.document);
	if (JSON.stringify(settings) === row.document)
		validatedDocument.set(db, row.document);
	return settings;
}
export function save(db: Database, value: Settings) {
	db.query(
		"INSERT INTO settings_document VALUES(1,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document",
	).run(JSON.stringify(value));
}

/** Named migrations of this domain; the SQL above is frozen once deployed. */
export const migrations: readonly Migration[] = [
	{ id: "settings/0001-init", sql: migration },
	{ id: "settings/0002-epochs", sql: epochsMigration },
	{
		id: "settings/0003-local-services",
		after: ["settings/0002-epochs"],
		sql: `CREATE TABLE settings_excalidraw(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,gateway_url TEXT NOT NULL,gateway_origin TEXT NOT NULL,lease_endpoint TEXT NOT NULL,consumer TEXT NOT NULL,app TEXT NOT NULL);`,
	},
	{
		id: "settings/0004-object-recognition",
		after: ["settings/0002-epochs"],
		sql: `CREATE TABLE settings_object_recognition(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,base_url TEXT NOT NULL,credential TEXT NOT NULL);`,
	},
	{
		id: "settings/0005-object-recognition-credential-source",
		after: ["settings/0004-object-recognition"],
		sql: `ALTER TABLE settings_object_recognition ADD COLUMN credential_source TEXT NOT NULL DEFAULT 'dedicated' CHECK(credential_source IN ('dedicated','larm'));`,
	},
	{
		id: "settings/0006-ocr",
		after: ["settings/0002-epochs"],
		sql: `CREATE TABLE settings_ocr(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,base_url TEXT NOT NULL);`,
	},
	{
		id: "settings/0007-browser-bridge",
		after: ["settings/0006-ocr"],
		sql: `CREATE TABLE settings_browser_bridge(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,enabled INTEGER NOT NULL,encrypted TEXT NOT NULL);`,
	},
	{
		id: "settings/0008-docling",
		after: ["settings/0007-browser-bridge"],
		sql: `CREATE TABLE settings_docling(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,gateway_url TEXT NOT NULL,public_origin TEXT NOT NULL);`,
	},
];
