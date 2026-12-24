import {
	agentFactsMigration,
	agentFormsMigration,
} from "../repository/agent-facts";
import { hostInputsMigration } from "../repository/host-inputs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrations as memoryPackageMigrations } from "eumenes-memory/sqlite";
import { configureLogging } from "../../../infrastructure/logger";
import { openStore, type SqliteStore } from "../../../infrastructure/sqlite";
import {
	migration as conversationMigration,
	avatarMotionMigration,
	answerDeliveryMigration,
	outboxMigration,
	retractionMigration,
	createConversationService,
} from "../../conversation";
import {
	type PlanKind,
	migration as continuityMigration,
	shortTermMigration,
	itemSourceMigration,
	eventsMigration,
	plansMigration,
	shortTermToPlansMigration,
} from "../../continuity";
import { createContinuityFixture as createContinuityService } from "../../../application/world/state-services.fixture";
import {
	agentHardeningMigration,
	turnVectorsMigration,
	stewardLedgersMigration,
	forgetClosureMigration,
	seedImportMigration,
	contextWindowMigration,
	createMemoryService,
	migration,
} from "..";
import {
	specialistBlockReasonMigration,
	executionReferencesMigration,
	retireExchangeLedgerMigration,
	immediateLayerMigration,
	tendencyRunMigration,
	explicitRequestedMigration,
	itemMarksMigration,
	inputBudgetMigration,
} from "../repository";
import type {
	CurationItem,
	CurationResult,
	MemoryEmbed,
	MemoryItemDto,
} from "../contracts";
import type { MemoryService } from "../service";

/** Every migration the memory domain needs, in dependency order (the tests open their stores with it). */
export const memoryTestMigrations = [
	conversationMigration,
	avatarMotionMigration,
	answerDeliveryMigration,
	outboxMigration,
	retractionMigration,
	continuityMigration,
	shortTermMigration,
	itemSourceMigration,
	eventsMigration,
	plansMigration,
	shortTermToPlansMigration,
	migration,
	contextWindowMigration,
	agentHardeningMigration,
	turnVectorsMigration,
	stewardLedgersMigration,
	forgetClosureMigration,
	seedImportMigration,
	specialistBlockReasonMigration,
	executionReferencesMigration,
	...memoryPackageMigrations,
	hostInputsMigration,
	agentFactsMigration,
	agentFormsMigration,
	immediateLayerMigration,
	tendencyRunMigration,
	explicitRequestedMigration,
	itemMarksMigration,
	inputBudgetMigration,
	// Last, so a test that opens a database without it (the earlier design's) keeps every other position.
	retireExchangeLedgerMigration,
];

/** What a test saves: the old manual call's fields, written through the steward's save contract as an explicit request. */
export type SeedInput = {
	conversationId: string;
	messageId: string;
	quote?: string | null;
	kind: "preference" | "personal_fact" | "constraint" | "habit";
	semanticKey: string;
	text: string;
	polarity?: "affirmed" | "negated";
	validFrom?: string;
	validUntil?: string;
	/** false: written as the steward's own inference. */
	explicit?: boolean;
};
/** Saves one State item and returns it; a rejected element is a test error. */
export async function saveItem(
	store: SqliteStore,
	memory: MemoryService,
	input: SeedInput,
): Promise<MemoryItemDto> {
	const [result] = await store.write((db) =>
		memory.applyCurationInTransaction(db, {
			conversationId: input.conversationId,
			items: [
				{
					op: "remember",
					kind: input.kind,
					key: input.semanticKey,
					text: input.text,
					negated: input.polarity === "negated",
					messageId: input.messageId,
					quote: input.quote ?? null,
					...(input.validFrom ? { validFrom: input.validFrom } : {}),
					...(input.validUntil ? { validUntil: input.validUntil } : {}),
					explicit: input.explicit !== false,
				},
			],
		}),
	);
	if (!result || result.status !== "applied")
		throw new Error(`curation rejected: ${JSON.stringify(result)}`);
	const item = memory.list(true).find((entry) => entry.id === result.id);
	if (!item) throw new Error("saved item not listed");
	return item;
}

/** A memory service on a real database, with no queue and no inference. */
export async function setupMemory(
	options: {
		clock?: string;
		embed?: MemoryEmbed;
		observedSources?: ReadonlyMap<string, string>;
		extraMigrations?: Parameters<typeof openStore>[1];
	} = {},
) {
	configureLogging({ level: "silent" });
	const dir = mkdtempSync(join(tmpdir(), "eumenes-memory-fixture-"));
	const store: SqliteStore = openStore(join(dir, "db.sqlite3"), [
		...memoryTestMigrations,
		...(options.extraMigrations ?? []),
	]);
	const time = { now: options.clock ?? "2026-10-13T12:00:00.000Z" };
	const clock = () => time.now;
	let counter = 0;
	const conversation = createConversationService(store);
	const continuity = createContinuityService(store, clock);
	const memory = createMemoryService(store, conversation, continuity, {
		journalPath: join(dir, "journal.jsonl"),
		clock,
		id: () => `id-${++counter}`,
		observedSources: options.observedSources,
		...(options.embed ? { embed: () => options.embed } : {}),
	});
	if (!(await memory.recover()).healthy) throw new Error("memory_not_healthy");
	let messages = 0;
	const harness = {
		dir,
		store,
		time,
		conversation,
		continuity,
		memory,
		/** Adds a message of the conversation; user messages get a run id of their own. */
		async say(
			role: "user" | "assistant",
			text: string,
			conversationId = "c1",
			runId?: string,
		) {
			const id = `m${++messages}`;
			await conversation.append({
				id,
				conversationId,
				role,
				text,
				createdAt: time.now,
				runId: runId ?? (role === "user" ? `run-${id}` : null),
			});
			return id;
		},
		/**
		 * What the dialogue records for a run: the messages and their `said` events (handled, in the log). Returns
		 * the message ids and the event seqs.
		 */
		async exchange(user: string, answer: string | null, conversationId = "c1") {
			const runId = `run-x${messages + 1}`;
			const userId = await harness.say("user", user, conversationId, runId);
			const answerId =
				answer === null
					? null
					: await harness.say("assistant", answer, conversationId, runId);
			const seqs = await store.write((db) => {
				const said = [
					{ by: "user" as const, id: userId, text: user },
					...(answerId === null
						? []
						: [{ by: "agent" as const, id: answerId, text: answer! }]),
				];
				return said.map(
					(entry) =>
						continuity.events.appendInTransaction(db, {
							conversationId,
							at: time.now,
							type: "said",
							by: entry.by,
							fields: { text: entry.text },
							messageIds: [entry.id],
						}).event.seq,
				);
			});
			return { userId, answerId, runId, seqs };
		},
		window: (conversationId = "c1") =>
			store.write((db) => {
				const window = memory.windowForRunInTransaction(db, conversationId);
				if (!window) throw new Error("memory off");
				return window;
			}),
		/** Registers State through the API (a user-confirmed item with no provenance). */
		async seed(
			text: string,
			semanticKey: string,
			quote = text,
			kind: "preference" | "habit" = "preference",
		) {
			const messageId = await harness.say("user", `${text}。`, "seed");
			return saveItem(store, memory, {
				conversationId: "seed",
				messageId,
				quote,
				kind,
				semanticKey,
				text,
			});
		},
		/**
		 * A plan (L3), written the way the background recorder writes one: it rests on messages (by default one
		 * that need not exist).
		 */
		plan: (
			conversationId: string,
			input: {
				kind: PlanKind;
				text: string;
				dueAt?: string | null;
				messageIds?: readonly string[];
			},
		) =>
			store.write((db) =>
				continuity.plans.addInTransaction(db, {
					conversationId,
					kind: input.kind,
					text: input.text,
					...(input.dueAt === undefined ? {} : { dueAt: input.dueAt }),
					evidence: {
						messages: (input.messageIds ?? ["plan-source"]).map(
							(messageId) => ({ messageId }),
						),
					},
				}),
			),
		/** Closes a plan at the revision the caller saw. */
		closePlan: (id: string, revision: number) =>
			store.write((db) =>
				continuity.plans.closeInTransaction(db, id, {
					evidence: { messages: [{ messageId: "plan-source" }] },
					expectedRevision: revision,
				}),
			),
		/** Saves one item (see `saveItem`). */
		remember: (input: SeedInput) => saveItem(store, memory, input),
		/** The steward's save, element by element. */
		curate: (
			items: CurationItem[],
			conversationId = "c1",
		): Promise<CurationResult[]> =>
			store.write((db) =>
				memory.applyCurationInTransaction(db, { conversationId, items }),
			),
		/** Stops one item (a steward decision), at the revision the caller saw. */
		async stop(id: string, revision: number) {
			const [result] = await harness.curate([
				{ op: "stop", itemId: id, revision },
			]);
			if (!result || result.status !== "applied")
				throw new Error(`stop rejected: ${JSON.stringify(result)}`);
			return memory.list(true).find((entry) => entry.id === id)!;
		},
		/** Forgets items (and, when given, messages) the way the steward does. */
		forget: (
			itemIds: string[],
			messageIds: string[] = [],
			conversationId = "c1",
		) => memory.forget({ conversationId, itemIds, messageIds }),
		async close() {
			await store.close().catch(() => {});
			rmSync(dir, { recursive: true, force: true });
		},
	};
	return harness;
}
export type MemoryHarness = Awaited<ReturnType<typeof setupMemory>>;
