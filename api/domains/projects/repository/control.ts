import type { Database } from "bun:sqlite";
import type { ProjectStore } from "../ports";
export function stopped(db: Database) {
	return (
		db
			.query<{ stopped: number }, []>(
				"SELECT stopped FROM project_change_control WHERE singleton=1",
			)
			.get()?.stopped !== 0
	);
}
export function ensureChanges(db: Database) {
	if (stopped(db)) throw new Error("project_changes_stopped");
}
export function changeControl(store: ProjectStore) {
	return {
		stopped: () => store.read(stopped),
		set: (value: boolean) =>
			store.write((db) => {
				db.run(
					"UPDATE project_change_control SET stopped=? WHERE singleton=1",
					[Number(value)],
				);
				if (value)
					db.run(
						"UPDATE project_plan_jobs SET status='interrupted' WHERE status IN ('queued','running')",
					);
			}),
	};
}
