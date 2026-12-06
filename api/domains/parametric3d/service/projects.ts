import type { Database } from "bun:sqlite";
import { fail, limits, type FormaInspect } from "../contracts";
import {
	deleteProject,
	getProject,
	insertProject,
	listProjects,
	updateProject,
	updateWork,
	worksOfProject,
} from "../repository";
import {
	accept,
	digestOf,
	dirtyOf,
	loadWork,
	parseJson,
	replayOf,
	requireUi,
	scope,
	type Caller,
	type Outcome,
	type RejectedDraft,
} from "./shared";

export function saveInTransaction(
	db: Database,
	caller: Caller,
	input: { workRef: string; expectedRevision: number },
	requestId: string,
): Outcome {
	requireUi(caller);
	const digest = digestOf("save", input);
	const replay = replayOf(db, requestId, digest);
	if (replay) return replay;
	const row = loadWork(db, input.workRef);
	if (row.busy_run_id !== null) return fail("generation_in_progress");
	if (row.draft_revision !== input.expectedRevision)
		return fail("revision_conflict");
	if (!row.script.trim()) return fail("nothing_to_save");
	const saved = row.project_id ? getProject(db, row.project_id) : null;
	if (row.project_id && !saved) return fail("save_conflict");
	const savedRevision = saved?.saved_revision ?? 0;
	if (row.project_id && row.base_saved_revision !== savedRevision)
		return fail("save_conflict");
	const now = Date.now();
	const title = row.title.trim() || "無題の3Dモデル";
	const id = saved?.id ?? crypto.randomUUID();
	if (saved)
		updateProject(db, {
			id,
			title,
			script: row.script,
			inspect_json: row.inspect_json,
			updated_at: now,
		});
	else
		insertProject(db, {
			id,
			scope,
			title,
			script: row.script,
			inspect_json: row.inspect_json,
			created_at: now,
		});
	updateWork(
		db,
		row.id,
		{
			project_id: id,
			base_saved_revision: savedRevision + 1,
			title,
			draft_revision: row.draft_revision + 1,
		},
		now,
	);
	return accept(db, requestId, digest, {
		projectId: id,
		state: "saved",
		workRef: row.id,
		revision: row.draft_revision + 1,
		savedRevision: savedRevision + 1,
		title,
	});
}

export function deleteInTransaction(
	db: Database,
	caller: Caller,
	input: { projectId: string; expectedSavedRevision: number },
	requestId: string,
): Outcome {
	requireUi(caller);
	const digest = digestOf("delete", input);
	const replay = replayOf(db, requestId, digest);
	if (replay) return replay;
	const saved = getProject(db, input.projectId);
	if (!saved || saved.scope !== scope) return fail("target_not_found");
	if (saved.saved_revision !== input.expectedSavedRevision)
		return fail("revision_conflict");
	if (worksOfProject(db, saved.id) > 0) return fail("project_in_use");
	deleteProject(db, saved.id);
	return accept(db, requestId, digest, {
		projectId: saved.id,
		state: "deleted",
		savedRevision: saved.saved_revision,
		title: saved.title,
	});
}

export function renameInTransaction(
	db: Database,
	caller: Caller,
	input: { projectId: string; expectedSavedRevision: number; title: string },
	requestId: string,
): Outcome {
	requireUi(caller);
	const digest = digestOf("rename", input);
	const replay = replayOf(db, requestId, digest);
	if (replay) return replay;
	const saved = getProject(db, input.projectId);
	if (!saved || saved.scope !== scope) return fail("target_not_found");
	if (saved.saved_revision !== input.expectedSavedRevision)
		return fail("revision_conflict");
	const title = input.title.trim().slice(0, limits.titleLength);
	if (!title) return fail("title_required");
	updateProject(db, {
		id: saved.id,
		title,
		script: saved.script,
		inspect_json: saved.inspect_json,
		updated_at: Date.now(),
	});
	// Works built on this project follow the rename, or their next save would
	// always fail the saved-revision check with no way to recover.
	db.query(
		"UPDATE parametric3d_works SET base_saved_revision=base_saved_revision+1, title=? WHERE project_id=?",
	).run(title, saved.id);
	return accept(db, requestId, digest, {
		projectId: saved.id,
		state: "renamed",
		savedRevision: saved.saved_revision + 1,
		title,
	});
}

/** The screen's source: the live work, the viewed saved project, and the history. */
export function studioInTransaction(
	db: Database,
	viewingId: string | undefined,
	available: boolean,
	current: import("../repository").WorkRow | null,
) {
	const found = viewingId ? getProject(db, viewingId) : null;
	const viewing = found?.scope === scope ? found : null;
	return {
		kind: "parametric3d" as const,
		available,
		work: current
			? {
					workRef: current.id,
					title: current.title,
					revision: current.draft_revision,
					savedRef: current.project_id,
					savedRevision: current.base_saved_revision,
					dirty: dirtyOf(db, current),
					busy: current.busy_run_id !== null,
					script: current.script,
					inspect: parseJson<FormaInspect>(current.inspect_json),
					rejected: parseJson<RejectedDraft>(current.rejected_json),
				}
			: null,
		viewing: viewing
			? {
					id: viewing.id,
					title: viewing.title,
					savedRevision: viewing.saved_revision,
					script: viewing.script,
					inspect: parseJson<FormaInspect>(viewing.inspect_json),
				}
			: null,
		history: listProjects(db, scope, limits.history).map((project) => ({
			id: project.id,
			title: project.title,
			updatedAt: project.updated_at,
		})),
	};
}
