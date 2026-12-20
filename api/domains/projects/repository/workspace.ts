import type { Database } from "bun:sqlite";

export type ProjectLock = {
	workspaceRef: string;
	ownerRef: string;
	epoch: string;
	state: "held" | "releasing" | "unknown";
};

export const workspaceLocks = {
	read(db: Database, workspace: string) {
		return db
			.query<ProjectLock, [string]>(
				"SELECT workspace_ref AS workspaceRef,owner_ref AS ownerRef,epoch,state FROM project_workspace_guards WHERE workspace_ref=?",
			)
			.get(workspace);
	},
	reserve(db: Database, guard: ProjectLock) {
		const current = workspaceLocks.read(db, guard.workspaceRef);
		if (current)
			return (
				current.ownerRef === guard.ownerRef &&
				current.epoch === guard.epoch &&
				current.state === "held"
			);
		db.run(
			"INSERT INTO project_workspace_guards(workspace_ref,owner_ref,epoch,state) VALUES(?,?,?,?)",
			[guard.workspaceRef, guard.ownerRef, guard.epoch, guard.state],
		);
		return true;
	},
	unknown(db: Database, guard: ProjectLock) {
		db.run(
			"UPDATE project_workspace_guards SET state='unknown' WHERE workspace_ref=? AND owner_ref=? AND epoch=?",
			[guard.workspaceRef, guard.ownerRef, guard.epoch],
		);
	},
	/** Called after the runner proved it stopped, or before it could start. */
	release(db: Database, guard: ProjectLock) {
		db.run(
			"DELETE FROM project_workspace_guards WHERE workspace_ref=? AND owner_ref=? AND epoch=?",
			[guard.workspaceRef, guard.ownerRef, guard.epoch],
		);
		const left = workspaceLocks.read(db, guard.workspaceRef);
		return (
			!left || left.ownerRef !== guard.ownerRef || left.epoch !== guard.epoch
		);
	},
};
