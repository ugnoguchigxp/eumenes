import type { Database } from "bun:sqlite";

/**
 * Observes writer transaction boundaries and SQLite SAVEPOINT / RELEASE / ROLLBACK TO
 * so an in-memory ledger can stage, commit, and roll back atomically with SQLite.
 */
export interface TransactionObserver {
	begin(): void;
	savepoint(name: string): void;
	release(name: string): void;
	rollbackTo(name: string): void;
	/** Last synchronous step before SQLite commits. Throwing rolls the transaction back. */
	beforeCommit?(): void;
	commit(): void;
	rollback(): void;
}

const SAVEPOINT_HINT = /savepoint|release|rollback/i;
const SAVEPOINT_RE = /^SAVEPOINT\s+(?:["`[]?)([a-zA-Z0-9_]+)(?:["`\]]?)$/i;
const RELEASE_RE =
	/^RELEASE\s+(?:SAVEPOINT\s+)?(?:["`[]?)([a-zA-Z0-9_]+)(?:["`\]]?)$/i;
const ROLLBACK_TO_RE =
	/^ROLLBACK\s+(?:TRANSACTION\s+)?TO\s+(?:SAVEPOINT\s+)?(?:["`[]?)([a-zA-Z0-9_]+)(?:["`\]]?)$/i;

function notifySavepointSql(
	sql: string,
	observers: ReadonlySet<TransactionObserver>,
) {
	if (observers.size === 0 || !SAVEPOINT_HINT.test(sql)) return;
	for (const raw of sql.split(";")) {
		const stmt = raw.trim();
		if (!stmt) continue;
		let match = SAVEPOINT_RE.exec(stmt);
		if (match) {
			const name = match[1]!.toLowerCase();
			for (const observer of observers) observer.savepoint(name);
			continue;
		}
		match = RELEASE_RE.exec(stmt);
		if (match) {
			const name = match[1]!.toLowerCase();
			for (const observer of observers) observer.release(name);
			continue;
		}
		match = ROLLBACK_TO_RE.exec(stmt);
		if (match) {
			const name = match[1]!.toLowerCase();
			for (const observer of observers) observer.rollbackTo(name);
		}
	}
}

/**
 * Wraps the single writer `Database` inside `store.write()` so SAVEPOINT / RELEASE /
 * ROLLBACK TO and nested `db.transaction()` calls notify registered observers after
 * SQLite executes them.
 */
export function createTransactionWriter(
	target: Database,
	observers: ReadonlySet<TransactionObserver>,
): Database {
	let nestedSeq = 0;
	const exec = (sql: string) => {
		const res = target.exec(sql);
		notifySavepointSql(sql, observers);
		return res;
	};
	const run: Database["run"] = (...args) => {
		const res = target.run(...args);
		if (typeof args[0] === "string") notifySavepointSql(args[0], observers);
		return res;
	};
	const transaction: Database["transaction"] = <Args extends unknown[], Result>(
		fn: (...args: Args) => Result,
	) => {
		const wrapped = (...args: Args) => {
			if (observers.size === 0) return fn(...args);
			const name = `__nested_tx_${++nestedSeq}`;
			for (const observer of observers) observer.savepoint(name);
			try {
				const out = fn(...args);
				for (const observer of observers) observer.release(name);
				return out;
			} catch (error) {
				for (const observer of observers) {
					observer.rollbackTo(name);
					observer.release(name);
				}
				throw error;
			}
		};
		return target.transaction(wrapped);
	};
	return new Proxy(target, {
		get(t, prop) {
			if (prop === "exec") return exec;
			if (prop === "run") return run;
			if (prop === "transaction") return transaction;
			const value = Reflect.get(t, prop, t);
			return typeof value === "function" ? value.bind(t) : value;
		},
	});
}
