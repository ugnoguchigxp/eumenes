import type { Database } from "bun:sqlite";
import { z } from "zod";
import { PROFILE_SCOPE } from "../contracts";
import {
	releaseReviewVersion,
	reviewRecords,
	revokeReviewSources,
	type Pair,
} from "../repository/review";
import { readInitiativeChanges } from "./initiative";
import {
	hash,
	pairKey,
	valid,
	presentation,
	rankReviewCandidates,
	reviewSources,
	type Material,
	type ReviewDeps,
	type Records,
} from "./review-sources";
import { createReviewProjection, reviewCitation } from "./review-projection";

// Compare each aspect before the overall relation. Keep only the decision in the ledger.
const comparison = z.enum(["same", "unequal", "unknown"]);
export const reviewMemoryOutput = z.strictObject({
	bounds: comparison,
	period: comparison,
	conditions: comparison,
	relation: z.enum([
		"equivalent",
		"conditional",
		"changed",
		"different",
		"insufficient",
	]),
	left: z.literal("L1"),
	right: z.literal("R1"),
});
type Answer = z.infer<typeof reviewMemoryOutput>;
type ItemMap = Map<string, Material>;
type Ticket = {
	instance: symbol;
	key: string;
	route: string;
	refs: string[];
	conversationIds: string[];
};
function enqueue(
	records: Records,
	scope: string,
	items: ItemMap,
	x: string,
	y: string,
	fresh: number,
	extra: boolean,
	now: number,
) {
	const [a, b] = x < y ? [x, y] : [y, x];
	return records.enqueue(
		pairKey(scope, items.get(a)!, items.get(b)!),
		a,
		b,
		fresh,
		extra,
		now,
	);
}
function supplement(
	records: Records,
	scope: string,
	items: ItemMap,
	pair: Pair,
	now: number,
) {
	// Only ordinary edges can propose one further comparison per endpoint version.
	const edges = records
		.pairs()
		.filter(
			(p) => !p.extra && p.relation === "equivalent" && valid(scope, items, p),
		);
	const sources = records.sources();
	for (const [id, middle] of [
		[pair.a, pair.b],
		[pair.b, pair.a],
	] as const) {
		const source = sources.find((s) => s.id === id);
		if (!source || source.extra) continue;
		for (const edge of edges) {
			const other =
				edge.a === middle ? edge.b : edge.b === middle ? edge.a : null;
			if (
				other &&
				other !== id &&
				enqueue(records, scope, items, id, other, source.fresh, true, now)
			) {
				records.usedExtra(id);
				break;
			}
		}
	}
}

/** Compares versioned State pairs and supplies the same grouping to each read surface. */
export function createMemoryReview(deps: ReviewDeps) {
	const { memory, conversation } = deps;
	const scope = hash(
		PROFILE_SCOPE,
		"review-memory-v1",
		deps.conversationIds ? [...new Set(deps.conversationIds)].sort() : null,
	);
	const instance = Symbol();
	const read = reviewSources(deps);
	const repo = (db: Database) => reviewRecords(db, scope);
	const enabled = (db: Database) =>
		!!deps.route() && memory.readyInTransaction(db);
	const revoke = (db: Database, id: string) =>
		revokeReviewSources(db, [], [id]);
	conversation.addCorrectHook(revoke);
	conversation.addRetractHook(revoke);
	memory.registerFactSuppression((db, id, revision) =>
		repo(db).hold(id, revision),
	);
	memory.registerForgetPurge((db, purge) =>
		revokeReviewSources(db, purge.itemIds, purge.messageIds),
	);

	function dirty(db: Database) {
		if (!enabled(db)) return false;
		const records = repo(db),
			cursor = records.cursor();
		return (
			!cursor ||
			cursor.generation !==
				memory.referenceInputs.generationInTransaction(db) ||
			(cursor.boundary !== null && cursor.boundary <= deps.now()) ||
			records.pendingScan()
		);
	}

	function sync(db: Database) {
		if (!dirty(db)) return;
		const records = repo(db),
			cursor = records.cursor();
		const changes = readInitiativeChanges(db, memory, cursor?.position ?? 0);
		const { items, boundary } = read(db);
		const previous = new Map(records.sources().map((row) => [row.id, row]));
		// Eligibility may change without a State event (marks, time bounds and revocations).
		// Compare witnesses, never use the feed head or settings revision as a decision key.
		for (const row of previous.values())
			if (row.stamp !== items.get(row.id)?.stamp) records.remove(row.id);
		for (const [id, m] of items) {
			if (previous.get(id)?.stamp === m.stamp) continue;
			records.insert({
				id,
				revision: m.item.revision,
				stamp: m.stamp,
				message_id: m.messageId,
				conversation_id: m.conversationId,
				fresh: Number(!!cursor && (changes.ids.has(id) || !previous.has(id))),
			});
		}
		records.advance(
			changes.position,
			memory.referenceInputs.generationInTransaction(db),
			boundary,
		);
		const rank = rankReviewCandidates(items);
		for (const row of records
			.sources()
			.filter((s) => s.scan)
			.sort((a, b) => b.fresh - a.fresh)
			.slice(0, 64)) {
			const current = items.get(row.id)!;
			for (const match of rank(current.item))
				enqueue(
					records,
					scope,
					items,
					row.id,
					match.id,
					row.fresh,
					false,
					deps.now(),
				);
			records.scanned(row.id);
		}
	}

	function prepare(db: Database, key: string) {
		const records = repo(db),
			pair = records.pair(key),
			route = deps.route();
		if (!pair || pair.relation || !route || !enabled(db)) return null;
		const { items } = read(db, new Set([pair.a, pair.b]));
		if (!valid(scope, items, pair)) return null;
		const a = items.get(pair.a)!,
			b = items.get(pair.b)!;
		const ticket: Ticket = {
			instance,
			key,
			route,
			refs: [...a.refs, ...b.refs],
			conversationIds: [...new Set([a.conversationId, b.conversationId])],
		};
		return {
			ticket,
			data: { left: presentation(a, "L1"), right: presentation(b, "R1") },
		};
	}
	function recheck(db: Database, ticket: Ticket) {
		if (ticket.instance !== instance || ticket.route !== deps.route())
			return null;
		const prepared = prepare(db, ticket.key);
		if (
			!prepared ||
			prepared.ticket.refs.length !== ticket.refs.length ||
			prepared.ticket.refs.some((ref, i) => ticket.refs[i] !== ref) ||
			memory.referenceInputs.staleInTransaction(db, ticket.refs).length
		)
			return null;
		return prepared;
	}
	const current = (db: Database, ticket: Ticket) => !!recheck(db, ticket);
	function adopt(db: Database, ticket: Ticket, output: Answer, model: string) {
		const checked = recheck(db, ticket);
		if (!model || !checked) return "stale";
		const records = repo(db),
			pair = records.pair(ticket.key)!;
		if (!reviewMemoryOutput.safeParse(output).success) return "invalid";
		if (output.relation === "insufficient") return "held";
		if (output.relation === "equivalent") {
			const { left, right } = checked.data;
			if (
				output.bounds !== "same" ||
				output.period !== "same" ||
				output.conditions !== "same" ||
				left.polarity !== right.polarity ||
				left.from !== right.from ||
				left.until !== right.until
			)
				return "invalid";
		}
		if (!records.decide(pair.key, output.relation, ticket.route, model))
			return "stale";
		if (output.relation === "equivalent" && !pair.extra)
			supplement(records, scope, read(db).items, pair, deps.now());
		return "applied";
	}
	function list(db: Database) {
		const records = repo(db),
			{ items } = read(db);
		return records
			.pairs()
			.filter((p) => p.relation && valid(scope, items, p))
			.map((p) => ({
				ids: [p.a, p.b],
				key: p.key,
				relation: p.relation,
				model: p.model,
				route: p.route,
				sources: [items.get(p.a)!, items.get(p.b)!].map(reviewCitation),
			}));
	}

	return {
		dirty,
		sync,
		prepare,
		current,
		adopt,
		list,
		...createReviewProjection(
			scope,
			read,
			(db) => enabled(db) && deps.canProject?.() !== false,
		),
		nextBoundary: (db: Database) => repo(db).cursor()?.boundary ?? null,
		pending: (db: Database) => (enabled(db) ? repo(db).pending() : []),
		rotate(db: Database, key: string) {
			const records = repo(db),
				pair = records.pair(key);
			if (pair && !pair.relation) records.rotate(pair);
		},
		retain: releaseReviewVersion,
	};
}
export type MemoryReview = ReturnType<typeof createMemoryReview>;
