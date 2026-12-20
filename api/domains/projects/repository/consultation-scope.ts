import type { Database } from "bun:sqlite";
import { z } from "zod";
import { rejectConsultation } from "../consultation-diagnostics";
import { readProject, readRequest } from "./index";
import { requestState } from "./sources";

const reference = z.object({
	projectId: z.string().optional(),
	requestId: z.string().optional(),
	generation: z.number().optional(),
	versionId: z.string().nullable().optional(),
	threadId: z.string().optional(),
	revision: z.number().optional(),
});
export type Reference = z.infer<typeof reference>;
const offer = z.strictObject({
	id: z.string(),
	start: z.int().nonnegative(),
	length: z.int().positive(),
	conditions: z.array(z.string()),
});
const guard = z.strictObject({
	version: z.literal(1),
	kind: z.enum(["clarify", "resolve", "view"]),
	targets: z.array(reference),
	text: z.string(),
	consumed: z.boolean(),
	digest: z.string().optional(),
	offers: z.array(offer).optional(),
	publication: z.string().optional(),
	session: z.string().optional(),
});

export function readable(
	db: Database,
	owner: string,
	cid: string,
	value: string,
) {
	const result = guard.safeParse(JSON.parse(value));
	if (!result.success) return null;
	for (const r of result.data.targets) {
		if (
			r.threadId &&
			!db
				.query(
					"SELECT 1 FROM project_consultations WHERE id=? AND owner=? AND conversation_id=? AND revision>=?",
				)
				.get(r.threadId, owner, cid, r.revision ?? 0)
		)
			return null;
		if (!r.projectId || !r.requestId) continue;
		const request = readRequest(db, r.projectId, r.requestId);
		if (
			!request ||
			!readProject(db, owner, r.projectId) ||
			request.contactGeneration !== r.generation ||
			(result.data.kind !== "clarify" && r.versionId !== request.versionId) ||
			requestState(db, r.projectId, r.requestId) !== "current"
		)
			return null;
	}
	return result.data;
}
export function confirmation(
	db: Database,
	owner: string,
	cid: string,
	origin?: { publication: string; screen?: { sessionId: string } },
) {
	const row = db
		.query<
			{ seq: number; record: string; delivered: number },
			[string, string]
		>(
			`
 SELECT t.seq,json_extract(t.record,'$.guard') AS record,t.delivered
 FROM project_consultation_turns t JOIN project_run_states s ON s.seq=t.seq
 WHERE s.owner=? AND s.conversation_id=? AND json_extract(t.record,'$.guard.kind')='clarify'
 AND json_extract(t.record,'$.guard.consumed')=0 ORDER BY t.seq DESC LIMIT 1`,
		)
		.get(owner, cid);
	if (!row) return null;
	const question = readable(db, owner, cid, row.record);
	const valid =
		question &&
		row.delivered === 1 &&
		(!origin ||
			(question.session === origin.screen?.sessionId &&
				question.publication === origin.publication)) &&
		question.targets.every((r) => {
			if (
				r.projectId &&
				r.requestId &&
				r.versionId !== readRequest(db, r.projectId, r.requestId)?.versionId
			)
				return false;
			return (
				!r.threadId ||
				!!db
					.query(
						"SELECT 1 FROM project_consultations WHERE id=? AND revision=? AND closed=0",
					)
					.get(r.threadId, r.revision ?? 0)
			);
		});
	return {
		seq: row.seq,
		targets: valid ? question.targets : [],
		valid: !!valid,
	};
}
export function consume(
	db: Database,
	owner: string,
	cid: string,
	seq: number | null,
) {
	if ((confirmation(db, owner, cid)?.seq ?? null) !== seq)
		rejectConsultation("confirmation_changed");
	if (
		seq != null &&
		db.run(
			"UPDATE project_consultation_turns SET record=json_set(record,'$.guard.consumed',json('true')) WHERE seq=? AND json_extract(record,'$.guard.consumed')=0",
			[seq],
		).changes !== 1
	)
		rejectConsultation("confirmation_changed");
}

/** A view is never a thread. Only the immediately preceding, delivered proposal
 * for this request can be selected. Locations refer to the exact rendered reply. */
export function viewOffers(
	db: Database,
	owner: string,
	cid: string,
	before: number,
	projectId: string,
	requestId: string,
	digest: string,
) {
	const row = db
		.query<
			{ seq: number; guard: string | null; delivered: number },
			[string, string, number]
		>(
			`SELECT s.seq,json_extract(t.record,'$.guard') AS guard,t.delivered
		FROM project_run_states s LEFT JOIN project_consultation_turns t ON t.seq=s.seq
		WHERE s.owner=? AND s.conversation_id=? AND s.seq<? ORDER BY s.seq DESC LIMIT 1`,
		)
		.get(owner, cid, before);
	if (!row?.guard || row.delivered !== 1) return [];
	const g = readable(db, owner, cid, row.guard);
	if (
		!g ||
		g.kind !== "view" ||
		g.digest !== digest ||
		g.targets.length !== 1 ||
		g.targets[0]?.projectId !== projectId ||
		g.targets[0]?.requestId !== requestId
	)
		return [];
	let cursor = 0;
	return (g.offers ?? []).map(({ id, start, length, conditions }, i) => {
		const body = g.text.slice(start, start + length);
		if (start < cursor || body.length !== length)
			rejectConsultation("option_order");
		cursor = start + length;
		return {
			id,
			seq: row.seq,
			kind: "option",
			ordinal: i + 1,
			body,
			digest,
			basis: JSON.stringify({ conditions, refs: [], goal: null }),
			delivered: 1,
			available: true,
			fromView: true,
		};
	});
}
