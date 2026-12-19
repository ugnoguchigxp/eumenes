import type { Database } from "bun:sqlite";
import type { QueueService } from "../../queue";
import { byId } from "../repository";

/** Cancels any queued job tied to a historical `web_research_runs` row and deletes the row inside the caller's transaction. */
export function forgetWebResearchRunInTransaction(
	db: Database,
	queue: Pick<QueueService, "cancelInTransaction">,
	id: string,
): string[] {
	const run = byId(db, id);
	if (!run) return [];
	queue.cancelInTransaction(db, run.job_id, "source_forgotten");
	db.query("DELETE FROM web_research_runs WHERE id=?").run(id);
	return [run.job_id];
}
