import { agencyRecords, agencyWorks } from "./agency";
import {
	isAgendaSnapshot,
	waitingGoalItems,
	type AgendaGoalTicket,
} from "../contracts/agency-always-on";
import type { Database } from "bun:sqlite";
import type { Interest } from "eumenes-agency/agenda";
import type {
	GraphScope,
	Ref,
	Claim,
	Proposal,
	Attempt,
	EvidenceResult,
} from "eumenes-curiosity/graph";
import type { Migration } from "../../../infrastructure/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { curiosityStorage } from "./curiosity";
import {
	initiativeOwner,
	ownerKey,
	readInitiativeControl,
	type InitiativeOwner,
} from "./initiative";

export const discoveryMigration: Migration = {
	id: "dialogue/0067-discovery",
	after: ["dialogue/0066-curiosity-revisions"],
	sql: `CREATE TABLE dialogue_interests (
 owner TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,entry TEXT NOT NULL,
 PRIMARY KEY(owner,id)) WITHOUT ROWID;
 CREATE TABLE dialogue_discovery (
 owner TEXT PRIMARY KEY,revision INTEGER NOT NULL,body TEXT NOT NULL) WITHOUT ROWID;
 CREATE TABLE dialogue_discovery_receipts (
 owner TEXT NOT NULL,operation TEXT NOT NULL,source TEXT NOT NULL,phase TEXT NOT NULL,
 receipt TEXT,body TEXT,lineage TEXT,PRIMARY KEY(owner,operation)) WITHOUT ROWID;
 CREATE UNIQUE INDEX dialogue_discovery_source ON dialogue_discovery_receipts(owner,source) WHERE phase<>'released';`,
};
export type DiscoveryOrigin = {
	ref: string;
	version: string;
	causes: string[];
	dependencies: string[];
	conversationIds: string[];
};
export type InterestRecord = {
	interest: Interest;
	origins: DiscoveryOrigin[];
	exceptions: string[];
	propositions: string[];
};
export type DiscoveredQuestion = {
	id: string;
	proposal: Proposal;
	methods: string[];
	waitingForLocal?: true;
	gap: string;
	needed: string;
	reason: string;
	related?: string;
	interest?: Pick<Interest, "id" | "revision">;
};
export type DiscoveryJournal = {
	revision: number;
	// Opaque dependencies allow exclusion before any interpretation or new model input.
	origins: DiscoveryOrigin[];
	seen: string[];
	questions: DiscoveredQuestion[];
	claims: Claim[];
	attempts: Attempt[];
	// Keep only opaque handles here. A fact can appear in the journal before it
	// has been seen by another planner, so it needs independent revocation data.
	proofs?: {
		proof: string;
		question: string;
		inputs: string[];
		operation?: string;
		output?: string;
		world?: true;
		dependencies?: string[];
	}[];
	opportunities: {
		id: string;
		basis: Ref[];
		whyNow: string;
		delivered?: true;
		inputs?: string[];
		control: string;
	}[];
};
export type DiscoveryReceipt = {
	operation: string;
	source: string;
	lineage?: {
		roots: string[];
		sources: string[];
		kind?: "local" | "public";
		owner?: "web-note";
		questionHash?: string;
	};
	phase:
		| "reserved"
		| "sent"
		| "accepted"
		| "done"
		| "failed"
		| "cancelled"
		| "released";
	receipt: string | null;
	result: EvidenceResult | null;
};
const writer = (db: Database) => {
	if (!db.inTransaction) throw Error("discovery_writer_required");
};
export function discoveryScope(
	owner: InitiativeOwner = initiativeOwner,
): GraphScope {
	return {
		principal: owner.principal,
		scope: JSON.stringify([owner.agent, owner.scope, "curiosity"]),
	};
}
export function discoveryJournal(
	db: Database,
	owner: InitiativeOwner = initiativeOwner,
): DiscoveryJournal {
	const row = db
		.query<{ revision: number; body: string }, [string]>(
			"SELECT revision,body FROM dialogue_discovery WHERE owner=?",
		)
		.get(ownerKey(owner));
	if (!row)
		return {
			revision: 0,
			origins: [],
			seen: [],
			questions: [],
			claims: [],
			attempts: [],
			opportunities: [],
		};
	const body: DiscoveryJournal = JSON.parse(row.body);
	if (body.revision !== row.revision) throw Error("discovery_corrupt");
	return body;
}
export function saveDiscoveryInTransaction(
	db: Database,
	body: DiscoveryJournal,
	owner: InitiativeOwner = initiativeOwner,
) {
	writer(db);
	const key = ownerKey(owner);
	if (discoveryJournal(db, owner).revision !== body.revision)
		throw Error("discovery_changed");
	const revision = body.revision + 1;
	db.query(
		"INSERT INTO dialogue_discovery VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision,body=excluded.body",
	).run(key, revision, JSON.stringify({ ...body, revision }));
	return revision;
}

export function interestRecords(
	db: Database,
	owner: InitiativeOwner = initiativeOwner,
): InterestRecord[] {
	return db
		.query<{ id: string; revision: number; entry: string }, [string]>(
			"SELECT id,revision,entry FROM dialogue_interests WHERE owner=? ORDER BY id",
		)
		.all(ownerKey(owner))
		.map((r) => {
			const data: InterestRecord = JSON.parse(r.entry);
			if (data.interest.id !== r.id || data.interest.revision !== r.revision)
				throw Error("interest_corrupt");
			return data;
		});
}
function putInterest(
	db: Database,
	record: InterestRecord,
	owner: InitiativeOwner,
) {
	db.query(
		"INSERT INTO dialogue_interests VALUES(?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET revision=excluded.revision,entry=excluded.entry",
	).run(
		ownerKey(owner),
		record.interest.id,
		record.interest.revision,
		JSON.stringify(record),
	);
}
export function interestAuthority(
	db: Database,
	now: number,
	id: string,
	origins: readonly DiscoveryOrigin[],
	owner: InitiativeOwner = initiativeOwner,
) {
	const conversations = [
		...new Set(origins.flatMap((o) => o.conversationIds)),
	].sort();
	const rules = [
		readInitiativeControl(db, now, { interestId: id }, owner),
		...conversations.map((conversationId) =>
			readInitiativeControl(db, now, { conversationId }, owner),
		),
	];
	return rules.some((r) => !r.available || r.experience)
		? null
		: sha256Hex(JSON.stringify(rules.map((r) => r.version)));
}

export function saveInterestInTransaction(
	db: Database,
	now: number,
	record: InterestRecord,
	expectedRevision: number,
	authority: string,
	owner: InitiativeOwner = initiativeOwner,
) {
	writer(db);
	const { interest: i, origins } = record;
	if (
		!origins.length ||
		origins.length !== i.evidence.length ||
		new Set(i.evidence).size !== i.evidence.length ||
		!origins.every((o) => i.evidence.includes(o.ref) && o.causes.length > 0) ||
		!authority ||
		authority !== interestAuthority(db, now, i.id, origins, owner)
	)
		return "blocked";
	const all = interestRecords(db, owner);
	const prior = all.find((x) => x.interest.id === i.id);
	if (prior && JSON.stringify(prior) === JSON.stringify(record)) return "saved";
	if (
		(prior?.interest.revision ?? 0) !== expectedRevision ||
		i.revision !== expectedRevision + 1 ||
		(prior && prior.interest.origin !== i.origin) ||
		all.some(
			(x) =>
				x.interest.id !== i.id &&
				x.interest.origin === i.origin &&
				x.interest.topic === i.topic,
		)
	)
		return "conflict";
	putInterest(db, record, owner);
	return "saved";
}

export function discoveryReceipts(
	db: Database,
	owner: InitiativeOwner = initiativeOwner,
): DiscoveryReceipt[] {
	return db
		.query<
			Omit<DiscoveryReceipt, "result" | "lineage"> & {
				body: string | null;
				lineage: string | null;
			},
			[string]
		>(
			"SELECT operation,source,phase,receipt,body,lineage FROM dialogue_discovery_receipts WHERE owner=? ORDER BY operation",
		)
		.all(ownerKey(owner))
		.map(({ body, lineage, ...row }) => ({
			...row,
			...(lineage && { lineage: JSON.parse(lineage) }),
			result: body ? JSON.parse(body) : null,
		}));
}
export function saveDiscoveryReceipt(
	db: Database,
	row: DiscoveryReceipt,
	owner: InitiativeOwner = initiativeOwner,
) {
	writer(db);
	const old = discoveryReceipts(db, owner).find(
		(r) => r.operation === row.operation,
	);
	if (old && JSON.stringify(old.lineage) !== JSON.stringify(row.lineage))
		throw Error("discovery_lineage_changed");
	const transitions: Record<DiscoveryReceipt["phase"], string[]> = {
		reserved: ["sent", "released"],
		sent: ["accepted", "cancelled", "failed"],
		accepted: ["accepted", "done", "failed", "cancelled"],
		done: [],
		failed: [],
		cancelled: [],
		released: [],
	};
	if (
		old &&
		old.phase === row.phase &&
		old.source === row.source &&
		old.receipt === row.receipt &&
		JSON.stringify(row.result) === JSON.stringify(old.result)
	)
		return;
	if (old?.phase === "accepted" && row.phase === "accepted" && old.result)
		throw Error("discovery_result_changed");
	if (
		old
			? old.source !== row.source ||
				(!!old.receipt && old.receipt !== row.receipt) ||
				!transitions[old.phase].includes(row.phase)
			: row.phase !== "reserved"
	)
		throw Error("discovery_receipt_changed");
	db.query(
		"INSERT INTO dialogue_discovery_receipts VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,operation) DO UPDATE SET phase=excluded.phase,receipt=excluded.receipt,body=excluded.body",
	).run(
		ownerKey(owner),
		row.operation,
		row.source,
		row.phase,
		row.receipt,
		row.result && JSON.stringify(row.result),
		row.lineage ? JSON.stringify(row.lineage) : null,
	);
}

// A public job can have accepted the request even if the planner never
// received its acknowledgment. Link that window to the question by digest.
function withdrawNotes(
	db: Database,
	owner: InitiativeOwner,
	journal: DiscoveryJournal,
	lost: ReadonlySet<string>,
	withdrawn: ReadonlySet<string>,
	retire: (db: Database, operation: string) => boolean,
) {
	const operations = new Set<string>();
	for (const link of journal.proofs ?? [])
		if (link.operation && withdrawn.has(link.proof))
			operations.add(link.operation);
	if (lost.size) {
		const digests = new Set([...lost].map((id) => sha256Hex(id)));
		for (const row of discoveryReceipts(db, owner))
			if (
				row.lineage?.owner === "web-note" &&
				row.lineage.questionHash &&
				digests.has(row.lineage.questionHash)
			)
				operations.add(row.operation);
	}
	for (const op of operations)
		if (!retire(db, op)) throw Error("discovery_note_retirement_failed");
}

/** Withdraw derived text eagerly, including previous representations and cached passages.
 * No surviving opinion/exception may quote a source the user removed. */
export function forgetDiscoveryInTransaction(
	db: Database,
	excluded: ReadonlySet<string>,
	owner: InitiativeOwner = initiativeOwner,
	retireNote?: (db: Database, operation: string) => boolean,
) {
	writer(db);
	if (!excluded.size) return false;
	const journal = discoveryJournal(db, owner);
	const affected = (o: DiscoveryOrigin) =>
		excluded.has(o.ref) || o.dependencies.some((id) => excluded.has(id));
	const removed = journal.origins.filter(affected);
	const key = ownerKey(owner);
	// Rebuild the materialized graph. Keep an independent question only when
	// all of its evidence, its linked questions and any resulting proofs survive.
	const invalid = new Set(removed.map((o) => o.ref));
	// A result can be revoked before the next planner has registered
	// its observation. Its proof edge already names that output.
	for (const link of journal.proofs ?? [])
		if (link.output && excluded.has(link.output)) invalid.add(link.output);
	const lost = new Set<string>();
	const withdrawn = new Set<string>();
	let more = true;
	while (more) {
		more = false;
		for (const q of journal.questions) {
			if (
				!lost.has(q.id) &&
				(q.proposal.basis.some((r) => invalid.has(r.id)) ||
					(q.related && lost.has(q.related)))
			) {
				lost.add(q.id);
				more = true;
			}
		}
		for (const link of journal.proofs ?? []) {
			if (
				withdrawn.has(link.proof) ||
				(!lost.has(link.question) &&
					(!link.output || !invalid.has(link.output)) &&
					!link.dependencies?.some((id) => excluded.has(id)) &&
					!link.inputs.some((r) => invalid.has(r)))
			)
				continue;
			withdrawn.add(link.proof);
			if (link.output) invalid.add(link.output);
			for (const o of journal.origins)
				if (o.version === link.proof) invalid.add(o.ref);
			more = true;
		}
	}
	let changed = false;
	for (const item of interestRecords(db, owner)) {
		const live = item.origins.filter(
			(o) => !affected(o) && !invalid.has(o.ref),
		);
		if (live.length === item.origins.length) continue;
		changed = true;
		const { interest } = item;
		if (!live.length)
			db.query("DELETE FROM dialogue_interests WHERE owner=? AND id=?").run(
				key,
				interest.id,
			);
		else
			putInterest(
				db,
				{
					interest: {
						...interest,
						revision: interest.revision + 1,
						topic: "再確認を待つ関心",
						reason: "利用可能な出典から再確認するまで保留",
						evidence: live.map((o) => o.ref),
						status: "dormant",
					},
					origins: live,
					exceptions: [],
					propositions: [],
				},
				owner,
			);
	}
	if (!removed.length && !changed && !withdrawn.size) return false;
	if (retireNote)
		withdrawNotes(db, owner, journal, lost, withdrawn, retireNote);
	const kept = journal.origins.filter((o) => !invalid.has(o.ref));
	const proofs =
		journal.proofs?.filter((link) => !withdrawn.has(link.proof)) ?? [];
	const questions = journal.questions.filter((q) => !lost.has(q.id));
	curiosityStorage.forget(db, discoveryScope(owner));
	db.query(
		"UPDATE dialogue_discovery_receipts SET body=NULL WHERE owner=? AND body IS NOT NULL",
	).run(key);
	// An attempt may contain serialized targets; keep the irreversible, hashed
	// receipt for deduplication instead of retaining old attempt payloads.
	saveDiscoveryInTransaction(
		db,
		{
			...journal,
			seen: journal.seen.filter((id) => kept.some((o) => o.ref === id)),
			origins: kept,
			questions,
			proofs,
			claims: journal.claims.filter((c) =>
				proofs.some((p) => p.proof === c.proof),
			),
			attempts: [],
			opportunities: [],
		},
		owner,
	);
	return true;
}

/** Includes scopes that no browser has selected since boot. A missing or
 * incompatible checkpoint is not permission to do optional work. */
export function discoveryAttention(
	db: Database,
	now: number,
	goalWaiting?: (goal: AgendaGoalTicket) => boolean,
) {
	if (agencyWorks(db).length) return "promised";
	for (const { snapshot } of agencyRecords(db)) {
		if (!isAgendaSnapshot(snapshot)) return "unknown";
		if ((snapshot.agent.quiet.allUntil ?? 0) > now) return "stopped";
		const waiting = waitingGoalItems(snapshot.tickets, goalWaiting);
		if (
			!waiting ||
			snapshot.agent.items.some(
				(i) =>
					i.report ||
					(!waiting.has(i.id) &&
						(i.promised || i.requested || i.kind === "research")),
			)
		)
			return "promised";
	}
	return "clear";
}
