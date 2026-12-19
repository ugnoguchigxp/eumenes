import type { Database } from "bun:sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import type { ConversationSourceState } from "../contracts";
import type { TopicReference } from "../contracts/topics";
import { outboxHead } from "../repository";
import {
	advanceTopics,
	deferTopicSource,
	revisitTopics,
	settledRevisits,
	topicChanges,
	topicPosition,
} from "../repository/topics";

type TopicBatchProtection = {
	ready(db: Database): boolean;
	blocked(db: Database, ids: readonly string[]): ReadonlySet<string>;
};
type TopicSourceReader = (
	db: Database,
	conversationId: string,
	id: string,
) => Extract<ConversationSourceState, { state: "available" }> | null;

export type TopicBatchOptions = {
	maxUtterances?: number;
	isHeld?(key: string): boolean;
	holdOversize?(key: string): void;
};

export function scanTopicBatch(
	db: Database,
	conversationId: string,
	from: string | undefined,
	options: TopicBatchOptions | undefined,
	mutate: boolean,
	protection: TopicBatchProtection | undefined,
	read: TopicSourceReader,
) {
	let maintenance = false;
	if (!protection?.ready(db)) return { batch: null, maintenance };
	const maxItems = Math.max(1, Math.min(8, options?.maxUtterances ?? 8));
	const saved = topicPosition(db, conversationId);
	const head = outboxHead(db);
	let after = saved?.seq ?? (from ? 0 : head);
	const backfillEnd = saved ? saved.backfillEnd : from ? head : null;
	const historical = backfillEnd !== null && after < backfillEnd;
	const throughLimit = historical ? backfillEnd : head;
	if (!saved) {
		maintenance = true;
		if (mutate) advanceTopics(db, conversationId, after, backfillEnd);
	}

	type Event = ReturnType<typeof topicChanges>[number];
	const scan = (page: Event[], redo: boolean) => {
		const blocked = protection!.blocked(
			db,
			page.map((item) => item.sourceId),
		);
		const sources = new Map<string, TopicReference>();
		const utterances: Array<{ ref: string; speaker: string; text: string }> =
			[];
		const targetKeys: string[] = [];
		let bytes = 0;
		let through = after;
		for (const event of page) {
			const found =
				!blocked.has(event.sourceId) &&
				(redo ||
					!historical ||
					!from ||
					Date.parse(event.occurredAt) >= Date.parse(from))
					? read(db, conversationId, event.sourceId)
					: null;
			if (
				!found ||
				found.revision !== event.revision ||
				found.digest !== event.digest ||
				!found.message.text
			) {
				if (redo) {
					maintenance = true;
					if (mutate) settledRevisits(db, conversationId, [event.sourceId]);
				}
				through = event.seq;
				continue;
			}
			const key = sha256Hex(
				JSON.stringify([event.sourceId, found.revision, found.digest]),
			);
			const size = Buffer.byteLength(found.message.text);
			const held = options?.isHeld?.(key);
			if (held || size > 24 * 1024) {
				if (utterances.length) break;
				if (!held && options?.holdOversize) {
					maintenance = true;
					if (mutate) options.holdOversize(key);
				}
				if (!held && !options?.holdOversize) break;
				if (!redo) {
					// Preserve the source for retry on a new route or revision before passing it.
					maintenance = true;
					if (mutate) deferTopicSource(db, conversationId, event.sourceId);
					through = event.seq;
				}
				continue;
			}
			if (bytes + size > 24 * 1024 || utterances.length >= maxItems) break;
			if (!utterances.length && through > after) {
				maintenance = true;
				if (mutate) advanceTopics(db, conversationId, through);
				after = through;
			}
			const ref = `e${sources.size + 1}`;
			sources.set(ref, {
				id: event.sourceId,
				revision: found.revision,
				digest: found.digest,
				start: 0,
				end: found.message.text.length,
			});
			utterances.push({
				ref,
				speaker: event.speaker,
				text: found.message.text,
			});
			targetKeys.push(key);
			bytes += size;
			through = event.seq;
		}
		if (sources.size)
			return {
				conversationId,
				after,
				through,
				sources,
				utterances,
				redo,
				targetKeys,
			};
		if (!redo && through > after) {
			maintenance = true;
			if (mutate) advanceTopics(db, conversationId, through);
		}
		return null;
	};

	const revisits = revisitTopics(db, conversationId).flatMap((id): Event[] => {
		const current = read(db, conversationId, id);
		if (!current) {
			maintenance = true;
			if (mutate) settledRevisits(db, conversationId, [id]);
			return [];
		}
		return [
			{
				seq: after,
				sourceId: id,
				revision: current.revision,
				digest: current.digest,
				occurredAt: current.message.createdAt,
				speaker: current.message.role,
			},
		];
	});
	const revisited = scan(revisits, true);
	if (revisited) return { batch: revisited, maintenance };

	const page = topicChanges(db, conversationId, after, throughLimit);
	if (!page.length && throughLimit > after) {
		maintenance = true;
		if (mutate) advanceTopics(db, conversationId, throughLimit);
	}
	const batch = scan(page, false);
	return { batch, maintenance };
}
