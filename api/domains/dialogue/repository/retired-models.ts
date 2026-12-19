import type { Migration } from "../../../infrastructure/sqlite";

export const retireModeling: Migration = {
	id: "dialogue/0063-retire-parametric-models",
	previousId: "dialogue/retire-parametric3d",
	after: ["dialogue/0042-specialist-close-block"],
	sql: `
 CREATE TABLE dialogue_model_drafts (
  conversation_id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES dialogue_specialist_sessions(id) ON DELETE CASCADE, work_ref TEXT NOT NULL
 );
 INSERT INTO dialogue_model_drafts
 SELECT conversation_id,id,work_ref FROM dialogue_specialist_sessions
 WHERE toolchain_id='parametric3d.studio' AND adapter_ref='adapter:parametric3d@1' AND state<>'ended';
 UPDATE dialogue_specialist_sessions
 SET state='ended',end_reason='revoked',closing_reason=NULL,close_failures=0,
 close_blocked_reason=NULL,close_blocked_at=NULL,active_run_id=NULL,pending_switch_json=NULL,
 revision=revision+1, epoch=epoch+1, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE toolchain_id='parametric3d.studio' AND state<>'ended';`,
};

/** Web Blender, the person model and the pipeline collaboration were removed on 2026-12-19: their open
 * sessions end, and the old 3D drafts (read only by the removed legacy library) go with their table. */
export const retireModelingPersonPipeline: Migration = {
	id: "dialogue/0069-retire-modeling-person-pipeline",
	after: [
		"dialogue/0068-development-records",
		"dialogue/0063-retire-parametric-models",
	],
	sql: `
UPDATE dialogue_specialist_sessions
SET state='ended', end_reason='revoked', closing_reason=NULL, close_failures=0,
    close_blocked_reason=NULL, close_blocked_at=NULL, active_run_id=NULL, pending_switch_json=NULL,
    revision=revision+1, epoch=epoch+1, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE toolchain_id IN ('web-blender.studio','person-model.workspace','collaboration.pipeline')
  AND state<>'ended';
DROP TABLE IF EXISTS dialogue_model_drafts;
`,
};
