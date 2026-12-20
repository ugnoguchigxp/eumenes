import type { Database } from "bun:sqlite";
import { PRINCIPAL, PROFILE_SCOPE } from "../contracts";

/** Match the original screen writer's proof. Never search for game words in user data. */
export function unmodifiedResults(db: Database, namespaces: readonly string[]) {
	return db
		.query<
			{
				itemId: string;
				source: string;
				digest: string;
				text: string;
				semanticKey: string;
			},
			[string, string, string]
		>(
			`
 SELECT i.item_id AS itemId, e.namespace AS source, e.digest, i.value_text AS text, i.semantic_key AS semanticKey
 FROM memory_state_item i JOIN memory_state_evidence e USING(item_id)
 WHERE i.principal=? AND i.scope_key=? AND i.subject='self' AND i.kind='personal_fact'
 AND i.status='active' AND i.origin='agent_inferred' AND i.revision=1 AND i.polarity='affirmed'
 AND e.namespace IN (SELECT value FROM json_each(?)) AND e.kind='result'
 AND e.idx=0 AND e.representation='text' AND e.revision='sha256:' || e.digest
 AND e.start_byte=0 AND e.end_byte=length(CAST(i.value_text AS BLOB))
 AND e.source_id<>'' AND e.source_id NOT GLOB '*[^0-9]*'
 AND i.semantic_key=e.namespace || '.result.' || e.source_id
 AND NOT EXISTS (SELECT 1 FROM memory_state_evidence x WHERE x.item_id=i.item_id AND x.idx<>0)
 AND (SELECT count(*) FROM memory_state_event x WHERE x.item_id=i.item_id)=1
 AND EXISTS (SELECT 1 FROM memory_state_event x WHERE x.item_id=i.item_id AND x.action='assert' AND x.to_revision=1)
 AND NOT EXISTS (SELECT 1 FROM memory_state_item x WHERE x.item_id<>i.item_id AND x.principal=i.principal
 AND x.scope_key=i.scope_key AND x.subject=i.subject AND x.kind=i.kind AND x.semantic_key=i.semantic_key)
 AND NOT EXISTS (SELECT 1 FROM memory_item_merge x WHERE x.item_id=i.item_id OR x.source_id=i.item_id)
 AND NOT EXISTS (SELECT 1 FROM memory_item_mark x WHERE x.item_id=i.item_id)
 AND NOT EXISTS (SELECT 1 FROM memory_item_provenance x WHERE x.item_id=i.item_id)
 AND NOT EXISTS (SELECT 1 FROM memory_state_attribute x WHERE x.item_id=i.item_id)
 ORDER BY i.item_id`,
		)
		.all(PRINCIPAL, PROFILE_SCOPE, JSON.stringify(namespaces));
}

/** Only the just-forgotten shells. The lifecycle tombstone and journal must survive. */
export function deleteResultRows(
	db: Database,
	ids: readonly string[],
	forgetId: string,
) {
	const selected = JSON.stringify(ids);
	const forgotten = `item_id IN (SELECT value FROM json_each(?)) AND status='forgotten' AND value_text IS NULL
 AND item_id IN (SELECT target_id FROM memory_tombstone WHERE target_type='state_item' AND forget_id=?)`;
	db.query(
		`DELETE FROM memory_state_event WHERE item_id IN (SELECT item_id FROM memory_state_item WHERE ${forgotten})`,
	).run(selected, forgetId);
	if (
		db
			.query(`DELETE FROM memory_state_item WHERE ${forgotten}`)
			.run(selected, forgetId).changes !== ids.length
	)
		throw new Error("result_delete_incomplete");
}
