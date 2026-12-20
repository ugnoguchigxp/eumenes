import type { Database } from "bun:sqlite";
import { MAX_FAILURES, type StepId } from "../contracts";

export const localHoldMigration = `
CREATE TABLE steward_local_hold (
 conversation_id TEXT NOT NULL, step TEXT NOT NULL, input_key TEXT NOT NULL,
 failures INTEGER NOT NULL, reason TEXT NOT NULL,
 PRIMARY KEY (conversation_id,step)
) WITHOUT ROWID;
`;

export const localHoldItemMigration = `
CREATE TABLE steward_local_hold_item (
 conversation_id TEXT NOT NULL,
 step TEXT NOT NULL,
 target_key TEXT NOT NULL,
 route_key TEXT NOT NULL,
 failures INTEGER NOT NULL,
 reason TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY (conversation_id, step, target_key)
) WITHOUT ROWID;
`;

export const localBatchLimitMigration = `
CREATE TABLE steward_local_batch_limit (
 conversation_id TEXT NOT NULL, step TEXT NOT NULL, route_key TEXT NOT NULL,
 limit_items INTEGER NOT NULL CHECK (limit_items > 0),
 PRIMARY KEY (conversation_id, step, route_key)
) WITHOUT ROWID;
`;

export function localBatchLimit(
	db: Database,
	route: string,
	step: StepId,
	id: string,
) {
	const row = db
		.query(
			"SELECT limit_items AS size FROM steward_local_batch_limit WHERE conversation_id=? AND step=? AND route_key=?",
		)
		.get(id, step, route) as { size: number } | null;
	return row?.size;
}

export function shrinkLocalBatch(
	db: Database,
	route: string,
	step: StepId,
	id: string,
	size: number,
) {
	if (size <= 1) return false;
	db.query(
		`INSERT INTO steward_local_batch_limit VALUES (?,?,?,?)
	ON CONFLICT (conversation_id,step,route_key) DO UPDATE SET limit_items=min(limit_items,excluded.limit_items)`,
	).run(id, step, route, Math.floor(size / 2));
	return true;
}

export function legacyLocalHoldReason(
	db: Database,
	id: string,
	step: StepId,
	input: string,
) {
	const row = db
		.query(
			`SELECT reason FROM steward_local_hold WHERE conversation_id=? AND step=? AND input_key=? AND failures>=?`,
		)
		.get(id, step, input, MAX_FAILURES) as { reason: string } | null;
	return row?.reason;
}

export function clearLocalFailure(db: Database, id: string, step: StepId) {
	db.query(
		"DELETE FROM steward_local_hold WHERE conversation_id=? AND step=?",
	).run(id, step);
}

const failureLimit = `CASE WHEN step='review-memory' AND reason GLOB 'review_generation_*' THEN 2 ELSE ? END`;
export function isLocalTargetHeld(
	db: Database,
	conversationId: string,
	step: StepId,
	routeKey: string,
	targetKey: string,
): boolean {
	return (
		db
			.query(
				`SELECT 1 FROM steward_local_hold_item
	WHERE conversation_id=? AND step=? AND target_key=? AND route_key=? AND failures>=${failureLimit}`,
			)
			.get(conversationId, step, targetKey, routeKey, MAX_FAILURES) !== null
	);
}

export function heldLocalTargets(
	db: Database,
	conversationId: string,
	step: StepId,
	routeKey: string,
): Set<string> {
	const rows = db
		.query(
			`SELECT target_key AS targetKey FROM steward_local_hold_item
	WHERE conversation_id=? AND step=? AND route_key=? AND failures>=${failureLimit}`,
		)
		.all(conversationId, step, routeKey, MAX_FAILURES) as Array<{
		targetKey: string;
	}>;
	return new Set(rows.map((row) => row.targetKey));
}

export function recordLocalTargetFailure(
	db: Database,
	input: {
		conversationId: string;
		step: StepId;
		targetKey: string;
		routeKey: string;
		reason: string;
		block: boolean;
		now: string;
	},
) {
	const initial = input.block ? MAX_FAILURES : 1;
	db.query(
		`INSERT INTO steward_local_hold_item
	(conversation_id, step, target_key, route_key, failures, reason, updated_at)
	VALUES (?,?,?,?,?,?,?)
	ON CONFLICT (conversation_id, step, target_key) DO UPDATE SET
	 failures=CASE WHEN excluded.failures>=? OR route_key<>excluded.route_key OR (excluded.step='review-memory' AND (reason GLOB 'review_generation_*')<>(excluded.reason GLOB 'review_generation_*'))
	   THEN excluded.failures ELSE failures+1 END,
	 route_key=excluded.route_key,
	 reason=excluded.reason,
	 updated_at=excluded.updated_at`,
	).run(
		input.conversationId,
		input.step,
		input.targetKey,
		input.routeKey,
		initial,
		input.reason,
		input.now,
		MAX_FAILURES,
	);
}

export function clearLocalTargetFailures(
	db: Database,
	conversationId: string,
	step: StepId,
	targetKeys: readonly string[] = [],
) {
	if (targetKeys.length === 0) return;
	for (let i = 0; i < targetKeys.length; i += 200) {
		const chunk = targetKeys.slice(i, i + 200);
		const marks = chunk.map(() => "?").join(",");
		db.query(
			`DELETE FROM steward_local_hold_item WHERE conversation_id=? AND step=? AND target_key IN (${marks})`,
		).run(conversationId, step, ...chunk);
	}
}

export type LocalHoldSummary = {
	step: "curate-world" | "review-world" | "curate-topics" | "review-memory";
	count: number;
	reason: string;
	oldestAt: string | null;
};

export function summarizeLocalHolds(
	db: Database,
	active: ReadonlyArray<{
		step: LocalHoldSummary["step"];
		routeKey: string;
		conversationId?: string;
	}>,
): LocalHoldSummary[] {
	return active.flatMap(({ step, routeKey, conversationId }) => {
		const id = conversationId ?? null;
		const rows = db
			.query(
				`SELECT reason, count(*) AS count, min(updated_at) AS oldestAt
			FROM steward_local_hold_item
			WHERE step=? AND route_key=? AND (? IS NULL OR conversation_id=?) AND failures>=${failureLimit}
			GROUP BY reason ORDER BY oldestAt, reason`,
			)
			.all(step, routeKey, id, id, MAX_FAILURES) as Array<
			Omit<LocalHoldSummary, "step">
		>;
		return rows.map((row) => ({ step, ...row }));
	});
}
