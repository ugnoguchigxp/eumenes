import type { Database } from "bun:sqlite";
export function forgetLinkedTurns(
	db: Database,
	projectId: string | null,
	requests?: string[],
	threadId?: string,
) {
	db.run(
		`DELETE FROM project_consultations WHERE closed=1 AND id IN(
 SELECT t.consultation_id FROM project_consultation_turns t,json_each(t.record,'$.guard.targets') r
 WHERE (json_extract(r.value,'$.projectId')=? AND (? IS NULL OR json_extract(r.value,'$.requestId') IN(SELECT value FROM json_each(?))))
 OR json_extract(r.value,'$.threadId')=?)`,
		[
			projectId,
			requests ? 1 : null,
			JSON.stringify(requests ?? []),
			threadId ?? null,
		],
	);
}
