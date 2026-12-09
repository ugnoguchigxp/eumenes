import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { AnswerAdoption } from "../../inference";

export const specialistAdoptionMigration: Migration = {
	id: "dialogue/0060-specialist-adoption",
	after: ["dialogue/0050-text-answer-adoption"],
	sql: "ALTER TABLE dialogue_runs ADD COLUMN specialist_adoption TEXT;",
};

/** Handoffs may reuse the same run, so each proof belongs to a particular settled revision. */
export function specialistAdoption(
	db: Database,
	runId: string,
	turnRevision: number,
	requestId: string,
): AnswerAdoption | null {
	const row = db
		.query<{ specialist_adoption: string | null }, [string]>(
			"SELECT specialist_adoption FROM dialogue_runs WHERE id=?",
		)
		.get(runId);
	if (!row?.specialist_adoption) return null;
	const { revision, results } = JSON.parse(row.specialist_adoption) as {
		revision: number;
		results: AnswerAdoption[];
	};
	return revision === turnRevision
		? (results.find((result) => result.requestId === requestId) ?? null)
		: null;
}

export function saveSpecialistAdoption(
	db: Database,
	runId: string,
	revision: number,
	results: AnswerAdoption[],
) {
	if (!results.length) return;
	const saved = db
		.query(
			"UPDATE dialogue_runs SET specialist_adoption=? WHERE id=? AND revision=? AND status IN ('queued','completed')",
		)
		.run(JSON.stringify({ revision, results }), runId, revision + 1);
	if (saved.changes !== 1) throw new Error("specialist_session_changed");
}

/** The run's existing fence and the proof written by the terminal update. */
export function answerRun(db: Database, runId: string) {
	return db
		.query<
			{
				status: string;
				revision: number;
				job_id: string | null;
				answer_adoption: string | null;
			},
			[string]
		>(
			"SELECT status, revision, job_id, answer_adoption FROM dialogue_runs WHERE id=?",
		)
		.get(runId);
}
