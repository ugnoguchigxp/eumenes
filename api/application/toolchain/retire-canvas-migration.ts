import type { Migration } from "../../infrastructure/sqlite";

export const retireCanvasMigration: Migration = {
	id: "canvas-app/0001-retire",
	after: [
		"agent-runtime/0007-task-executions",
		"capabilities/0005-artifact-pointers",
		"dialogue/0033-agency-autonomy",
		"queue/0001-init",
		"scheduler/0001-init",
		"tool-runtime/0007-action-requests",
	],
	sql: `
CREATE TEMP TABLE retiring_canvas_items (key TEXT PRIMARY KEY);
INSERT INTO retiring_canvas_items VALUES
 ('profile:canvas.app'), ('skill:canvas.app'), ('tool:canvas.produce'),
 ('package:canvas.app'), ('toolchain:canvas.app'),
 ('profile:canvas.find'), ('skill:canvas.find'), ('tool:canvas.find'),
 ('package:canvas.find'), ('toolchain:canvas.find');

CREATE TABLE retired_canvas_documents AS
 SELECT * FROM capability_documents
 WHERE bundle_id='canvas-app'
    OR (kind='artifact' AND item_id='canvas.workspace')
    OR (kind='binding' AND item_id IN ('canvas.app','canvas.find'));

CREATE TEMP TABLE retiring_canvas_refs (id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO retiring_canvas_refs
 SELECT id FROM capability_revisions WHERE item_key IN (SELECT key FROM retiring_canvas_items)
 UNION SELECT id FROM retired_canvas_documents;
INSERT OR IGNORE INTO retiring_canvas_refs VALUES
 ('canvas.app'), ('canvas.find'), ('canvas.workspace'), ('canvas.produce'), ('canvas.produce.v2'),
 ('adapter:canvas@1'), ('artifact:canvas.workspace@1'),
 ('toolchain:canvas.app@1'), ('toolchain:canvas.app@2'), ('toolchain:canvas.find@1');

CREATE TEMP TABLE canvas_retirement_guard (
 ready INTEGER NOT NULL CONSTRAINT canvas_retirement_busy_or_referenced CHECK (ready = 1)
);
WITH RECURSIVE affected(id) AS (
 SELECT id FROM retiring_canvas_refs
 UNION SELECT d.revision_id FROM capability_dependencies d JOIN affected ON d.dependency_revision_id=affected.id
), active_other AS (
 SELECT i.active_revision_id,r.definition_json
 FROM capability_items i JOIN capability_revisions r ON r.id=i.active_revision_id
 WHERE i.enabled=1 AND i.key NOT IN (SELECT key FROM retiring_canvas_items)
), published(json) AS (
 SELECT definition_json FROM active_other
 UNION ALL
 SELECT d.document_json
 FROM capability_artifact_pointers p JOIN capability_documents d ON d.id=p.active_revision_id
 WHERE p.artifact_id<>'canvas.workspace'
 UNION ALL
 SELECT d.document_json FROM active_other a JOIN capability_documents d
 ON d.id IN (json_extract(a.definition_json,'$.bindingRevisionId'),json_extract(a.definition_json,'$.artifactRevisionId'))
)
INSERT INTO canvas_retirement_guard
SELECT NOT (
 EXISTS (SELECT 1 FROM queue_jobs WHERE scope='canvas' AND kind='canvas.produce'
   AND state IN ('queued','running','retry_wait','cancel_requested','outcome_unknown'))
 OR EXISTS (SELECT 1 FROM dialogue_runs WHERE status IN ('queued','running')
   AND pinned_toolchain_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM dialogue_agency_work
   WHERE returned=0 AND revoked=0 AND deadline>unixepoch('subsec')*1000
   AND toolchain_revision_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM agent_tasks WHERE state NOT IN ('completed','failed','cancelled','interrupted')
   AND package_revision_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM agent_executions e
   WHERE e.state IN ('queued','deciding','waiting_child','waiting_user','stopping')
   AND EXISTS (SELECT 1 FROM affected r WHERE r.id IN (
     json_extract(e.state_json,'$.single.chainRevisionId'),
     json_extract(e.state_json,'$.pending.child.chainRevisionId'),
     json_extract(e.state_json,'$.pipeline.toolchainRevisionId'))))
 OR EXISTS (SELECT 1 FROM tool_action_requests WHERE status IN ('pending','indeterminate')
   AND (adapter_ref='adapter:canvas@1' OR artifact_revision_id IN (SELECT id FROM affected)))
 OR EXISTS (SELECT 1 FROM scheduler_schedules s WHERE s.state IN ('active','paused')
   AND (s.target_kind IN (SELECT id FROM affected) OR EXISTS (
     SELECT 1 FROM json_tree(s.target_payload_json) j WHERE j.type='text' AND j.value IN (SELECT id FROM affected))))
 OR EXISTS (SELECT 1 FROM active_other WHERE active_revision_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM published p, json_tree(p.json) j
   WHERE j.type='text' AND j.value IN (SELECT id FROM affected))
);
DROP TABLE canvas_retirement_guard;

DELETE FROM capability_toolchain_vectors
 WHERE revision_id IN (SELECT id FROM capability_revisions WHERE item_key IN (SELECT key FROM retiring_canvas_items));
DELETE FROM capability_search WHERE key IN (SELECT key FROM retiring_canvas_items);
DELETE FROM capability_items WHERE key IN (SELECT key FROM retiring_canvas_items);
DELETE FROM capability_artifact_pointers WHERE artifact_id='canvas.workspace';
DELETE FROM capability_documents WHERE id IN (SELECT id FROM retired_canvas_documents);
DROP TABLE retiring_canvas_refs;
DROP TABLE retiring_canvas_items;
`,
};
