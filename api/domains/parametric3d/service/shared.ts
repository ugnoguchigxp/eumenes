import type { Database } from "bun:sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import type { FormaInspect } from "../contracts";
import { fail } from "../contracts";
import {
	bumpRevision,
	getProject,
	receipt,
	saveReceipt,
	work,
	type ProjectRow,
	type StoredReceipt,
	type WorkRow,
} from "../repository";
import { inspectBlock } from "./forma";

export const scope = "default";
export type Caller =
	{ kind: "ui" } | { kind: "specialist"; runId: string; workRef: string };
export type Outcome = { receipt: StoredReceipt; replay: boolean };
export type RejectedDraft = {
	title: string;
	text: string;
	issues: Array<{ path: string; rule: string }>;
	fixes: string[];
	createdAt: string;
};

export const parseJson = <T>(json: string | null): T | null =>
	json === null ? null : (JSON.parse(json) as T);
export const digestOf = (operation: string, input: unknown) =>
	sha256Hex(`${operation}\n${JSON.stringify(input)}`);
export const summary = (row: ProjectRow) => ({
	id: row.id,
	title: row.title,
	savedRevision: row.saved_revision,
	updatedAt: row.updated_at,
});
export function loadWork(db: Database, workRef: string): WorkRow {
	return work(db, workRef) ?? fail("work_not_found");
}
export function replayOf(
	db: Database,
	requestId: string,
	digest: string,
): Outcome | null {
	const saved = receipt(db, requestId);
	if (!saved) return null;
	if (saved.digest !== null && saved.digest !== digest)
		return fail("request_conflict");
	return { receipt: saved.receipt, replay: true };
}
export function accept(
	db: Database,
	requestId: string,
	digest: string,
	value: StoredReceipt,
): Outcome {
	saveReceipt(db, requestId, value, digest);
	bumpRevision(db, scope);
	return { receipt: value, replay: false };
}
export function requireUi(caller: Caller) {
	if (caller.kind !== "ui") fail("origin_not_allowed");
}
/** A work is dirty while its script differs from the saved project's. */
export function dirtyOf(db: Database, row: WorkRow): boolean {
	if (!row.project_id) return row.script.trim() !== "";
	const saved = getProject(db, row.project_id);
	return !saved || saved.script !== row.script;
}
export function stateOf(db: Database, row: WorkRow) {
	return {
		workRef: row.id,
		savedRef: row.project_id,
		dirty: dirtyOf(db, row),
		busy: row.busy_run_id !== null,
		revision: row.draft_revision,
		label: row.title || "新しい3Dモデル",
		current: {
			title: row.title,
			script: row.script,
			inspect: parseJson<FormaInspect>(row.inspect_json),
		},
	};
}

/** The document the specialist edits: the script plus the generated inspect block. */
export function documentText(row: WorkRow): string {
	const inspect = parseJson<FormaInspect>(row.inspect_json);
	if (!inspect || !row.script) return row.script;
	const block = inspectBlock(inspect);
	return block ? `${row.script}\n${block}` : row.script;
}
