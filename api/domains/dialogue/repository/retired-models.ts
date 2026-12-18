import type { Database } from "bun:sqlite";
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
export function retiredModelDraft(db: Database, conversationId: string) {
	return db
		.query<{ id: string; session: string }, [string]>(
			"SELECT session_id AS session,work_ref AS id FROM dialogue_model_drafts WHERE conversation_id=?",
		)
		.get(conversationId);
}
