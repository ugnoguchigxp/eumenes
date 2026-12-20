import type { Database } from "bun:sqlite";
import { z } from "zod";
import { PROFILE_SCOPE } from "../contracts";
import {
	reviewRecords,
	revokeReviewSources,
	type Pair,
} from "../repository/review";
import { readInitiativeChanges } from "./initiative";
import {
	hash,
	presentation,
	rankReviewCandidates,
	reviewSources,
	type Material,
	type ReviewDeps,
	type Records,
} from "./review-sources";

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
const explicit = ({ item }: Material) =>
	item.origin === "user_confirmed" || item.origin === "user_edited";
const pairKey = (scope: string, a: Material, b: Material) =>
	hash(scope, a.item.itemId, a.stamp, b.item.itemId, b.stamp);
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
function valid(scope: string, items: ItemMap, pair: Pair) {
	const a = items.get(pair.a),
		b = items.get(pair.b);
	return !!a && !!b && pairKey(scope, a, b) === pair.key;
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

/** Isolated projections only. State, usage, published windows and ordinary recall stay independent. */
export function createMemoryReview(deps: ReviewDeps) {
	const { memory, conversation } = deps;
	const scope = hash(
		PROFILE_SCOPE,
		"review-memory-v1",
		[...new Set(deps.conversationIds)].sort(),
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
		const { items, boundary } = read(db, records);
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
		const { items } = read(db, records, new Set([pair.a, pair.b]));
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
			supplement(records, scope, read(db, records).items, pair, deps.now());
		return "applied";
	}
	function list(db: Database) {
		const records = repo(db),
			{ items } = read(db, records);
		return records
			.pairs()
			.filter((p) => p.relation && valid(scope, items, p))
			.map((p) => ({
				ids: [p.a, p.b],
				key: p.key,
				relation: p.relation,
				model: p.model,
				route: p.route,
				sources: [items.get(p.a)!, items.get(p.b)!].map(citation),
			}));
	}
	function citation(m: Material) {
		return {
			id: m.item.itemId,
			revision: m.item.revision,
			source: m.item.evidence[0]!,
			refs: m.refs,
		};
	}
	/** The caller supplies the surface's eligible order and real budget check.
	 * Display dependencies are recorded together with selection in the writer. */
	function preview(
		db: Database,
		options: {
			surface: "profile" | "search" | "agency";
			ordered: readonly { id: string; revision: number }[];
			fits: (selected: readonly string[], next: string) => boolean;
		},
	) {
		const records = repo(db),
			{ items } = read(db, records);
		const denied = records.denied();
		const edges = new Set(
			records
				.pairs()
				.filter(
					(p) =>
						p.relation === "equivalent" &&
						!denied.has(p.key) &&
						valid(scope, items, p),
				)
				.map((p) => p.key),
		);
		const groups: Material[][] = [];
		const seen = new Set<string>();
		for (const { id, revision } of options.ordered) {
			const m = items.get(id);
			if (
				!m ||
				m.item.revision !== revision ||
				seen.has(id) ||
				(options.surface === "profile" && !explicit(m))
			)
				continue;
			seen.add(id);
			const match = groups.find(
				(group) =>
					(!explicit(m) || explicit(group[0]!)) &&
					group.every((other) =>
						edges.has(
							other.item.itemId < id
								? pairKey(scope, other, m)
								: pairKey(scope, m, other),
						),
					),
			);
			if (match) {
				const rep = match[0]!.item;
				const key =
					rep.itemId < id
						? pairKey(scope, match[0]!, m)
						: pairKey(scope, m, match[0]!);
				records.display(rep.itemId, rep.revision, id, revision, key);
				match.push(m);
			} else if (
				options.fits(
					groups.map((g) => g[0]!.item.itemId),
					id,
				)
			)
				groups.push([m]);
		}
		return groups.map((group) => ({
			id: group[0]!.item.itemId,
			text: group[0]!.item.value.text,
			origin: group[0]!.item.origin,
			polarity: group[0]!.item.value.polarity,
			sources: group.map(citation),
		}));
	}

	return {
		dirty,
		sync,
		prepare,
		current,
		adopt,
		list,
		preview,
		nextBoundary: (db: Database) => repo(db).cursor()?.boundary ?? null,
		pending: (db: Database) => (enabled(db) ? repo(db).pending() : []),
		rotate(db: Database, key: string) {
			const records = repo(db),
				pair = records.pair(key);
			if (pair && !pair.relation) records.rotate(pair);
		},
		retain(db: Database, id: string, revision: number) {
			repo(db).release(id, revision);
		},
	};
}
export type MemoryReview = ReturnType<typeof createMemoryReview>;
