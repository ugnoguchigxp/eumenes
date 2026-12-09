import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";

/**
 * Which specialist turns ended with a question to the user (spec specialist-over-asking-improvement 2026-12-09
 * §6.1): the next turn of the session reads it to tell an answer from a new request.
 */
export const specialistAskedMigration: Migration = {
	id: "dialogue/0061-specialist-asked",
	after: ["dialogue/0001-init"],
	sql: "ALTER TABLE dialogue_runs ADD COLUMN specialist_asked INTEGER;",
};

export function markSpecialistAsked(db: Database, runId: string) {
	db.query("UPDATE dialogue_runs SET specialist_asked=1 WHERE id=?").run(runId);
}

/** Whether the session's last completed turn before `runId` ended with a question. */
export function askedBeforeRun(
	db: Database,
	sessionId: string,
	runId: string,
): boolean {
	const row = db
		.query<{ specialist_asked: number | null }, [string, string]>(
			`SELECT specialist_asked FROM dialogue_runs
			 WHERE specialist_session_id = ? AND status = 'completed'
			   AND seq < (SELECT seq FROM dialogue_runs WHERE id = ?)
			 ORDER BY seq DESC LIMIT 1`,
		)
		.get(sessionId, runId);
	return row?.specialist_asked === 1;
}
