import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";

export const actionBudgetMigration: Migration = {
	id: "goals/0006-action-budget",
	after: ["goals/0005-memory-position"],
	sql: `
 CREATE TABLE goals_action_runs(
 principal TEXT NOT NULL, run_key TEXT NOT NULL, started INTEGER NOT NULL, deadline INTEGER NOT NULL, cost_cap REAL NOT NULL,
 thoughts INTEGER NOT NULL DEFAULT 0 CHECK(thoughts BETWEEN 0 AND 4),
 paused_at INTEGER,
 PRIMARY KEY(principal,run_key)) WITHOUT ROWID;
 CREATE TABLE goals_action_reservations(
 principal TEXT NOT NULL, operation_id TEXT NOT NULL, run_key TEXT NOT NULL, basis TEXT NOT NULL, method_key TEXT NOT NULL,
 day TEXT NOT NULL, cost REAL NOT NULL CHECK(cost>=0), expires INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('reserved','sent','accepted','done','failed','cancelled','released')),
 receipt TEXT, PRIMARY KEY(principal,operation_id),
 FOREIGN KEY(principal,run_key) REFERENCES goals_action_runs(principal,run_key)) WITHOUT ROWID;
 CREATE INDEX goals_action_days ON goals_action_reservations(principal,day);
 CREATE INDEX goals_action_open ON goals_action_reservations(principal,state);
 CREATE INDEX goals_action_methods ON goals_action_reservations(principal,method_key);
`,
};
export const actionBudgetReadLimitMigration: Migration = {
	id: "goals/0007-action-budget-read-limit",
	after: ["goals/0006-action-budget"],
	sql: `ALTER TABLE goals_action_reservations ADD COLUMN read_only INTEGER NOT NULL DEFAULT 0;`,
};
export type ActionLimits = {
	timeZone: string;
	maxConcurrent: number;
	dailyLimit: number;
	readDailyLimit?: number;
	dailyCostLimit: number;
	runCostLimit: number;
	durationMs: number;
	maxDurationMs?: number;
};
export type ActionIdentity = { principal: string; operationId: string };
export type ActionRequest = ActionIdentity & {
	runKey: string;
	target: string;
	method: string;
	authority: string;
	evidence: string;
	cost: number;
	durationMs: number;
	readOnly?: boolean;
};
type Run = {
	started: number;
	deadline: number;
	costCap: number;
	thoughts: number;
	pausedAt: number | null;
};
export type ActionReservation = {
	runKey: string;
	basis: string;
	expires: number;
	state:
		| "reserved"
		| "sent"
		| "accepted"
		| "done"
		| "failed"
		| "released"
		| "cancelled";
	receipt: string | null;
	cost: number;
	day: string;
};
type Claim =
	| { status: "reserved" | "recover"; reservation: ActionReservation }
	| {
			status: "refused";
			reason:
				| "configuration"
				| "conflict"
				| "busy"
				| "daily"
				| "cost"
				| "deadline"
				| "review";
	  };
function writer(db: Database) {
	if (!db.inTransaction) throw Error("action_writer_required");
}
function dayOf(now: number, timeZone: string) {
	if (!timeZone) return null;
	try {
		return new Intl.DateTimeFormat("sv-SE", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		}).format(now);
	} catch {
		return null;
	}
}
const amount = (n: number) =>
	Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
const duration = (n: number) => Number.isSafeInteger(n) && n > 0;
const hash = (xs: unknown[]) => sha256Hex(JSON.stringify(xs));
export function actionBasis(r: ActionRequest) {
	return hash([
		r.runKey,
		r.target,
		r.method,
		r.authority,
		r.evidence,
		r.cost,
		r.durationMs,
	]);
}
export function actionReservation(
	db: Database,
	{ principal, operationId }: ActionIdentity,
) {
	return db
		.query<ActionReservation, string[]>(
			"SELECT run_key AS runKey,basis,expires,state,receipt,cost,day FROM goals_action_reservations WHERE principal=? AND operation_id=?",
		)
		.get(principal, operationId);
}
export function actionRun(db: Database, principal: string, runKey: string) {
	return db
		.query<Run, string[]>(
			"SELECT started,deadline,cost_cap AS costCap,thoughts,paused_at AS pausedAt FROM goals_action_runs WHERE principal=? AND run_key=?",
		)
		.get(principal, runKey);
}
function beginRun(
	db: Database,
	principal: string,
	key: string,
	limits: ActionLimits,
	now: number,
) {
	const maxDuration = limits.maxDurationMs ?? 90_000;
	db.query(
		"INSERT INTO goals_action_runs(principal,run_key,started,deadline,cost_cap) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
	).run(
		principal,
		key,
		now,
		now + Math.min(maxDuration, limits.durationMs),
		limits.runCostLimit,
	);
	return actionRun(db, principal, key)!;
}
/** Preserve only the unused portion of a planning turn that the user
 * interrupted. An ambiguous provider error, timeout or crash is never retried. */
export function pauseThoughtInTransaction(
	db: Database,
	principal: string,
	runKey: string,
	thoughts: number,
	at: number,
) {
	writer(db);
	if (!Number.isSafeInteger(at)) return false;
	return (
		db
			.query(
				`UPDATE goals_action_runs SET paused_at=?
 WHERE principal=? AND run_key=? AND thoughts=? AND thoughts<4 AND paused_at IS NULL
 AND started<=? AND deadline>? AND NOT EXISTS
 (SELECT 1 FROM goals_action_reservations a WHERE a.principal=goals_action_runs.principal AND a.run_key=goals_action_runs.run_key)`,
			)
			.run(at, principal, runKey, thoughts, at, at).changes === 1
	);
}
export function reserveThoughtInTransaction(
	db: Database,
	principal: string,
	runKey: string,
	limits: ActionLimits,
	now: number,
) {
	writer(db);
	if (
		!principal ||
		!runKey ||
		!duration(limits.durationMs) ||
		!amount(limits.runCostLimit) ||
		!Number.isSafeInteger(now)
	)
		return null;
	const run = beginRun(db, principal, runKey, limits, now);
	if (now < run.started || run.thoughts >= 4) return null;
	if (run.pausedAt !== null && now < run.pausedAt) return null;
	const deadline =
		run.pausedAt === null
			? run.deadline
			: now + Math.min(limits.durationMs, run.deadline - run.pausedAt);
	if (now >= deadline || !Number.isSafeInteger(deadline)) return null;
	db.query(
		"UPDATE goals_action_runs SET thoughts=thoughts+1, deadline=?, paused_at=NULL WHERE principal=? AND run_key=?",
	).run(deadline, principal, runKey);
	return { deadline, thoughts: run.thoughts + 1 };
}
export function pendingActions(db: Database, principal: string) {
	return db
		.query<{ n: number }, [string]>(
			"SELECT count(*) AS n FROM goals_action_reservations WHERE principal=? AND state IN ('reserved','sent','accepted')",
		)
		.get(principal)!.n;
}

/** Immutable quote and operation identity. The budget day belongs to the original reservation, including after a restart. */
export function reserveActionInTransaction(
	db: Database,
	r: ActionRequest,
	limits: ActionLimits,
	now: number,
): Claim {
	writer(db);
	const { principal, operationId, runKey, cost } = r;
	const day = dayOf(now, limits.timeZone);
	if (
		!day ||
		!Number.isSafeInteger(now) ||
		![
			principal,
			operationId,
			runKey,
			r.target,
			r.method,
			r.authority,
			r.evidence,
		].every((s) => s?.trim()) ||
		![cost, limits.dailyCostLimit, limits.runCostLimit].every(amount) ||
		![r.durationMs, limits.durationMs].every(duration) ||
		![limits.maxConcurrent, limits.dailyLimit].every(
			(n) => Number.isSafeInteger(n) && n >= 0,
		) ||
		(limits.readDailyLimit !== undefined &&
			!(
				Number.isSafeInteger(limits.readDailyLimit) &&
				limits.readDailyLimit >= 0
			))
	)
		return { status: "refused", reason: "configuration" };
	const basis = actionBasis(r);
	const previous = actionReservation(db, r);
	if (previous)
		return previous.basis === basis
			? { status: "recover", reservation: previous }
			: { status: "refused", reason: "conflict" };
	const method = hash([r.target, r.method, r.evidence]);
	const history = db
		.query<{ n: number; failed: number }, string[]>(
			"SELECT count(*) AS n, coalesce(sum(state='failed'),0) AS failed FROM goals_action_reservations WHERE principal=? AND method_key=? AND state!='released'",
		)
		.get(principal, method)!;
	if (history.n >= 3 || history.failed > 0)
		return { status: "refused", reason: "review" };
	if (pendingActions(db, principal) >= Math.min(1, limits.maxConcurrent))
		return { status: "refused", reason: "busy" };
	const daily = db
		.query<
			{ n: number; readN: number; writeN: number; cost: number },
			string[]
		>(
			"SELECT count(*) AS n,coalesce(sum(read_only=1),0) AS readN,coalesce(sum(read_only=0),0) AS writeN,coalesce(sum(cost),0) AS cost FROM goals_action_reservations WHERE principal=? AND day=? AND state!='released'",
		)
		.get(principal, day)!;
	if (limits.readDailyLimit !== undefined) {
		if (
			r.readOnly
				? daily.readN >= limits.readDailyLimit
				: daily.writeN >= limits.dailyLimit
		)
			return { status: "refused", reason: "daily" };
	} else if (daily.n >= limits.dailyLimit)
		return { status: "refused", reason: "daily" };
	const used = db
		.query<{ cost: number }, string[]>(
			"SELECT coalesce(sum(cost),0) AS cost FROM goals_action_reservations WHERE principal=? AND run_key=? AND state!='released'",
		)
		.get(principal, runKey)!.cost;
	const existing = actionRun(db, principal, runKey);
	if (
		cost + daily.cost > limits.dailyCostLimit ||
		cost + used > Math.min(limits.runCostLimit, existing?.costCap ?? Infinity)
	)
		return { status: "refused", reason: "cost" };
	const run = existing ?? beginRun(db, principal, runKey, limits, now);
	if (run.pausedAt !== null || now < run.started || now >= run.deadline)
		return { status: "refused", reason: "deadline" };
	const expires = Math.min(
		run.deadline,
		now + r.durationMs,
		now + limits.durationMs,
	);
	db.query(
		"INSERT INTO goals_action_reservations (principal,operation_id,run_key,basis,method_key,day,cost,expires,state,receipt,read_only) VALUES(?,?,?,?,?,?,?,?,'reserved',NULL,?)",
	).run(
		principal,
		operationId,
		runKey,
		basis,
		method,
		day,
		cost,
		expires,
		r.readOnly ? 1 : 0,
	);
	return { status: "reserved", reservation: actionReservation(db, r)! };
}

/** A lost acknowledgement cannot release a sent operation. Only an unissued reservation can be released. */
export function advanceActionInTransaction(
	db: Database,
	key: ActionIdentity,
	input:
		| { state: "sent"; basis: string; now: number }
		| { state: "released"; absent: true; senderStopped: true }
		| { state: "accepted" | "done" | "failed" | "cancelled"; receipt: string },
) {
	writer(db);
	const old = actionReservation(db, key);
	if (!old) return false;
	const { state } = input;
	if (state === "sent") {
		if (
			old.state !== "reserved" ||
			input.basis !== old.basis ||
			!Number.isSafeInteger(input.now) ||
			input.now >= old.expires
		)
			return false;
	} else if (state === "released") {
		if (old.state !== "reserved" || !input.absent || !input.senderStopped)
			return false;
	} else {
		if (!input.receipt.trim() || (old.receipt && old.receipt !== input.receipt))
			return false;
		if (old.state === state) return old.receipt === input.receipt;
		if (!["sent", "accepted"].includes(old.state)) return false;
	}
	db.query(
		"UPDATE goals_action_reservations SET state=?,receipt=? WHERE principal=? AND operation_id=?",
	).run(
		state,
		"receipt" in input ? input.receipt : null,
		key.principal,
		key.operationId,
	);
	return true;
}
