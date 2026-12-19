import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { ConversationSourceState } from "../contracts";
import type { TopicReference, TopicResult } from "../contracts/topics";
import { outboxHead } from "../repository";
import {
	advanceTopics,
	hasTopicChanges,
	insertTopicEntry,
	purgeTopics,
	topicEntries,
	topicPosition,
	topicBacklog,
	revisitTopics,
	settledRevisits,
	type Entry,
} from "../repository/topics";

import { scanTopicBatch, type TopicBatchOptions } from "./topic-batch";

type Protection = {
	ready(db: Database): boolean;
	enabled(conversationId: string): boolean;
	blocked(db: Database, ids: readonly string[]): ReadonlySet<string>;
	confirmed(db: Database, id: string): boolean;
};

export function createTopics(
	store: SqliteStore,
	source: (db: Database, id: string) => ConversationSourceState,
) {
	let protection: Protection | undefined;
	const read = (db: Database, conversationId: string, id: string) => {
		const found = source(db, id);
		if (
			found.state !== "available" ||
			found.message.conversationId !== conversationId ||
			!protection?.confirmed(db, id)
		)
			return null;
		return found;
	};

	function valid(
		db: Database,
		conversationId: string,
		refs: readonly TopicReference[],
	) {
		if (
			!refs.length ||
			!protection?.ready(db) ||
			protection.blocked(
				db,
				refs.map((ref) => ref.id),
			).size
		)
			return false;
		return refs.every((ref) => {
			const found = read(db, conversationId, ref.id);
			return (
				found?.revision === ref.revision &&
				found.digest === ref.digest &&
				ref.start >= 0 &&
				ref.end > ref.start &&
				ref.end <= found.message.text.length
			);
		});
	}

	function visible(db: Database, conversationId: string, limit: number) {
		return topicEntries(db, conversationId, limit).filter((entry) =>
			valid(db, conversationId, entry.refs),
		);
	}

	function prepare(
		db: Database,
		conversationId: string,
		from: string | undefined,
		options?: TopicBatchOptions,
	) {
		const { batch } = scanTopicBatch(
			db,
			conversationId,
			from,
			options,
			true,
			protection,
			read,
		);
		if (!batch) return null;
		const { after, through, sources, utterances, redo, targetKeys } = batch;
		const anchors = new Map<string, Entry>();
		const seen = new Set<string>();
		for (const entry of visible(db, conversationId, 48)) {
			if (seen.has(entry.topicId)) continue;
			seen.add(entry.topicId);
			anchors.set(`t${anchors.size + 1}`, entry);
			if (anchors.size >= 16) break;
		}
		return {
			conversationId,
			after,
			through,
			sources,
			anchors,
			redo,
			targetKeys,
			data: {
				utterances,
				topics: [...anchors].map(([ref, { title }]) => ({ ref, title })),
			},
		};
	}

	type Prepared = NonNullable<ReturnType<typeof prepare>>;
	function adopt(db: Database, prepared: Prepared, output: TopicResult) {
		const { conversationId, sources, anchors, after, through, redo } = prepared;
		if (
			topicPosition(db, conversationId)?.seq !== after ||
			!valid(db, conversationId, [...sources.values()])
		)
			return { status: "stale" } as const;
		const entries: Entry[] = [];
		const newTopics = new Map<string, { id: string; title: string }>();
		for (const item of output.entries) {
			const anchor = item.existing === null ? null : anchors.get(item.existing);
			if (item.existing !== null && !anchor)
				return { status: "invalid" } as const;
			const own = item.evidence.map((id) => sources.get(id));
			if (own.some((ref) => !ref)) return { status: "invalid" } as const;
			if (anchor && !valid(db, conversationId, anchor.refs))
				return { status: "stale" } as const;
			const refs = [
				...new Map(
					[...own.filter((ref) => !!ref), ...(anchor?.refs ?? [])].map(
						(ref) => [ref.id, ref],
					),
				).values(),
			];
			let topic = anchor
				? { id: anchor.topicId, title: anchor.title }
				: newTopics.get(item.group);
			if (!topic) {
				topic = { id: crypto.randomUUID(), title: item.title };
				newTopics.set(item.group, topic);
			}
			if (!anchor && topic.title !== item.title)
				return { status: "invalid" } as const;
			entries.push({
				id: crypto.randomUUID(),
				topicId: topic.id,
				title: topic.title,
				kind: item.kind,
				text: item.text,
				refs,
			});
		}
		for (const entry of entries)
			insertTopicEntry(db, conversationId, through, entry);
		if (redo)
			settledRevisits(
				db,
				conversationId,
				[...sources.values()].map((ref) => ref.id),
			);
		advanceTopics(db, conversationId, through);
		return { status: "applied", count: entries.length } as const;
	}

	return {
		attach(next: Protection) {
			protection = next;
		},
		start(db: Database, conversationId: string, from: string | undefined) {
			if (protection?.ready(db) && topicPosition(db, conversationId) === null) {
				const head = outboxHead(db);
				advanceTopics(db, conversationId, from ? 0 : head, from ? head : null);
			}
		},
		inspect(
			db: Database,
			conversationId: string,
			from: string | undefined,
			options: TopicBatchOptions,
			mutate: boolean,
		) {
			const { batch, maintenance } = scanTopicBatch(
				db,
				conversationId,
				from,
				options,
				mutate,
				protection,
				read,
			);
			return { ready: batch !== null, maintenance };
		},
		prepare,
		adopt,
		backlog(db: Database, conversationId: string, from: string | undefined) {
			const saved = topicPosition(db, conversationId);
			const head = outboxHead(db);
			const after = saved?.seq ?? (from ? 0 : head);
			return {
				...topicBacklog(
					db,
					conversationId,
					after,
					saved ? (saved.backfillEnd ?? 0) : from ? head : 0,
					from,
				),
				hasRevisits: revisitTopics(db, conversationId).length > 0,
			};
		},
		pending(db: Database, conversationId: string, from: string | undefined) {
			const saved = topicPosition(db, conversationId);
			return (
				protection?.ready(db) &&
				(saved === null ||
					hasTopicChanges(db, conversationId, saved.seq) ||
					revisitTopics(db, conversationId).length > 0) &&
				(!from || Number.isFinite(Date.parse(from)))
			);
		},
		purge: purgeTopics,
		list(conversationId: string) {
			return store.readSnapshot((db) =>
				protection?.enabled(conversationId) && protection.ready(db)
					? visible(db, conversationId, 120).map(({ refs, ...entry }) => ({
							...entry,
							sources: refs.map((ref) => {
								const found = read(db, conversationId, ref.id)!;
								return {
									id: ref.id,
									at: found.message.createdAt,
									text: found.message.text.slice(ref.start, ref.end),
								};
							}),
						}))
					: [],
			);
		},
	};
}
