import {
	dependentAnswers,
	teachingMessages,
	recordsForMessages,
} from "../repository/agent-facts";
import { listAllState } from "./state-snapshot";
import type { Database } from "bun:sqlite";
import { CONTRACT_VERSIONS, LIMITS_LIFECYCLE } from "eumenes-memory";
import type { AccessContext } from "eumenes-memory";
import {
	applyForget,
	planForget,
	readStateFact,
	getForgetReceipt,
} from "eumenes-memory/sqlite";
import type { ConversationService } from "../../conversation";
import type { ContinuityService } from "../../continuity";
import {
	FORGET_MAX_ITEMS,
	PROFILE_SCOPE,
	type ForgetDerived,
	type ForgetInput,
	type ForgetOutcome,
	type ForgetPurge,
} from "../contracts";
import {
	blockedAmong,
	bumpForgetSeq,
	deleteProvenance,
	deleteTendenciesByEvidence,
	deleteTendenciesOfTombstonedCandidates,
	deleteTurnVectors,
	insertBlocks,
	markBlockApplied,
	mergeNeighbours,
	seedFenceForItems,
	SEED_IMPORT_FENCE,
} from "../repository";
import type { ContextWindowStore } from "./context-window";
import {
	candidatesOfFacts,
	excludedCandidateIds,
	factKey,
} from "./candidate-closure";
import { appendJournal, hostIntentOf, type ForgetIntent } from "./journal";

const VERSION = 1 as const;
const STATE_ID = /^state:[0-9a-f]{64}$/;

/** What forgetting needs from the memory service around it. */
export type ForgetDeps = {
	/** The forget journal: every line is a library entry; memory's own intent rides in its `hostIntent`. */
	journalPath: string;
	/** The message ids the journal hides, held in process (memory adds to it as soon as a line is written). */
	journalBlocked: Set<string>;
	access: (db: Database, purpose: string) => AccessContext;
	atMs: () => number;
	clock: () => string;
	windows: ContextWindowStore;
	conversation: ConversationService;
	continuity: ContinuityService;
	/** Memory is usable (its journals are consistent). */
	ready: () => boolean;
	/** Removes the usage receipts that name any of the items. */
	purgeUsageFor: (db: Database, itemIds: Iterable<string>) => void;
	beforeForget?(db: Database, itemIds: readonly string[]): void;
	/** The derived-data purges other domains registered (the steward's decisions and inbox). */
	purgeHooks: ReadonlyArray<(db: Database, purge: ForgetPurge) => void>;
	planHooks?: ReadonlyArray<
		(
			db: Database,
			input: {
				messageIds: readonly string[];
				itemIds: readonly string[];
				derived?: ForgetDerived;
			},
		) => ForgetDerived
	>;
};

/** A record of string lists; memory checks the shape only, never the meaning. */
function isDerived(value: unknown): value is ForgetDerived {
	if (typeof value !== "object" || value === null || Array.isArray(value))
		return false;
	return Object.entries(value).every(
		([key, ids]) =>
			key !== "" &&
			Array.isArray(ids) &&
			ids.every((id) => typeof id === "string" && id !== ""),
	);
}

function refuse(code: string): never {
	throw new Error(code);
}

/** Every State item of the profile, inactive and excluded ones too: forgetting must not overlook an excluded item. */
function everyState(db: Database, accessContext: AccessContext) {
	const listed = listAllState(db, {
		contractVersion: VERSION,
		access: accessContext,
		scopeKey: PROFILE_SCOPE,
		includeInactive: true,
		includeExcluded: true,
	});
	if (listed.status !== "ok") return refuse("memory_blocked");
	return listed.items;
}

/**
 * The candidates (L1) that go with these items and messages: those of the same facts, promoted into the items, or
 * standing on one of the messages, and the ones an immediate exclusion hid (a forget in flight excluded them, and a
 * listing no longer shows them).
 */
function candidatesOf(
	db: Database,
	accessContext: AccessContext,
	itemIds: readonly string[],
	messageIds: readonly string[],
): string[] {
	if (itemIds.length === 0 && messageIds.length === 0) return [];
	const wanted = new Set(itemIds);
	const facts = new Set(
		everyState(db, accessContext)
			.filter((item) => wanted.has(item.itemId))
			.map(factKey),
	);
	return [
		...new Set([
			...candidatesOfFacts(
				db,
				accessContext,
				facts,
				wanted,
				new Set(messageIds),
			).map((candidate) => candidate.candidateId),
			...excludedCandidateIds(db, accessContext),
		]),
	];
}

function deleteTurnVectorsOf(db: Database, messageIds: string[]): number {
	const present = messageIds.filter(
		(id) =>
			db
				.query("SELECT 1 FROM memory_turn_vector WHERE message_id = ?")
				.get(id) != null,
	);
	deleteTurnVectors(db, present);
	return present.length;
}
/** Library lifecycle targets for State and host-derived Records share the same journal. */
function forgetTargets(
	itemIds: readonly string[],
	intent: ForgetIntent | null,
	candidateIds: readonly string[],
): import("eumenes-memory/sqlite").ForgetTarget[] {
	return [
		...itemIds.map((itemId) => ({
			type: "state_item" as const,
			itemId,
			scopeKey: PROFILE_SCOPE,
		})),
		...(intent?.derived?.["memory.records"] ?? []).map((recordId) => ({
			type: "record" as const,
			recordId,
			scopeKey: PROFILE_SCOPE,
		})),
		...candidateIds.map((candidateId) => ({
			type: "candidate" as const,
			candidateId,
			scopeKey: PROFILE_SCOPE,
		})),
	];
}

/** The runs that excluded these items (the library's change feed names the run of each exclusion). */
function excludingRuns(db: Database, itemIds: readonly string[]): string[] {
	if (itemIds.length === 0) return [];
	return (
		db
			.query(
				`SELECT DISTINCT source_run_id AS id FROM memory_change
				 WHERE change_kind = 'excluded' AND target_type = 'state_item' AND source_run_id IS NOT NULL
				 AND target_id IN (SELECT value FROM json_each(?))`,
			)
			.all(JSON.stringify(itemIds)) as Array<{ id: string }>
	).map((row) => row.id);
}

/**
 * What the continuity domain derived from forgotten messages or items: plans and question-ledger entries, and the
 * tendencies built on plans, items or messages. A plan keeps the id of the note it was moved from, so tendencies
 * written before the move are matched too. Returns whether anything was deleted.
 */
function deleteContinuityDerived(
	db: Database,
	continuity: ContinuityService,
	purge: { messageIds: readonly string[]; itemIds: readonly string[] },
): boolean {
	const derived = continuity.deleteDerivedBySourcesInTransaction(db, {
		messageIds: purge.messageIds,
		memoryItemIds: purge.itemIds,
	});
	const tendencies =
		deleteTendenciesByEvidence(db, "continuity", derived.planIds) +
		deleteTendenciesByEvidence(db, "state", purge.itemIds) +
		deleteTendenciesByEvidence(db, "message", purge.messageIds) +
		deleteTendenciesOfTombstonedCandidates(db);
	return (
		derived.planIds.length > 0 ||
		derived.questionIds.length > 0 ||
		tendencies > 0
	);
}

/** The non-forgotten versions of the fact, from oldest to newest. */
function factItems(db: Database, access: AccessContext, itemId: string) {
	const fact = readStateFact(db, {
		contractVersion: VERSION,
		access,
		scopeKey: PROFILE_SCOPE,
		itemId,
	});
	return fact.status === "ok" ? fact.itemIds : null;
}

/** The run partners (B3): everything the run of each message produced. */
function withPartners(
	conversation: ConversationService,
	db: Database,
	messageIds: Iterable<string>,
): string[] {
	const all = new Set<string>();
	for (const id of messageIds) {
		const found = conversation.messageInTransaction(db, id);
		if (!found) continue;
		all.add(id);
		if (found.message.runId)
			for (const entry of conversation.messagesOfRunInTransaction(
				db,
				found.message.conversationId,
				found.message.runId,
			))
				all.add(entry.message.id);
	}
	return [...all];
}

function agentForgetScope(
	db: Database,
	conversation: ConversationService,
	input: ForgetInput,
	evidence: readonly string[],
) {
	const originals = withPartners(conversation, db, evidence);
	const records =
		input.derived?.["memory.agent.selection"] ??
		recordsForMessages(db, originals);
	if (!records.length) return { messageIds: originals, records };
	// Closing one fact must cover older statements too, without recursively forgetting an independent sibling.
	const messageIds = [
		...new Set([
			...originals,
			...withPartners(conversation, db, teachingMessages(db, records)),
			...dependentAnswers(db, records),
		]),
	];
	return { messageIds, records };
}
export function createForget(deps: ForgetDeps) {
	const { access, atMs, windows, conversation, continuity } = deps;

	const factOf = (db: Database, itemId: string) =>
		factItems(db, access(db, "memory.forget"), itemId);

	/**
	 * Adds the items and everything that must go with them to `into`: every version of each fact, and (transitively)
	 * the items they were merged from or into. A requested item that is unknown is refused; one found through the
	 * lineage that is already gone is skipped.
	 */
	function expandItems(
		db: Database,
		ids: Iterable<string>,
		into: Set<string>,
		requested: boolean,
	) {
		const stack = [...ids].map((id) => ({ id, requested }));
		const explored = new Set<string>();
		while (stack.length > 0) {
			const next = stack.pop() as { id: string; requested: boolean };
			const fact = factOf(db, next.id);
			if (!fact) {
				if (next.requested) refuse("invalid_memory_item");
				continue;
			}
			for (const member of fact) {
				into.add(member);
				if (explored.has(member)) continue;
				explored.add(member);
				for (const neighbour of mergeNeighbours(db, member))
					stack.push({ id: neighbour, requested: false });
			}
		}
	}

	/**
	 * Plan -> forget journal (fsync) -> apply, in the writer transaction. The items go in entries of at most
	 * `maxJournalTargets`; the intent (when given) rides on the first entry, so it is in the hash chain before
	 * anything is deleted. One forget is one journal line (and one fsync) unless it has more items than that.
	 * `onJournaled` is told before each line is written. Returns the first entry's forgetId.
	 */
	function forgetItems(
		db: Database,
		itemIds: readonly string[],
		intent: ForgetIntent | null,
		onJournaled: () => void,
		protect = false,
	): { forgetId: string; forgetIds: string[]; completed: boolean } {
		const max = LIMITS_LIFECYCLE.maxJournalTargets;
		const targets = forgetTargets(
			itemIds,
			intent,
			candidatesOf(
				db,
				access(db, "memory.forget"),
				itemIds,
				intent?.messageIds ?? [],
			),
		);
		const chunks: (typeof targets)[] = [];
		for (let i = 0; i < targets.length; i += max)
			chunks.push(targets.slice(i, i + max));
		if (chunks.length === 0) {
			if (intent === null) return refuse("invalid_forget");
			chunks.push([]);
		}
		const hostIntent = intent === null ? null : hostIntentOf(intent);
		// The whole intent rides on one line: one too large for it is refused before anything is journaled (counted
		// as the library counts it, before dedupe).
		if (
			hostIntent !== null &&
			Object.values(hostIntent).reduce((n, ids) => n + ids.length, 0) >
				LIMITS_LIFECYCLE.maxHostIntentIds
		)
			return refuse("forget_limit");
		let forgetId: string | null = null;
		const forgetIds: string[] = [];
		let completed = true;
		for (const [index, chunk] of chunks.entries()) {
			const planned = planForget(db, {
				contractVersion: CONTRACT_VERSIONS.lifecycle,
				access: access(db, "memory.forget"),
				...(chunk.length > 0
					? {
							targets: chunk,
						}
					: {}),
				...(index === 0 && hostIntent !== null ? { hostIntent } : {}),
				clock: { atMs: atMs() },
			});
			if (planned.status !== "planned") return refuse("invalid_memory_item");
			if (protect && index === 0) deps.beforeForget?.(db, itemIds);
			onJournaled();
			if (index === 0 && intent !== null)
				for (const id of intent.messageIds) deps.journalBlocked.add(id);
			appendJournal(deps.journalPath, planned.plan.entry);
			const applied = applyForget(db, {
				contractVersion: CONTRACT_VERSIONS.lifecycle,
				entry: planned.plan.entry,
				clock: { atMs: atMs() },
			});
			forgetId ??= planned.plan.entry.forgetId;
			forgetIds.push(planned.plan.entry.forgetId);
			completed = applied.completed && completed;
		}
		if (itemIds.length > 0) {
			deps.purgeUsageFor(db, itemIds);
			windows.recordImmediateInTransaction(db, "state_forget", null);
			// The rendered windows still hold the forgotten text.
			windows.purgeInTransaction(db);
		}
		return { forgetId: forgetId as string, forgetIds, completed };
	}

	/** The messages the versions of these items stand on (B1), read before the forget removes their provenance. */
	function evidenceMessages(
		db: Database,
		itemIds: ReadonlySet<string>,
	): string[] {
		return everyState(db, access(db, "memory.forget"))
			.filter((item) => itemIds.has(item.itemId))
			.flatMap((item) =>
				item.evidence
					.filter((ref) => ref.namespace === "conversation")
					.map((ref) => ref.id),
			);
	}

	/**
	 * Section 6.2, step 4: everything derived from the forgotten items and messages. Idempotent, so a restart can
	 * run it again for a journal line. Returns whether it changed anything the next prompt could show.
	 */
	function purgeDerivedInTransaction(
		db: Database,
		purge: Omit<ForgetPurge, "derived"> & {
			forgetId: string;
			forgetIds?: readonly string[];
			derived?: ForgetDerived;
		},
	): boolean {
		const now = deps.clock();
		let changed = false;
		// Blocked messages: only messages that exist (a restored older database may lack the newest ones).
		const existing = purge.messageIds.filter((id) =>
			conversation.messageInTransaction(db, id),
		);
		const already = blockedAmong(db, existing);
		const fresh = existing.filter((id) => !already.has(id));
		if (fresh.length > 0) changed = true;
		insertBlocks(
			db,
			existing.map((id) => ({
				messageId: id,
				conversationId:
					conversation.messageInTransaction(db, id)?.message.conversationId ??
					purge.conversationId,
				reason: "forgotten" as const,
				forgetId: purge.forgetId,
			})),
			now,
		);
		if (deleteContinuityDerived(db, continuity, purge)) changed = true;
		deleteProvenance(db, purge.itemIds);
		if (deleteTurnVectorsOf(db, existing) > 0) changed = true;
		// The active short-term memory (section 13): every event that showed one of them keeps only that it
		// existed, and every episode summary that stood on one becomes an unsummarized range. This is the forget
		// only: blocking a specialist session's messages never comes here.
		if (
			continuity.events.forgetMessagesInTransaction(db, purge.messageIds, now)
				.length > 0
		)
			changed = true;
		deps.purgeUsageFor(db, purge.itemIds);
		const exceptSubjects = excludingRuns(db, purge.itemIds);
		for (const hook of deps.purgeHooks)
			hook(db, {
				itemIds: purge.itemIds,
				messageIds: existing,
				conversationId: purge.conversationId,
				...(exceptSubjects.length > 0 ? { exceptSubjects } : {}),
				derived: purge.derived ?? {},
				forgetIds: purge.forgetIds ?? [purge.forgetId],
			});
		// This line's purge is in the database now; a restored older database lacks the mark and runs it again.
		markBlockApplied(db, purge.forgetId, now);
		return changed;
	}
	return {
		factOf,
		expandItems,
		forgetItems,
		purgeDerivedInTransaction,
		/**
		 * Section 6.2: one forget journal line (the State items and memory's intent in its `hostIntent`) ->
		 * apply -> forget_seq -> derived data. `onJournaled` is told before the line is written: from then on a
		 * failure may leave a journal ahead of the database, which the next recovery completes.
		 */
		forgetInTransaction(
			db: Database,
			input: ForgetInput,
			onJournaled: () => void,
			/** false: the closure delete of an exclusion, whose items are every version of what was asked (no count limit). */
			bounded = true,
		): ForgetOutcome {
			if (!deps.ready()) return refuse("memory_unavailable");
			let derived = input.derived;
			if (derived !== undefined && !isDerived(derived))
				return refuse("invalid_forget");
			if (
				input.conversationId === "" ||
				(input.itemIds.length === 0 &&
					input.messageIds.length === 0 &&
					!Object.values(derived ?? {}).some((ids) => ids.length > 0))
			)
				return refuse("invalid_forget");
			if (bounded && input.itemIds.length > FORGET_MAX_ITEMS)
				return refuse("forget_limit");
			const itemIds = new Set<string>();
			for (const requested of input.itemIds)
				if (!STATE_ID.test(requested)) return refuse("invalid_memory_item");
			expandItems(db, input.itemIds, itemIds, true);
			const seedDigest = seedFenceForItems(db, itemIds);
			if (seedDigest)
				derived = { ...derived, [SEED_IMPORT_FENCE]: [seedDigest] };
			// The evidence of the items (B1) and the exchange partners (B3) are blocked. Other items that rest on the
			// same messages stay: they are facts the user did not ask to forget (the message only leaves the context).
			const { messageIds, records } = agentForgetScope(
				db,
				conversation,
				input,
				[...evidenceMessages(db, itemIds), ...input.messageIds],
			);
			for (const plan of deps.planHooks ?? []) {
				const planned = plan(db, {
					messageIds,
					itemIds: [...itemIds],
					derived: records.length
						? { ...input.derived, "memory.agent.selection": records }
						: input.derived,
				});
				if (!isDerived(planned)) return refuse("invalid_forget");
				for (const [key, ids] of Object.entries(planned))
					derived = {
						...derived,
						[key]: [...new Set([...(derived?.[key] ?? []), ...ids])],
					};
			}
			const intent: ForgetIntent = {
				conversationId: input.conversationId,
				messageIds,
				itemIds: [...itemIds],
				...(derived !== undefined ? { derived } : {}),
			};
			const forgotten = forgetItems(
				db,
				intent.itemIds,
				intent,
				onJournaled,
				true,
			);
			bumpForgetSeq(db);
			windows.recordImmediateInTransaction(db, "state_forget", null);
			purgeDerivedInTransaction(db, {
				forgetId: forgotten.forgetId,
				forgetIds: forgotten.forgetIds,
				conversationId: input.conversationId,
				itemIds: intent.itemIds,
				messageIds,
				derived,
			});
			windows.purgeInTransaction(db);
			return {
				forgetId: forgotten.forgetId,
				blockedMessageIds: messageIds,
				forgottenItemIds: intent.itemIds,
				completed: forgotten.forgetIds.every((forgetId) => {
					const receipt = getForgetReceipt(db, {
						contractVersion: CONTRACT_VERSIONS.lifecycle,
						access: access(db, "memory.forget"),
						forgetId,
					});
					return receipt.status === "found" && receipt.receipt.completed;
				}),
			};
		},
	};
}
