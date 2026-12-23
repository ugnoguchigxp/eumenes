import type { Database } from "bun:sqlite";
import type { StateItem } from "eumenes-memory/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { PROFILE_SCOPE } from "../contracts";
import {
	reviewHeldVersions,
	versionKey,
	type Pair,
	type reviewRecords,
} from "../repository/review";
import type { MemoryService } from "./index";
import { createEvidence } from "./curation-evidence";
import { touchesSuppressedTerm } from "./suppression";
import { queryTerms, scoreOf, searchDocOf } from "./recall-score";

export type ReviewDeps = Parameters<typeof createEvidence>[0] & {
	memory: MemoryService;
	conversationIds?: readonly string[];
	now(): number;
	/** Includes the stage generation. A disabled assignment cannot serve derived results. */
	route(): string | null;
	/** A saved assignment may be absent while the queue indexes new sources. */
	canProject?(): boolean;
};
export type Records = ReturnType<typeof reviewRecords>;
export type Material = {
	item: StateItem;
	quote: string;
	messageId: string;
	conversationId: string;
	stamp: string;
	refs: string[];
};
type Candidate = Omit<Material, "stamp" | "refs">;
export const hash = (...values: unknown[]) => sha256Hex(JSON.stringify(values));
export const pairKey = (scope: string, a: Material, b: Material) =>
	hash(scope, a.item.itemId, a.stamp, b.item.itemId, b.stamp);
export function valid(
	scope: string,
	items: ReadonlyMap<string, Material>,
	pair: Pair,
) {
	const a = items.get(pair.a),
		b = items.get(pair.b);
	return !!a && !!b && pairKey(scope, a, b) === pair.key;
}
export function reviewSources(deps: ReviewDeps) {
	const { memory, conversation } = deps;
	const evidence = createEvidence(deps);
	const access = memory.referenceInputs;
	const allowed = deps.conversationIds && new Set(deps.conversationIds);

	// Capture in batches, splitting only an incomplete batch. A missing witness must
	// never block another pair, even on a database with no forget journal yet.
	function capture(
		db: Database,
		rows: Candidate[],
		out: Map<string, Material>,
	) {
		if (!rows.length) return;
		const batch = access.captureInTransaction(db, {
			itemIds: rows.map((r) => r.item.itemId),
			itemRevisions: Object.fromEntries(
				rows.map((r) => [r.item.itemId, r.item.revision]),
			),
			messageIds: rows.map((r) => r.messageId),
		});
		if (!batch.complete) {
			if (rows.length > 1) {
				const mid = rows.length >> 1;
				capture(db, rows.slice(0, mid), out);
				capture(db, rows.slice(mid), out);
			}
			return;
		}
		const stamps = new Map<string, string>();
		for (const ref of batch.sources) {
			const target = access.targetOf(ref);
			if (target) stamps.set(target.kind + ":" + target.id, ref);
		}
		for (const row of rows) {
			const state = stamps.get("state:" + row.item.itemId),
				message = stamps.get("message:" + row.messageId);
			if (!state || !message) continue;
			const refs = [state, message];
			out.set(row.item.itemId, {
				...row,
				refs,
				stamp: hash(
					refs,
					row.item.evidence,
					conversation.sourceGenerationInTransaction(db, row.messageId),
				),
			});
		}
	}

	return (db: Database, ids?: ReadonlySet<string>) => {
		const now = deps.now(),
			items = new Map<string, Material>();
		let boundary: number | null = null;
		if (!memory.readyInTransaction(db) || !deps.route())
			return { items, boundary };
		const rows = memory
			.stateItemsInTransaction(db)
			.filter(
				(r) =>
					(!ids || ids.has(r.itemId)) &&
					r.scopeKey === PROFILE_SCOPE &&
					r.subject === "self" &&
					r.kind !== "other_person_note" &&
					r.status === "active" &&
					!r.excluded &&
					!r.suppressed,
			);
		const { terms } = memory.suppressionsInTransaction(db);
		const marked = memory.marksInTransaction(
			db,
			rows.map((r) => r.itemId),
		);
		const holds = new Set(reviewHeldVersions(db).map(versionKey));
		const candidates: Candidate[] = [];
		for (const item of rows) {
			if (
				marked.has(item.itemId) ||
				holds.has(item.itemId + ":" + item.revision)
			)
				continue;
			for (const at of [item.validFromMs, item.validUntilMs])
				if (at !== null && at > now)
					boundary = Math.min(boundary ?? Infinity, at);
			if (
				(item.validFromMs !== null && item.validFromMs > now) ||
				(item.validUntilMs !== null && item.validUntilMs <= now)
			)
				continue;
			// The first schema exposes one witness per side. Never drop additional evidence
			// or send a partial sentence whose qualification could be outside the range.
			const ref = item.evidence[0];
			if (
				item.evidence.length !== 1 ||
				ref?.namespace !== "conversation" ||
				ref.kind !== "message"
			)
				continue;
			const found = conversation.messageInTransaction(db, ref.id);
			if (
				!found ||
				found.message.role !== "user" ||
				(allowed && !allowed.has(found.message.conversationId))
			)
				continue;
			const quote = evidence.usableEvidence(db, item)[0]?.evidence.quote;
			if (
				!quote ||
				quote.trim() !== found.message.text.trim() ||
				touchesSuppressedTerm(terms, item.value.text + " " + quote)
			)
				continue;
			candidates.push({
				item,
				quote,
				messageId: ref.id,
				conversationId: found.message.conversationId,
			});
		}
		const withheld = memory.withheldMessagesInTransaction(
			db,
			candidates.map((m) => m.messageId),
		);
		capture(
			db,
			candidates.filter((m) => !withheld.has(m.messageId)),
			items,
		);
		const revoked = memory.review.revokedSourcesInTransaction(db);
		for (const [id, entry] of items)
			if (revoked.has(entry.stamp)) items.delete(id);
		return { items, boundary };
	};
}

export function rankReviewCandidates(items: Map<string, Material>) {
	const docs = Array.from(items, ([id, { item }]) => ({
		id,
		doc: searchDocOf(item),
		seq: item.updatedSeq,
	}));
	return (item: StateItem) => {
		const terms = queryTerms(item.semanticKey + " " + item.value.text);
		return docs
			.filter((row) => row.id !== item.itemId)
			.map((row) => ({ ...row, score: scoreOf(terms, row.doc) }))
			.filter((row) => row.score > 0)
			.sort(
				(a, b) => b.score - a.score || b.seq - a.seq || (a.id < b.id ? -1 : 1),
			)
			.slice(0, 4);
	};
}
export function presentation({ item, quote }: Material, label: string) {
	return {
		kind: item.kind,
		text: item.value.text,
		polarity: item.value.polarity,
		origin: item.origin,
		from: item.validFromMs,
		until: item.validUntilMs,
		source: { label, quote },
	};
}
