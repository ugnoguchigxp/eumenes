import type { Migration } from "../../infrastructure/sqlite";

/** Revoke the runnable catalog only once every accepted calculation has settled. */
export const retireComputeMigration: Migration = {
	id: "compute/0002-retire-execution",
	after: [
		"agent-runtime/0007-task-executions",
		"capabilities/0005-artifact-pointers",
		"compute/0001-init",
		"dialogue/0033-agency-autonomy",
		"scheduler/0001-init",
		"tool-runtime/0007-action-requests",
	],
	sql: `
CREATE TEMP TABLE retiring_compute_items (key TEXT PRIMARY KEY);
INSERT INTO retiring_compute_items VALUES
 ('profile:compute.python'), ('skill:compute.python'), ('package:compute.python'),
 ('toolchain:compute.python'), ('tool:python_submit'), ('tool:python_status'),
 ('tool:python_cancel'), ('tool:python_artifact');

CREATE TEMP TABLE retiring_compute_refs (id TEXT PRIMARY KEY);
INSERT INTO retiring_compute_refs VALUES
 ('compute.python'), ('compute_python'), ('binding:compute.command@1'),
 ('artifact:compute.workspace@1'), ('compute.submit'), ('compute.status'),
 ('compute.cancel'), ('compute.artifact');
INSERT OR IGNORE INTO retiring_compute_refs
 SELECT id FROM capability_revisions WHERE item_key IN (SELECT key FROM retiring_compute_items);

CREATE TEMP TABLE compute_retirement_guard (
 ready INTEGER NOT NULL CONSTRAINT compute_retirement_busy_or_referenced CHECK (ready = 1)
);
WITH RECURSIVE affected(id) AS (
 SELECT id FROM retiring_compute_refs
 UNION SELECT d.revision_id FROM capability_dependencies d JOIN affected ON d.dependency_revision_id=affected.id
), active_other AS (
 SELECT i.active_revision_id,i.kind,r.definition_json
 FROM capability_items i JOIN capability_revisions r ON r.id=i.active_revision_id
 WHERE i.enabled=1 AND i.key NOT IN (SELECT key FROM retiring_compute_items)
), published(kind,json) AS (
 SELECT kind,definition_json FROM active_other
 UNION ALL
 SELECT d.kind,d.document_json FROM capability_artifact_pointers p JOIN capability_documents d ON d.id=p.active_revision_id
 WHERE p.active_revision_id<>'artifact:compute.workspace@1'
 UNION ALL
 SELECT d.kind,d.document_json FROM active_other a JOIN capability_documents d
 ON d.id IN (json_extract(a.definition_json,'$.bindingRevisionId'),json_extract(a.definition_json,'$.artifactRevisionId'))
)
INSERT INTO compute_retirement_guard
SELECT NOT (
 EXISTS (SELECT 1 FROM compute_jobs WHERE state NOT IN ('completed','failed','cancelled','deleted'))
 OR EXISTS (SELECT 1 FROM queue_jobs WHERE scope='compute' AND kind='compute.advance'
   AND state IN ('queued','running','retry_wait','cancel_requested','outcome_unknown'))
 OR EXISTS (SELECT 1 FROM dialogue_runs WHERE status IN ('queued','running')
   AND pinned_toolchain_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM dialogue_agency_work
   WHERE returned=0 AND revoked=0 AND deadline>unixepoch('subsec')*1000
   AND toolchain_revision_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM agent_tasks WHERE state NOT IN ('completed','failed','cancelled','interrupted')
   AND package_revision_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM agent_executions e, json_tree(e.state_json) j
   WHERE e.state IN ('queued','deciding','waiting_child','waiting_user','stopping') AND j.type='text'
   AND (j.fullkey IN ('$.single.chainRevisionId','$.bindingRevisionId','$.pending.child.chainRevisionId','$.pipeline.toolchainRevisionId')
     OR (j.key IN ('entry','bundle','revisionId') AND
	       (j.path LIKE '$.pipeline.routedSteps[%' OR j.path LIKE '$.pipeline.definition.steps[%'
	        OR j.path LIKE '$.pipeline.executionPlan.steps[%')))
   AND j.value IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM tool_action_requests WHERE status IN ('pending','indeterminate')
   AND (adapter_ref='adapter:compute@1' OR artifact_revision_id IN (SELECT id FROM affected)))
 OR EXISTS (SELECT 1 FROM scheduler_schedules s WHERE s.state IN ('active','paused')
   AND (s.target_kind IN (SELECT id FROM affected) OR EXISTS (
     SELECT 1 FROM json_tree(s.target_payload_json) j WHERE j.type='text' AND j.value IN (SELECT id FROM affected))))
 OR EXISTS (SELECT 1 FROM active_other WHERE active_revision_id IN (SELECT id FROM affected))
 OR EXISTS (SELECT 1 FROM published p, json_tree(p.json) j
   WHERE j.type='text' AND j.value IN (SELECT id FROM affected)
   -- A resource kind's producer is provenance for saved results.
   AND NOT (p.kind='resource-kind' AND j.path='$.resourceKindData.producedBy'))
);
DROP TABLE compute_retirement_guard;

DELETE FROM capability_toolchain_vectors
 WHERE revision_id IN (SELECT id FROM capability_revisions WHERE item_key IN (SELECT key FROM retiring_compute_items));
DELETE FROM capability_search WHERE key IN (SELECT key FROM retiring_compute_items);
DELETE FROM capability_items WHERE key IN (SELECT key FROM retiring_compute_items);
DELETE FROM capability_artifact_pointers WHERE active_revision_id='artifact:compute.workspace@1';
DROP TABLE retiring_compute_refs;
DROP TABLE retiring_compute_items;
`,
};
