import type { Database } from "bun:sqlite";
import { MAX_FAILURES, type StepId } from "../contracts";

export const localHoldMigration = `
CREATE TABLE steward_local_hold (
 conversation_id TEXT NOT NULL, step TEXT NOT NULL, input_key TEXT NOT NULL,
 failures INTEGER NOT NULL, reason TEXT NOT NULL,
 PRIMARY KEY (conversation_id,step)
) WITHOUT ROWID;
`;

export function localHold(
	db: Database,
	id: string,
	step: StepId,
	input: string,
) {
	return (
		db
			.query(
				`SELECT 1 FROM steward_local_hold WHERE conversation_id=?
	AND step=? AND input_key=? AND failures>=?`,
			)
			.get(id, step, input, MAX_FAILURES) !== null
	);
}

export function recordLocalFailure(
	db: Database,
	id: string,
	step: StepId,
	input: string,
	reason: string,
	block: boolean,
) {
	db.query(
		`INSERT INTO steward_local_hold VALUES (?,?,?,?,?)
	ON CONFLICT (conversation_id,step) DO UPDATE SET
	 failures=CASE WHEN excluded.failures>=? OR input_key<>excluded.input_key
	   THEN excluded.failures ELSE failures+1 END,
	 input_key=excluded.input_key, reason=excluded.reason`,
	).run(id, step, input, block ? MAX_FAILURES : 1, reason, MAX_FAILURES);
}

export function clearLocalFailure(db: Database, id: string, step: StepId) {
	db.query(
		"DELETE FROM steward_local_hold WHERE conversation_id=? AND step=?",
	).run(id, step);
}
