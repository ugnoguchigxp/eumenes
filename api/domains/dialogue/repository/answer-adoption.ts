import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { AnswerAdoption } from "../../inference";

const adoptionSchema = z.object({
	requestId: z.string().min(1),
	attemptId: z.string().min(1).nullable(),
	connectionId: z.string().min(1).nullable(),
});

export function parseAnswerAdoption(
	value: string | null,
): AnswerAdoption | null {
	if (value === null) return null;
	try {
		return adoptionSchema.safeParse(JSON.parse(value)).data ?? null;
	} catch {
		return null;
	}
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
