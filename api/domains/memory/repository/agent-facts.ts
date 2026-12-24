import type { Database } from "bun:sqlite";

export const agentFactsMigration = `
CREATE TABLE memory_agent_facts(
 serial INTEGER PRIMARY KEY AUTOINCREMENT,
 owner TEXT NOT NULL, slot TEXT NOT NULL, picture TEXT NOT NULL,
 record_id TEXT NOT NULL UNIQUE, revision TEXT NOT NULL, generation TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, UNIQUE(owner,slot)
);
CREATE INDEX memory_agent_picture ON memory_agent_facts(owner,picture);
CREATE TABLE memory_agent_evidence(
 record_id TEXT NOT NULL, message_id TEXT NOT NULL, revision TEXT NOT NULL,
 quote_start INTEGER NOT NULL, quote_end INTEGER NOT NULL, attachment_id TEXT NOT NULL, current INTEGER NOT NULL,
 PRIMARY KEY(record_id,message_id,revision,attachment_id)
);
CREATE INDEX memory_agent_message ON memory_agent_evidence(message_id);
CREATE TABLE memory_agent_uses(
 record_id TEXT NOT NULL, message_id TEXT NOT NULL,
 PRIMARY KEY(record_id,message_id)
);
`;

// Older picture-only records stay exact matches. No image or descriptive text enters this index.
export const agentFormsMigration = `
ALTER TABLE memory_agent_facts ADD COLUMN form_key TEXT NOT NULL DEFAULT '';
ALTER TABLE memory_agent_facts ADD COLUMN sample INTEGER NOT NULL DEFAULT 0;
CREATE INDEX memory_agent_form ON memory_agent_facts(owner,form_key,active);
`;
export type FactRow = {
	form_key: string;
	sample: number;
	serial: number;
	slot: string;
	picture: string;
	record_id: string;
	revision: string;
	generation: string;
	active: number;
};
export type AgentProof = {
	id: string;
	revision: string;
	start: number;
	end: number;
	attachment: string;
};
export function factRows(
	db: Database,
	owner: string,
	pictures?: readonly string[],
	withSamples = false,
) {
	const clause = pictures
		? " AND (picture IN (SELECT value FROM json_each(?))" +
			(withSamples ? " OR (sample=1 AND active=1)" : "") +
			")"
		: "";
	return db
		.query(
			"SELECT serial,slot,picture,record_id,revision,generation,active,form_key,sample FROM memory_agent_facts WHERE owner=?" +
				clause +
				" ORDER BY serial DESC",
		)
		.all(owner, ...(pictures ? [JSON.stringify(pictures)] : [])) as FactRow[];
}
export function writeFact(
	db: Database,
	owner: string,
	slot: string,
	picture: string,
	ref: { id: string; revision: string },
	proof: AgentProof[],
	formKey: string,
	sample: boolean,
) {
	db.query(
		`INSERT INTO memory_agent_facts(owner,slot,picture,record_id,revision,generation,form_key,sample) VALUES(?,?,?,?,?,?,?,?)
 ON CONFLICT(owner,slot) DO UPDATE SET revision=excluded.revision, generation=excluded.generation,active=1,form_key=excluded.form_key,sample=excluded.sample`,
	).run(
		owner,
		slot,
		picture,
		ref.id,
		ref.revision,
		crypto.randomUUID(),
		formKey,
		Number(sample),
	);
	// A correction supersedes earlier quotes. Keep an attachment on a correction by reference alone.
	db.query(
		"UPDATE memory_agent_evidence SET current=0 WHERE record_id=? AND (attachment_id='' OR attachment_id='observation' OR ?=1)",
	).run(
		ref.id,
		Number(proof.some((p) => p.attachment && p.attachment !== "observation")),
	);
	for (const p of proof)
		db.query(
			"INSERT OR REPLACE INTO memory_agent_evidence VALUES(?,?,?,?,?,?,1)",
		).run(ref.id, p.id, p.revision, p.start, p.end, p.attachment);
}
export function evidenceIds(
	db: Database,
	recordId: string,
	quotesOnly = false,
) {
	return (
		db
			.query(
				"SELECT DISTINCT message_id FROM memory_agent_evidence WHERE record_id=?" +
					(quotesOnly ? " AND attachment_id=''" : ""),
			)
			.all(recordId) as { message_id: string }[]
	).map((r) => r.message_id);
}
export function recordsForMessages(db: Database, ids: readonly string[]) {
	if (!ids.length) return [];
	return (
		db
			.query(
				"SELECT DISTINCT record_id FROM memory_agent_evidence WHERE message_id IN (SELECT value FROM json_each(?))",
			)
			.all(JSON.stringify(ids)) as { record_id: string }[]
	).map((r) => r.record_id);
}
export function invalidateEvidence(db: Database, id: string) {
	db.query(
		"UPDATE memory_agent_facts SET active=0,generation=? WHERE record_id IN (SELECT record_id FROM memory_agent_evidence WHERE message_id=? AND current=1)",
	).run(crypto.randomUUID(), id);
}
/** A delivered answer can be excluded without excluding the independent question that preceded it. */
export function recordAgentUse(
	db: Database,
	messageId: string,
	sources: readonly string[],
) {
	for (const stamp of new Set(sources)) {
		if (!stamp.startsWith(factPrefix)) continue;
		const [id] = JSON.parse(stamp.slice(factPrefix.length)) as [string];
		db.query(
			"INSERT OR IGNORE INTO memory_agent_uses SELECT record_id,? FROM memory_agent_facts WHERE record_id=?",
		).run(messageId, id);
	}
}

export function teachingMessages(db: Database, records: readonly string[]) {
	if (!records.length) return [];
	return (
		db
			.query(
				"SELECT DISTINCT message_id FROM memory_agent_evidence WHERE attachment_id='' AND record_id IN (SELECT value FROM json_each(?))",
			)
			.all(JSON.stringify(records)) as { message_id: string }[]
	).map((r) => r.message_id);
}

export function dependentAnswers(db: Database, records: readonly string[]) {
	if (!records.length) return [];
	return (
		db
			.query(
				"SELECT DISTINCT message_id FROM memory_agent_uses WHERE record_id IN (SELECT value FROM json_each(?))",
			)
			.all(JSON.stringify(records)) as { message_id: string }[]
	).map((r) => r.message_id);
}

export function purgeAgentFacts(db: Database, records: readonly string[]) {
	if (!records.length) return;
	const ids = JSON.stringify(records);
	db.query(
		"DELETE FROM memory_agent_uses WHERE record_id IN (SELECT value FROM json_each(?))",
	).run(ids);
	db.query(
		"DELETE FROM memory_agent_evidence WHERE record_id IN (SELECT value FROM json_each(?))",
	).run(ids);
	db.query(
		"DELETE FROM memory_agent_facts WHERE record_id IN (SELECT value FROM json_each(?))",
	).run(ids);
}

export const factPrefix = "agent-record:";
export function factSource(row: FactRow) {
	return (
		factPrefix + JSON.stringify([row.record_id, row.revision, row.generation])
	);
}
export function currentFact(db: Database, ref: string) {
	const [id, revision, generation] = JSON.parse(
		ref.slice(factPrefix.length),
	) as string[];
	return !!db
		.query(
			"SELECT 1 FROM memory_agent_facts WHERE record_id=? AND revision=? AND generation=? AND active=1",
		)
		.get(id!, revision!, generation!);
}
