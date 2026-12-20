import type { Database } from "bun:sqlite";
import type { SqliteStore } from "./index";
import type { TransactionObserver } from "./tx-hooks";

/** The second file has its own writer. Only synchronous operations on the
 * owner's current transaction can enlist it. No work runs between commits. */
export interface ParticipantJournal {
	start(db: Database): void;
	prepare(owner: Database, db: Database): boolean;
	finish(db: Database, committed: boolean): void;
}
export interface Participant {
	writer(owner: Database): Database;
	current(owner: Database): Database | undefined;
	close(): void;
}

function savepoint(name: string) {
	if (!/^[a-zA-Z0-9_]+$/.test(name)) throw Error("invalid_savepoint");
	return '"pair_' + name + '"';
}

export function connectParticipant(
	owner: SqliteStore,
	writer: Database,
	journal: ParticipantJournal,
	ready: () => void,
	notify: () => void,
	block: () => void,
): Participant {
	if (!owner.onTransaction || !owner.isWriter)
		throw Error("transaction_owner_required");
	const points: string[] = [];
	let parent: Database | undefined;
	let prepared = false;
	let closed = false;
	function pointIndex(name: string) {
		const index = points.lastIndexOf(name);
		if (index < 0) throw Error("untracked_savepoint");
		return index;
	}
	function settle(committed: boolean) {
		const publish = prepared && committed;
		try {
			if (parent) {
				if (writer.inTransaction) writer.exec("ROLLBACK");
				if (prepared) journal.finish(writer, committed);
			}
		} catch (error) {
			// Don't allow a later transaction to obscure the durable decision.
			block();
			throw error;
		} finally {
			parent = undefined;
			prepared = false;
			points.length = 0;
		}
		if (publish) notify();
	}
	const observer: TransactionObserver = {
		begin() {
			points.length = 0;
		},
		savepoint(name) {
			points.push(name);
			if (parent) writer.exec("SAVEPOINT " + savepoint(name));
		},
		release(name) {
			if (parent) writer.exec("RELEASE " + savepoint(name));
			points.length = pointIndex(name);
		},
		rollbackTo(name) {
			if (parent) writer.exec("ROLLBACK TO " + savepoint(name));
			points.length = pointIndex(name) + 1;
		},
		beforeCommit() {
			if (!parent) return;
			const changed = journal.prepare(parent, writer);
			writer.exec(changed ? "COMMIT" : "ROLLBACK");
			prepared = changed;
		},
		commit: () => settle(true),
		rollback: () => settle(false),
	};
	const disconnect = owner.onTransaction(observer);
	return {
		writer(db) {
			if (closed || !owner.isWriter?.(db) || (parent && parent !== db))
				throw Error("transaction_owner_required");
			if (!parent) {
				ready();
				writer.exec("BEGIN IMMEDIATE");
				parent = db;
				journal.start(writer);
				for (const name of points) writer.exec("SAVEPOINT " + savepoint(name));
			}
			return writer;
		},
		current: (db) => (parent === db ? writer : undefined),
		close() {
			if (parent) throw Error("transaction_still_active");
			closed = true;
			disconnect();
		},
	};
}
