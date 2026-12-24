import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
	chmodSync,
	closeSync,
	constants,
	existsSync,
	fchmodSync,
	mkdirSync,
	openSync,
	realpathSync,
	statSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { setImmediate as yieldToIo } from "node:timers/promises";
import { flock, LOCK_EX_NB, LOCK_UN } from "../flock";
import { getLogger } from "../logger";
import { backupBeforeMigration } from "./pre-migration-backup";
import { copyMigratedTemplate, shouldUseTestTemplate } from "./test-template";
import { measureStoreStep, recordWriterWait } from "./timing";
import { createTransactionWriter, type TransactionObserver } from "./tx-hooks";
import {
	connectParticipant,
	type ParticipantJournal,
	type Participant,
} from "./participant";
export type { ParticipantJournal, Participant } from "./participant";

export type { TransactionObserver } from "./tx-hooks";

const log = getLogger("sqlite");

function isThenable(value: unknown): boolean {
	return (
		value !== null &&
		(typeof value === "object" || typeof value === "function") &&
		"then" in value &&
		typeof value.then === "function"
	);
}

export class WriterOwnedError extends Error {
	constructor() {
		super("database_writer_owned");
	}
}
/** An applied migration was edited afterwards. Carries the id only, never SQL. */
class MigrationChecksumError extends Error {
	constructor(public readonly migrationId: string) {
		super(`migration_checksum_mismatch:${migrationId}`);
	}
}
/** The database holds a migration this code does not know (the database is newer than the code). */
export class MigrationUnknownAppliedError extends Error {
	constructor(public readonly migrationId: string) {
		super(`migration_unknown_applied:${migrationId}`);
	}
}
/**
 * A named migration. `id` is "<owner>/<4-digit sequence>[-slug]" and never changes once
 * deployed. `after` lists the migrations that must be applied first; it is mandatory for any
 * migration added after the legacy order was frozen. When omitted, the migration depends on the
 * element before it in the list that was passed (the order the list was written in).
 */
export interface Migration {
	readonly id: string;
	/** Read-only compatibility for a previously shipped spelling. Never used in after or new rows. */
	readonly previousId?: string;
	readonly sql: string;
	readonly after?: readonly string[];
}
/**
 * `string` entries are a convenience for throw-away databases in tests: they receive the
 * positional id `adhoc/<4 digits>` and depend on the previous entry. Production code passes
 * `Migration` objects only.
 */
export type MigrationInput = Migration | string;

const adhocId = (index: number) =>
	`adhoc/${String(index + 1).padStart(4, "0")}`;
const sha256 = (sql: string) => createHash("sha256").update(sql).digest("hex");

function migrationIndex(list: readonly Migration[]) {
	const index = new Map<string, Migration>();
	for (const m of list) {
		const ids = m.previousId === undefined ? [m.id] : [m.id, m.previousId];
		for (const id of ids) {
			if (!id || !m.sql) throw new Error("missing_migration");
			if (index.has(id)) throw new Error(`migration_duplicate_id:${id}`);
			index.set(id, m);
		}
	}
	return index;
}

/** Match the stored history without rewriting it, including for an offline backup. */
export function readAppliedMigrationIds(
	db: Database,
	list: readonly Migration[],
) {
	const index = migrationIndex(list);
	const rows = db
		.query<{ id: string; checksum: string }, []>(
			"SELECT id, checksum FROM schema_migrations_v2",
		)
		.all();
	const applied = new Set<string>();
	for (const { id } of rows) {
		const migration = index.get(id);
		if (!migration) throw new MigrationUnknownAppliedError(id);
		if (applied.has(migration.id))
			throw new Error(`migration_duplicate_applied:${migration.id}`);
		applied.add(migration.id);
	}
	for (const { id, checksum } of rows)
		if (checksum !== sha256(index.get(id)!.sql))
			throw new MigrationChecksumError(id);
	return applied;
}

/**
 * Deterministic topological order: a migration is applied after everything it lists in
 * `after`; among the ready ones the earliest in the given list goes first, so a list that is
 * already a valid order is returned unchanged.
 */
export function orderMigrations(input: readonly MigrationInput[]): Migration[] {
	const list = input.map((entry, i) =>
		typeof entry === "string" ? { id: adhocId(i), sql: entry } : entry,
	);
	const index = migrationIndex(list);
	const deps = list.map((m, i) => {
		const after = m.after ?? (i > 0 ? [list[i - 1]!.id] : []);
		for (const dep of after)
			if (index.get(dep)?.id !== dep)
				throw new Error(`migration_after_unknown:${m.id}`);
		return after;
	});
	const done = new Set<string>();
	const ordered: Migration[] = [];
	while (ordered.length < list.length) {
		const next = list.findIndex(
			(m, i) => !done.has(m.id) && deps[i]!.every((dep) => done.has(dep)),
		);
		if (next < 0) {
			const stuck = list.find((m) => !done.has(m.id));
			throw new Error(`migration_cycle:${stuck?.id}`);
		}
		done.add(list[next]!.id);
		ordered.push(list[next]!);
	}
	return ordered;
}

export class WriterBusyError extends Error {
	constructor() {
		super("database_writer_queue_full");
	}
}

/** Queued writer operations accepted before general writes are refused. */
const WRITER_PENDING_LIMIT = 64;
/** Extra slots only `reserved` writes may take once the general limit is reached. */
const WRITER_RESERVED_SLOTS = 32;

type SyncResult<T> = T extends PromiseLike<unknown> ? never : T;

export interface SqliteStore {
	read<T>(operation: (db: Database) => T): T;
	/**
	 * Synchronous read transaction on the readonly reader: every SELECT in the
	 * callback sees one committed snapshot. Never opens a writer; a write
	 * attempted inside fails on the readonly connection.
	 */
	readSnapshot<T>(operation: (db: Database) => SyncResult<T>): T;
	/**
	 * Serialized writer transaction. `reserved` writes (queue lease renewal, settlement,
	 * recovery) may use the slots above the general limit, so a saturated writer cannot make a
	 * finished job lose its result.
	 */
	write<T>(
		operation: (db: Database) => T,
		options?: { reserved?: boolean },
	): Promise<T>;
	/** Serialized writer operation outside a transaction (checkpoint / incremental vacuum only). */
	maintenance?<T>(operation: (db: Database) => T): Promise<T>;
	onCommit(listener: () => void): () => void;
	/** Observes writer transaction begin/commit/rollback and SAVEPOINT / RELEASE / ROLLBACK TO. */
	onTransaction?(observer: TransactionObserver): () => void;
	/** True when `db` is the active writer handle inside `store.write()`. */
	isWriter?(db: Database): boolean;
	participate?(owner: SqliteStore, journal: ParticipantJournal): Participant;
	close(): Promise<void>;
}

/** DB, WAL and SHM are owner-only. A permissive parent directory is reported, not fatal (existing installs). */
function restrictPermissions(canonical: string) {
	for (const file of [canonical, `${canonical}-wal`, `${canonical}-shm`])
		if (existsSync(file)) chmodSync(file, 0o600);
	try {
		if (statSync(dirname(canonical)).mode & 0o077)
			log.warn("sqlite.directory_permissive", {
				reason: "directory_permissive",
			});
	} catch {
		/* directory vanished; opening would already have failed */
	}
}

export function openStore(
	filename: string,
	migrations: readonly MigrationInput[],
	options: {
		incrementalVacuum?: boolean;
		/** Runs under exclusive ownership before any schema change. */
		checkExisting?(db: Database): void;
	} = {},
): SqliteStore {
	if (filename === ":memory:")
		throw new Error("persistent_database_path_required");
	const requested = resolve(filename);
	mkdirSync(dirname(requested), { recursive: true, mode: 0o700 });
	const canonical = join(realpathSync(dirname(requested)), basename(requested));
	const lockFd = openSync(
		`${canonical}.owner.lock`,
		constants.O_CREAT | constants.O_RDWR,
		0o600,
	);
	fchmodSync(lockFd, 0o600);
	if (flock(lockFd, LOCK_EX_NB) !== 0) {
		closeSync(lockFd);
		throw new WriterOwnedError();
	}
	let writer: Database | undefined;
	let reader: Database | undefined;
	try {
		const ordered = orderMigrations(migrations);
		const newDatabase = !existsSync(canonical);
		if (newDatabase && shouldUseTestTemplate(ordered.length)) {
			copyMigratedTemplate(canonical, ordered, !!options.incrementalVacuum);
		}
		const migrationWriter = new Database(canonical, { create: true });
		writer = migrationWriter;
		if (!newDatabase) options.checkExisting?.(migrationWriter);
		if (
			newDatabase &&
			options.incrementalVacuum &&
			!shouldUseTestTemplate(ordered.length)
		)
			migrationWriter.exec("PRAGMA auto_vacuum=INCREMENTAL");
		migrationWriter.exec(
			"PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
		);
		migrationWriter.exec(
			"CREATE TABLE IF NOT EXISTS schema_migrations_v2 (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
		);
		const applied = readAppliedMigrationIds(migrationWriter, ordered);
		// An existing database gets a consistency check and a snapshot before its schema changes.
		if (applied.size > 0 && ordered.some((m) => !applied.has(m.id)))
			backupBeforeMigration(migrationWriter, canonical);
		for (const { id, sql } of ordered) {
			if (applied.has(id)) continue;
			migrationWriter.transaction(() => {
				try {
					migrationWriter.exec(sql);
				} catch (error) {
					const check =
						error instanceof Error &&
						/^CHECK constraint failed: ([a-z0-9_]{1,100})$/.exec(error.message);
					log.error(
						"sqlite.migration_failed",
						{
							subjectId: id,
							reason: check ? check[1] : "migration_sql_failed",
						},
						error,
					);
					throw error;
				}
				migrationWriter
					.query(
						"INSERT INTO schema_migrations_v2 (id, checksum, applied_at) VALUES (?, ?, ?)",
					)
					.run(id, sha256(sql), new Date().toISOString());
			})();
		}
		restrictPermissions(canonical);
		reader = new Database(canonical, { readonly: true });
		reader.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
	} catch (error) {
		reader?.close();
		writer?.close();
		flock(lockFd, LOCK_UN);
		closeSync(lockFd);
		throw error;
	}
	const w = writer;
	const r = reader;
	let tail: Promise<unknown> = Promise.resolve();
	let pending = 0;
	let batchStarted = 0;
	let closing = false;
	let blocked = false;
	let participant: Participant | undefined;
	const listeners = new Map<() => void, () => void>();
	const txObservers = new Set<TransactionObserver>();
	const txWriter = createTransactionWriter(w, txObservers);
	let activeTx = false;
	const changes = w.query<{ count: number }, []>(
		"SELECT total_changes() AS count",
	);
	function ensureReady() {
		if (blocked) throw Error("database_recovery_required");
		if (closing) throw Error("database_closing");
	}
	function notify() {
		for (const listener of listeners.values()) {
			try {
				listener();
			} catch {
				// Notifications cannot turn a committed write into a failure.
			}
		}
	}
	function serialized<T>(operation: () => T, reserved = false): Promise<T> {
		if (closing) return Promise.reject(new Error("database_closing"));
		if (
			pending >=
			WRITER_PENDING_LIMIT + (reserved ? WRITER_RESERVED_SLOTS : 0)
		)
			return Promise.reject(new WriterBusyError());
		if (pending === 0) batchStarted = performance.now();
		pending++;
		const task = tail.then(async () => {
			// Commit observers can enqueue more writes. Yield between transactions so a
			// continuous Promise chain cannot starve incoming audio reports or timers.
			if (performance.now() - batchStarted >= 8) {
				await yieldToIo();
				batchStarted = performance.now();
			}
			if (blocked) throw Error("database_recovery_required");
			return operation();
		});
		tail = task
			.catch(() => {})
			.finally(() => {
				pending--;
			});
		return task;
	}
	return {
		participate(owner, journal) {
			ensureReady();
			if (participant || activeTx) throw Error("database_participant_busy");
			participant = connectParticipant(
				owner,
				w,
				journal,
				() => {
					ensureReady();
					if (activeTx || w.inTransaction)
						throw Error("database_participant_busy");
				},
				notify,
				() => {
					blocked = true;
				},
			);
			return participant;
		},
		read: (operation) => {
			ensureReady();
			return measureStoreStep("read", () => operation(r));
		},
		readSnapshot: (operation) => {
			ensureReady();
			return measureStoreStep("snapshot", () =>
				r.transaction(() => {
					const value = operation(r);
					if (isThenable(value)) {
						void Promise.resolve(value).catch(() => {});
						throw new Error("async_snapshot_callback");
					}
					return value;
				})(),
			);
		},
		write: (operation, options) => {
			// Capture the synchronous caller before serialized() crosses the promise boundary.
			const location = new Error();
			const queuedAt = performance.now();
			return serialized(() => {
				recordWriterWait(queuedAt, location);
				const before = changes.get()?.count;
				activeTx = true;
				for (const observer of txObservers) observer.begin();
				let committed = false;
				try {
					const result = measureStoreStep(
						"write",
						() =>
							w.transaction(() => {
								const value = operation(txWriter);
								if (isThenable(value)) {
									void Promise.resolve(value).catch(() => {});
									throw new Error("async_write_callback");
								}
								for (const observer of txObservers) observer.beforeCommit?.();
								return value;
							})(),
						location,
					);
					committed = true;
					activeTx = false;
					for (const observer of txObservers) observer.commit();
					// Only committed mutations notify. Idle worker scans and rollbacks do not.
					if (changes.get()?.count !== before)
						measureStoreStep("commit_listeners", notify, location);
					return result;
				} finally {
					if (!committed) {
						activeTx = false;
						for (const observer of txObservers) observer.rollback();
					}
				}
			}, options?.reserved);
		},
		maintenance: (operation) =>
			serialized(() => {
				const value = operation(w);
				if (isThenable(value)) {
					void Promise.resolve(value).catch(() => {});
					throw new Error("async_maintenance_callback");
				}
				return value;
			}),
		onCommit(listener) {
			if (closing) throw new Error("database_closing");
			const location = new Error();
			const observed = () =>
				measureStoreStep("commit_listener", listener, location);
			if (!listeners.has(listener)) listeners.set(listener, observed);
			return () => {
				listeners.delete(listener);
			};
		},
		onTransaction(observer) {
			if (closing) throw new Error("database_closing");
			txObservers.add(observer);
			return () => {
				txObservers.delete(observer);
			};
		},
		isWriter: (db) => activeTx && (db === txWriter || db === w),
		async close() {
			if (closing) return;
			closing = true;
			await tail;
			participant?.close();
			listeners.clear();
			txObservers.clear();
			r.close();
			w.close();
			flock(lockFd, LOCK_UN);
			closeSync(lockFd);
		},
	};
}
