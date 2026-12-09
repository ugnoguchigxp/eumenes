import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type {
	BaselineAnswer,
	EvaluationPlan,
	EvaluationRating,
	InterviewRating,
} from "../contracts/evaluation";

export const evaluationMigration: Migration = {
	id: "person-model/0003-evaluations",
	after: ["person-model/0002-replays"],
	sql: `
CREATE TABLE person_model_evaluations (
 model_id TEXT PRIMARY KEY REFERENCES person_models(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 payload TEXT NOT NULL
);
`,
};

export type Trial = {
	id: string;
	caseId: string;
	replayId: string;
	method: "tree" | "excerpts";
	clues: string[];
	closed: boolean;
	rating?: EvaluationRating;
	grounded?: boolean;
};
export type Evaluation = {
	modelId: string;
	revision: number;
	plan: EvaluationPlan;
	method: "fixed" | "adaptive";
	state:
		"collect" | "baseline" | "review" | "run" | "score" | "audit" | "complete";
	draftRevision: number | null;
	version: number | null;
	interview: InterviewRating | null;
	rounds: number | null;
	baselines: Record<string, BaselineAnswer>;
	changedPairs: string[];
	trials: Trial[];
};
export function evaluationOf(db: Database, modelId: string): Evaluation | null {
	const row = db
		.query<{ payload: string }, [string]>(
			"SELECT payload FROM person_model_evaluations WHERE model_id=?",
		)
		.get(modelId);
	return row ? JSON.parse(row.payload) : null;
}
export function saveEvaluation(db: Database, evaluation: Evaluation) {
	db.query(
		`INSERT INTO person_model_evaluations (model_id, revision, payload) VALUES (?, ?, ?)
		ON CONFLICT(model_id) DO UPDATE SET revision=excluded.revision, payload=excluded.payload`,
	).run(evaluation.modelId, evaluation.revision, JSON.stringify(evaluation));
}
