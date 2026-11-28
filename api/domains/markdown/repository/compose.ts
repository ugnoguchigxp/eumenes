import type { Database } from "bun:sqlite";
import type {
	ComposeDraft,
	ComposeRequest,
	ComposeResponse,
} from "../contracts/compose";

export type Composition = ComposeRequest & {
	id: string;
	revision: number;
	jobId: string | null;
	state: "active" | "waiting_user" | "saving" | "failed" | "cancelled";
	question: { id: string; prompt: string } | null;
	answer: ComposeResponse | null;
	draft: ComposeDraft | null;
	adopted: boolean;
	code: string | null;
};

export function composition(db: Database, id: string): Composition | null {
	const row = db
		.query("SELECT data_json FROM markdown_compositions WHERE id=?")
		.get(id) as { data_json: string } | null;
	return row ? JSON.parse(row.data_json) : null;
}

export function saveComposition(db: Database, work: Composition) {
	const previous = work.revision;
	work.revision++;
	const updated = db
		.query(
			"UPDATE markdown_compositions SET revision=?,job_id=?,state=?,data_json=? WHERE id=? AND revision=?",
		)
		.run(
			work.revision,
			work.jobId,
			work.state,
			JSON.stringify(work),
			work.id,
			previous,
		);
	if (updated.changes !== 1) throw new Error("execution_revision_conflict");
}

export function insertComposition(db: Database, work: Composition) {
	db.query(
		"INSERT INTO markdown_compositions(id,conversation_id,revision,deadline,job_id,state,data_json) VALUES (?,?,?,?,?,?,?)",
	).run(
		work.id,
		work.source.conversationId,
		work.revision,
		work.deadline,
		work.jobId,
		work.state,
		JSON.stringify(work),
	);
}

export function forgetComposition(db: Database, id: string) {
	db.query("DELETE FROM markdown_compositions WHERE id=?").run(id);
}
