import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	renameSync,
	rmSync,
	statSync,
	utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type TemplateMigration = {
	readonly id: string;
	readonly sql: string;
};

/**
 * Only active under test runners (`NODE_ENV=test`) unless explicitly disabled.
 * Production processes always execute migrations directly on the target DB.
 */
export function shouldUseTestTemplate(migrationCount: number): boolean {
	if (process.env.EUMENES_SQLITE_TEST_TEMPLATE === "0") return false;
	return process.env.NODE_ENV === "test" && migrationCount >= 16;
}

const sha256 = (text: string) =>
	createHash("sha256").update(text).digest("hex");

function templateKey(
	ordered: readonly TemplateMigration[],
	incrementalVacuum: boolean,
): string {
	const hash = createHash("sha256");
	hash.update(`v1:${incrementalVacuum ? "inc" : "std"}:`);
	for (const m of ordered) {
		hash.update(m.id);
		hash.update(":");
		hash.update(sha256(m.sql));
		hash.update("\n");
	}
	return hash.digest("hex").slice(0, 32);
}

const templateRoot = () =>
	join(process.env.EUMENES_TEST_CACHE ?? tmpdir(), "eumenes-sqlite-tpl-v1");

/** A changed migration makes a new template; the old one is never asked for again. */
const TEMPLATE_UNUSED_MS = 3 * 24 * 60 * 60 * 1000;

function removeUnusedTemplates(dir: string) {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		// Another test run may remove the same file.
		const used = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
		if (used !== undefined && Date.now() - used > TEMPLATE_UNUSED_MS)
			rmSync(path, { force: true });
	}
}

/**
 * Copies a content-addressed pre-migrated SQLite template to `target`.
 * Built once per unique ordered migration set (atomically published via rename),
 * cutting fresh 346-migration test DB creation from ~950 ms to ~15 ms.
 */
export function copyMigratedTemplate(
	target: string,
	ordered: readonly TemplateMigration[],
	incrementalVacuum: boolean,
): void {
	const dir = templateRoot();
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const cached = join(
		dir,
		`${templateKey(ordered, incrementalVacuum)}.sqlite3`,
	);
	if (existsSync(cached)) {
		const now = new Date();
		utimesSync(cached, now, now);
	} else {
		removeUnusedTemplates(dir);
		const tmp = join(
			dir,
			`.build-${process.pid}-${randomBytes(6).toString("hex")}.sqlite3`,
		);
		let db: Database | undefined;
		try {
			const built = new Database(tmp, { create: true });
			db = built;
			if (incrementalVacuum) built.exec("PRAGMA auto_vacuum=INCREMENTAL;");
			built.exec(
				"PRAGMA journal_mode=MEMORY; PRAGMA synchronous=OFF; PRAGMA foreign_keys=ON;",
			);
			built.exec(
				"CREATE TABLE IF NOT EXISTS schema_migrations_v2 (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
			);
			const appliedAt = new Date().toISOString();
			const insert = built.query(
				"INSERT INTO schema_migrations_v2 (id, checksum, applied_at) VALUES (?, ?, ?)",
			);
			built.transaction(() => {
				for (const { id, sql } of ordered) {
					built.exec(sql);
					insert.run(id, sha256(sql), appliedAt);
				}
			})();
			built.exec("PRAGMA journal_mode=DELETE;");
			built.close();
			db = undefined;
			renameSync(tmp, cached);
		} catch (error) {
			try {
				db?.close();
			} catch {
				/* best effort */
			}
			rmSync(tmp, { force: true });
			throw error;
		}
	}
	copyFileSync(cached, target);
}
