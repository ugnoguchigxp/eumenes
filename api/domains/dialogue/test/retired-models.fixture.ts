import type { Database } from "bun:sqlite";
export function seedModelSessions(
	db: Database,
	works: { id: string; session: string }[],
) {
	const time = "2026-11-30T00:00:00.000Z";
	for (const [i, work] of works.entries()) {
		const discarded = work.session === "discarded";
		db.query(
			`INSERT INTO dialogue_specialist_sessions(
 id,conversation_id,toolchain_id,toolchain_revision_id,title,binding_revision_id,package_revision_id,artifact_revision_id,
 adapter_ref,work_ref,state,end_reason,revision,epoch,active_run_id,expires_at,created_at,updated_at)
 VALUES(?,?,'parametric3d.studio','toolchain:parametric3d.studio@10','3D','binding:parametric3d.studio@5','package:parametric3d.studio@9','artifact:parametric3d.workspace@2','adapter:parametric3d@1',?,?,?,1,1,?,?,?,?)`,
		).run(
			work.session,
			i === 0 ? "main" : work.session,
			work.id,
			discarded ? "ended" : i === 0 ? "active" : "suspended",
			discarded ? "discarded" : null,
			i === 0 ? "old-run" : null,
			time,
			time,
			time,
		);
	}
}
