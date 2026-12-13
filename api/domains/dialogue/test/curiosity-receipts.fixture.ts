import type { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";

// Throw-away store for the mock owner. Deliberately outside the application's
// migrations, conversation work tables and normal test database template.
const schema = [
	`CREATE TABLE probe (
	operation_key TEXT PRIMARY KEY, principal TEXT NOT NULL, idle_id TEXT NOT NULL,
	question_id TEXT NOT NULL, input_version TEXT NOT NULL, source_id TEXT NOT NULL,
	unsent INTEGER NOT NULL DEFAULT 0,
	binding TEXT NOT NULL, cost REAL NOT NULL, receipt TEXT UNIQUE,
	status TEXT NOT NULL, result_ref TEXT, rejection TEXT, UNIQUE(principal, idle_id)
);
CREATE TABLE adopted_state (scope TEXT PRIMARY KEY, state TEXT NOT NULL)`,
];

type Request = {
	operationKey: string;
	questionId: string;
	inputVersion: string;
	sourceId: string;
	principal: string;
	idleId: string;
	binding: string;
	cost: number;
};

function record(db: Database, key: string) {
	return db
		.query(
			"SELECT binding, idle_id, receipt, status, result_ref, rejection, unsent FROM probe WHERE operation_key=?",
		)
		.get(key) as {
		binding: string;
		idle_id: string;
		receipt: string | null;
		status: string;
		result_ref: string | null;
		rejection: string | null;
		unsent: number;
	} | null;
}

// Includes uncertain sends, even before an owner can return a receipt.
// Exclude just this operation when rechecking an existing reservation.
function withinBudget(db: Database, req: Request, budget: number) {
	const used = db
		.query<{ total: number }, [string, string]>(
			"SELECT coalesce(sum(cost),0) AS total FROM probe WHERE principal=? AND operation_key<>?",
		)
		.get(req.principal, req.operationKey)!;
	return used.total + req.cost <= budget;
}

export function openCuriosityFixture() {
	const dir = mkdtempSync(join(tmpdir(), "curiosity-"));
	const open = () => openStore(join(dir, "fixture.sqlite"), schema);
	let store = open();
	return {
		// Shared by hosts using this owner, including during a store reopen.
		inFlight: new Set<string>(),
		withinBudget,
		get store() {
			return store;
		},
		status(key: string) {
			return store.read((db) => record(db, key));
		},
		...receiptTransactions(),
		cost() {
			return store.read(
				(db) =>
					(
						db
							.query(
								"SELECT coalesce(sum(cost),0) AS cost FROM probe WHERE receipt IS NOT NULL",
							)
							.get() as { cost: number }
					).cost,
			);
		},
		async reopen() {
			await store.close();
			store = open();
		},
		async close() {
			try {
				await store.close();
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	};
}
export function installCuriosityFixture(db: Database) {
	for (const sql of schema) db.exec(sql);
	return { withinBudget, ...receiptTransactions() };
}
function receiptTransactions() {
	return {
		previous(db: Database, scope: string): string | undefined {
			return db
				.query<{ state: string }, [string]>(
					"SELECT state FROM adopted_state WHERE scope=?",
				)
				.get(scope)?.state;
		},
		save(db: Database, scope: string, state: unknown) {
			db.query(
				`INSERT INTO adopted_state(scope, state) VALUES (?, ?)
				 ON CONFLICT(scope) DO UPDATE SET state=excluded.state
				 WHERE adopted_state.state<>excluded.state`,
			).run(scope, JSON.stringify(state));
		},
		reserve(db: Database, req: Request, budget: number) {
			const { operationKey, principal, idleId, binding, cost } = req;
			const identity = [
				principal,
				req.questionId,
				req.inputVersion,
				req.sourceId,
			] as const;
			const previous = record(db, operationKey);
			if (previous && !previous.unsent) {
				if (previous.status !== "reserved")
					return { status: "blocked", reason: "closed" } as const;
				if (previous.binding !== binding || previous.idle_id !== idleId)
					return { status: "blocked", reason: "stale" } as const;
			}
			if (!withinBudget(db, req, budget))
				return { status: "blocked", reason: "budget" } as const;
			if (previous && !previous.unsent)
				return { status: "recover", receiptId: previous.receipt } as const;
			// An interrupted send can exist at the owner even without a local
			// receipt. A method rename must not authorize the very same lookup.
			const uncertain = db
				.query(
					`SELECT 1 FROM probe WHERE principal=? AND question_id=?
				AND input_version=? AND source_id=? AND unsent=0
				AND status IN ('reserved','discarded') LIMIT 1`,
				)
				.get(...identity);
			if (uncertain)
				return { status: "blocked", reason: "receipt_unknown" } as const;
			if (previous?.unsent) {
				const claim = db
					.query(
						`UPDATE OR IGNORE probe SET binding=?, idle_id=?, cost=?, status='reserved', unsent=0
					WHERE operation_key=? AND principal=? AND question_id=? AND input_version=?
					AND source_id=? AND idle_id<>? AND unsent=1 AND receipt IS NULL`,
					)
					.run(binding, idleId, cost, operationKey, ...identity, idleId);
				return claim.changes === 1
					? ({ status: "reserved", receiptId: null } as const)
					: ({ status: "blocked", reason: "idle_used" } as const);
			}
			const inserted = db
				.query(
					`INSERT INTO probe (operation_key,principal,question_id,input_version,source_id,idle_id,binding,cost,status)
				VALUES (?,?,?,?,?,?,?,?,'reserved') ON CONFLICT (principal,idle_id) DO NOTHING`,
				)
				.run(operationKey, ...identity, idleId, binding, cost);
			return inserted.changes === 1
				? ({ status: "reserved", receiptId: null } as const)
				: ({ status: "blocked", reason: "idle_used" } as const);
		},
		discard(db: Database, req: Request, unsent = false) {
			db.query(
				`UPDATE probe SET status='discarded', unsent=(?1 AND receipt IS NULL),
				cost=CASE WHEN ?1 AND receipt IS NULL THEN 0 ELSE cost END
				WHERE operation_key=? AND binding=? AND status='reserved'`,
			).run(Number(unsent), req.operationKey, req.binding);
		},
		remember(db: Database, req: Request, receipt: string) {
			return (
				db
					.query(
						`UPDATE probe SET receipt=? WHERE operation_key=? AND binding=?
				AND status='reserved' AND (receipt IS NULL OR receipt=?)`,
					)
					.run(receipt, req.operationKey, req.binding, receipt).changes === 1
			);
		},
		finish(
			db: Database,
			req: Request,
			receipt: string,
			result: { ref: string } | { reason: string },
		) {
			return (
				db
					.query(
						`UPDATE probe SET status=?, result_ref=?, rejection=? WHERE operation_key=?
				AND binding=? AND receipt=? AND status='reserved'`,
					)
					.run(
						"ref" in result ? "adopted" : "rejected",
						"ref" in result ? result.ref : null,
						"reason" in result ? result.reason : null,
						req.operationKey,
						req.binding,
						receipt,
					).changes === 1
			);
		},
	};
}
