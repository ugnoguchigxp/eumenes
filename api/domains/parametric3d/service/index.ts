import type { Database } from "bun:sqlite";
import {
	fail,
	limits,
	type FormaExecutor,
	type FormaInspect,
} from "../contracts";
import {
	bumpRevision,
	deleteWork,
	getProject,
	getVersion,
	insertWork,
	latestVersion,
	listProjects,
	receipt,
	revision,
	updateWork,
	work,
	workBySession,
	type WorkRow,
} from "../repository";
import { checkFormaScript, stripInspectBlock } from "./forma";
import { tiltInTransaction, type TiltInput } from "./tilt";
import {
	deleteInTransaction,
	renameInTransaction,
	restoreInTransaction,
	saveInTransaction,
	savedResultInTransaction,
	studioInTransaction,
} from "./projects";
import {
	dirtyOf,
	documentText,
	loadWork,
	parseJson,
	scope,
	stateOf,
	summary,
	type Caller,
	type RejectedDraft,
} from "./shared";

export { scope, type Caller, type Outcome, type RejectedDraft } from "./shared";

export function createParametric3d(deps: { executor: FormaExecutor }) {
	const { executor } = deps;
	return {
		executor,
		// --- session work (SessionWorkAdapter semantics) ---
		openWorkInTransaction(
			db: Database,
			input: { sessionId: string; targetRef: string | null },
		) {
			const existing = workBySession(db, input.sessionId);
			if (existing) return stateOf(db, existing);
			const saved = input.targetRef ? getProject(db, input.targetRef) : null;
			if (input.targetRef && saved?.scope !== scope) fail("target_not_found");
			const id = crypto.randomUUID();
			insertWork(db, {
				id,
				scope,
				session_id: input.sessionId,
				project_id: saved?.id ?? null,
				base_saved_revision: saved?.saved_revision ?? 0,
				draft_revision: 0,
				title: saved?.title ?? "",
				script: saved?.script ?? "",
				inspect_json: saved?.inspect_json ?? null,
				updated_at: Date.now(),
			});
			bumpRevision(db, scope);
			return stateOf(db, work(db, id)!);
		},
		workStateInTransaction(db: Database, workRef: string) {
			const row = work(db, workRef);
			return row ? stateOf(db, row) : null;
		},
		beginTurnInTransaction(db: Database, workRef: string, runId: string) {
			const row = loadWork(db, workRef);
			if (row.busy_run_id === runId) return;
			if (row.busy_run_id !== null) fail("work_busy");
			updateWork(db, row.id, { busy_run_id: runId }, Date.now());
			bumpRevision(db, scope);
		},
		endTurnInTransaction(db: Database, workRef: string, runId: string) {
			const row = work(db, workRef);
			if (!row || row.busy_run_id !== runId) return;
			updateWork(db, row.id, { busy_run_id: null }, Date.now());
			bumpRevision(db, scope);
		},
		endWorkInTransaction(
			db: Database,
			workRef: string,
			mode: "discard" | "close",
		) {
			const row = work(db, workRef);
			if (!row) return;
			if (mode === "close" && dirtyOf(db, row)) fail("work_unsaved");
			deleteWork(db, row.id);
			bumpRevision(db, scope);
		},
		hasSavedInTransaction: (db: Database, id: string) =>
			getProject(db, id)?.scope === scope,
		sessionOfWorkInTransaction: (db: Database, workRef: string) =>
			work(db, workRef)?.session_id ?? null,
		// --- work document ---
		documentInTransaction(db: Database, workRef: string) {
			const row = work(db, workRef);
			if (!row) return null;
			return {
				revision: row.draft_revision,
				title: row.title,
				text: documentText(row),
				rejected: parseJson<RejectedDraft>(row.rejected_json),
			};
		},
		/** Evaluate a script text without making a revision (runs the Forma CLI). */
		checkScript(text: string) {
			return checkFormaScript(executor, text);
		},
		commitDocumentInTransaction(
			db: Database,
			caller: Caller,
			workRef: string,
			input: {
				baseRevision: number;
				title?: string;
				script: string;
				inspect: FormaInspect;
			},
		): { revision: number } {
			const row = loadWork(db, workRef);
			if (caller.kind === "specialist") {
				if (caller.workRef !== row.id || row.busy_run_id !== caller.runId)
					return fail("turn_not_current");
			} else if (row.busy_run_id !== null)
				return fail("generation_in_progress");
			if (row.draft_revision !== input.baseRevision)
				return fail("revision_conflict");
			const title = (input.title ?? row.title).slice(0, limits.titleLength);
			if (row.script === input.script && row.title === title)
				return fail("no_change");
			updateWork(
				db,
				row.id,
				{
					script: input.script,
					inspect_json: JSON.stringify(input.inspect),
					title,
					draft_revision: row.draft_revision + 1,
					rejected_json: null,
				},
				Date.now(),
			);
			bumpRevision(db, scope);
			return { revision: row.draft_revision + 1 };
		},
		rejectDocumentInTransaction(
			db: Database,
			workRef: string,
			draft: Omit<RejectedDraft, "createdAt">,
		) {
			const row = loadWork(db, workRef);
			const rejected: RejectedDraft = {
				...draft,
				createdAt: new Date().toISOString(),
			};
			updateWork(
				db,
				row.id,
				{ rejected_json: JSON.stringify(rejected) },
				Date.now(),
			);
			bumpRevision(db, scope);
		},
		/** The specialist's tilt-part tool: one appended statement, measured before and after (runs the Forma CLI). */
		tiltInTransaction: (
			db: Database,
			caller: Caller,
			workRef: string,
			input: TiltInput,
			verified = false,
		) => tiltInTransaction(db, executor, caller, workRef, input, verified),
		// --- screen operations ---
		saveInTransaction,
		deleteInTransaction,
		renameInTransaction,
		restoreInTransaction,
		// --- reads ---
		savedResultInTransaction,
		/** What the conversation's state line says of a work: its draft and its latest saved version. */
		reportFactsInTransaction(db: Database, workRef: string) {
			const row = work(db, workRef);
			if (!row || row.scope !== scope) return null;
			const latest = row.project_id ? latestVersion(db, row.project_id) : null;
			return {
				title: row.title,
				draftRevision: row.draft_revision,
				hasScript: row.script.trim() !== "",
				dirty: dirtyOf(db, row),
				saved: latest
					? {
							version: latest.version,
							inspect: parseJson<FormaInspect>(latest.inspect_json),
						}
					: null,
			};
		},
		/** The part names the work's latest measurement has, with their sizes. */
		workPartsInTransaction(db: Database, workRef: string) {
			const row = work(db, workRef);
			if (!row || row.scope !== scope) return null;
			return parseJson<FormaInspect>(row.inspect_json)?.parts ?? [];
		},
		revisionInTransaction: (db: Database) => revision(db, scope),
		listInTransaction: (db: Database, limit: number = limits.history) =>
			listProjects(db, scope, limit).map(summary),
		projectInTransaction: (db: Database, id: string) => {
			const row = getProject(db, id);
			return row && row.scope === scope ? row : null;
		},
		/** One saved version of a project in this scope, or null. */
		versionInTransaction: (db: Database, id: string, version: number) =>
			getProject(db, id)?.scope === scope ? getVersion(db, id, version) : null,
		workInTransaction: (db: Database, id: string) => {
			const row = work(db, id);
			return row?.scope === scope ? row : null;
		},
		receiptInTransaction: (db: Database, id: string) =>
			receipt(db, id)?.receipt ?? null,
		/** The screen's data; `workRef` is the conversation's live work (null: the screen shows no draft). */
		studioInTransaction: (
			db: Database,
			input: {
				viewingId: string | undefined;
				workRef: string | null;
				version?: number;
			},
		) => {
			const row = input.workRef ? work(db, input.workRef) : null;
			return studioInTransaction(
				db,
				input.viewingId,
				executor.available(),
				row?.scope === scope ? row : null,
				input.version,
			);
		},
		/** Strip the generated block (used where a raw script is needed). */
		plainScript: stripInspectBlock,
	};
}
export type Parametric3dService = ReturnType<typeof createParametric3d>;
export type { FormaExecutor };
export type { WorkRow };
