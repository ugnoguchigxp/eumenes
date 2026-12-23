import type { Database } from "bun:sqlite";
import {
	chmodSync,
	closeSync,
	createReadStream,
	createWriteStream,
	existsSync,
	fsyncSync,
	linkSync,
	openSync,
	readdirSync,
	readSync,
	renameSync,
	rmSync,
	unlinkSync,
	writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import {
	createZstdDecompress,
	zstdCompressSync,
	zstdDecompressSync,
} from "node:zlib";
import { getLogger } from "../logger";

const log = getLogger("sqlite");

/** Snapshots of each kind kept next to the database; older ones are pruned after a new one is taken. */
export const BACKUPS_KEPT = 3;

/** Compressed in pieces, so a large database never has to fit in memory. */
const PIECE_BYTES = 16 * 1024 * 1024;
const COMPRESSED = ".zst";
const PART = ".part";

/** The existing database fails SQLite's own consistency check; migrating it would only hide damage. */
export class DatabaseIntegrityError extends Error {
	constructor() {
		super("database_integrity_check_failed");
	}
}

type BackupLabel = "pre-migration" | "manual";

function backupPrefix(canonical: string, label: BackupLabel) {
	return `${basename(canonical)}.${label}-`;
}

function pruneBackups(canonical: string, label: BackupLabel, keep: number) {
	const prefix = backupPrefix(canonical, label);
	const dir = dirname(canonical);
	const own = readdirSync(dir).filter((name) => name.startsWith(prefix));
	const stale = own
		.filter(
			(name) => name.endsWith(".bak") || name.endsWith(`.bak${COMPRESSED}`),
		)
		.sort()
		.reverse()
		.slice(keep);
	// A run that was stopped while it compressed left this; its uncompressed original is still there.
	const halves = own.filter((name) =>
		name.endsWith(`.bak${COMPRESSED}${PART}`),
	);
	for (const name of [...stale, ...halves]) {
		try {
			unlinkSync(join(dir, name));
		} catch {
			log.warn("sqlite.backup_prune_failed", { reason: "unlink_failed" });
		}
	}
}

/**
 * Replaces a backup by its compressed form and returns the new path. Each piece is read back
 * before the next, and the original goes only when the whole is on the disk; if anything fails,
 * the original stays as it is.
 */
export function compressBackup(path: string): string {
	const target = `${path}${COMPRESSED}`;
	const part = `${target}${PART}`;
	let input: number | undefined;
	let output: number | undefined;
	try {
		input = openSync(path, "r");
		output = openSync(part, "wx", 0o600);
		const piece = Buffer.allocUnsafe(PIECE_BYTES);
		for (;;) {
			const read = readSync(input, piece, 0, PIECE_BYTES, null);
			if (!read) break;
			const raw = piece.subarray(0, read);
			const packed = zstdCompressSync(raw);
			if (!zstdDecompressSync(packed).equals(raw))
				throw new Error("backup_compression_mismatch");
			for (let at = 0; at < packed.length;) at += writeSync(output, packed, at);
		}
		fsyncSync(output);
		closeSync(output);
		output = undefined;
		renameSync(part, target);
	} catch {
		if (output !== undefined) closeSync(output);
		rmSync(part, { force: true });
		log.warn("sqlite.backup_compression_failed", { reason: "kept_as_is" });
		return path;
	} finally {
		if (input !== undefined) closeSync(input);
	}
	unlinkSync(path);
	return target;
}

/** Writes the database a backup holds, compressed or not, to a path where there is no file yet. */
export async function unpackBackup(path: string, target: string) {
	const part = `${target}${PART}`;
	try {
		const output = createWriteStream(part, { mode: 0o600 });
		if (path.endsWith(COMPRESSED))
			await pipeline(createReadStream(path), createZstdDecompress(), output);
		else await pipeline(createReadStream(path), output);
		// The name comes last and never takes a file's place, so what stands under it is whole.
		linkSync(part, target);
	} finally {
		rmSync(part, { force: true });
	}
}

/**
 * Runs `PRAGMA integrity_check` and then writes a consistent copy (`VACUUM INTO`) of the
 * database next to it, compressed. Returns the backup path. Throws `DatabaseIntegrityError` when the
 * check does not report `ok`.
 */
function backupDatabase(
	db: Database,
	canonical: string,
	label: BackupLabel,
	now: () => Date,
): string {
	const rows = db.query("PRAGMA integrity_check").all() as Record<
		string,
		unknown
	>[];
	if (rows.length !== 1 || Object.values(rows[0] ?? {})[0] !== "ok") {
		log.error("sqlite.integrity_check_failed", {
			reason: "integrity_check_failed",
		});
		throw new DatabaseIntegrityError();
	}
	const stamp = now().toISOString().replace(/\D/g, "");
	let target = join(
		dirname(canonical),
		`${backupPrefix(canonical, label)}${stamp}.bak`,
	);
	for (
		let n = 1;
		existsSync(target) || existsSync(`${target}${COMPRESSED}`);
		n++
	)
		target = join(
			dirname(canonical),
			`${backupPrefix(canonical, label)}${stamp}-${n}.bak`,
		);
	// Create the copy private from the start; chmod alone would leave a window.
	const mask = process.umask(0o077);
	try {
		db.query("VACUUM INTO ?").run(target);
	} finally {
		process.umask(mask);
	}
	chmodSync(target, 0o600);
	return compressBackup(target);
}

/** Backup taken before pending migrations change the schema; only the newest few are kept. */
export function backupBeforeMigration(
	db: Database,
	canonical: string,
	options: { keep?: number; now?: () => Date } = {},
): string {
	const target = backupDatabase(
		db,
		canonical,
		"pre-migration",
		options.now ?? (() => new Date()),
	);
	pruneBackups(canonical, "pre-migration", options.keep ?? BACKUPS_KEPT);
	log.info("sqlite.pre_migration_backup", { reason: "pending_migrations" });
	return target;
}

/** Backup the user asked for (`bun run db:backup`); only the newest few are kept. */
export function backupOnRequest(
	db: Database,
	canonical: string,
	options: { keep?: number; now?: () => Date } = {},
): string {
	const target = backupDatabase(
		db,
		canonical,
		"manual",
		options.now ?? (() => new Date()),
	);
	pruneBackups(canonical, "manual", options.keep ?? BACKUPS_KEPT);
	log.info("sqlite.manual_backup", { reason: "requested" });
	return target;
}
