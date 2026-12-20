import { backfillSourceEvents } from "../repository/source-backfill";
import { type AttachmentStored, createAttachments } from "./attachments";
import { hasImageInputs, linkAttachments } from "../repository/attachments";
import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { AvatarMotion, SpeechDelivery } from "../../delivery";
import {
	CONVERSATION_DEFAULT_PRINCIPAL,
	CONVERSATION_DEFAULT_SCOPE,
	type ChangeResult,
	type Conversation,
	type ConversationSourceState,
	type Message,
	type OutboxEvent,
} from "../contracts";
import {
	appendMessage,
	correctMessage,
	moveMessageRun,
	ensureConversation,
	getMessage,
	latestOrdinal,
	listMessages,
	userMessagesByText,
	messageWithDelivery,
	messagesAfter,
	messagesOfRun,
	messagesBefore,
	nthLatestUserOrdinal,
	tailMessages,
	latestEvent,
	listOutbox,
	outboxHead,
	outboxReady,
	retractionReady,
	revision,
	recordAnswerMotion,
	recordAnswerDelivery,
	retractMessage,
	sourceState,
	type OutboxOptions,
} from "../repository";

import {
	appendState,
	appendUtterance,
	attachToolCalls,
	bindCodexThread,
	invalidateCorrectedSummaries,
	correctUtterances,
	reviseUtterance,
	dropStates,
	latestState,
	latestUtterances,
	latestReplyWithTool,
	markCutDue,
	readCut,
	recordScreenOutcome,
	screenMessageIds,
	markScreenResult,
	retractUtterances,
	utterancesAfter,
	utterancesByMessageIds,
	writeCut,
} from "../repository/input";
import {
	activateStagedSummary,
	activeSummary,
	clearStagedSummaries,
	clearSummaries,
	replaceActiveSummary,
	retractSummariesBySourceRefs,
	saveStagedSummary,
	stagedSummary,
} from "../repository/summaries";
import { createHistory } from "./history";
import { createTopics } from "./topics";
import { sourceContext } from "./source-context";
import { historyRange } from "../repository/history";
import { imageReferences } from "./image-context";
import { recordImageAnswer } from "../repository/image-answers";
import type { HistoryOwner } from "../contracts/history";

/** Upper bound of messages returned by `get` (newest kept). */
const GET_MESSAGE_LIMIT = 200;

export type ConversationServiceOptions = {
	reportIdsInTransaction?: (
		db: Database,
		conversationId: string,
		ids: readonly string[],
	) => ReadonlySet<string>;
	/** Principal / scope recorded on outbox events and source states. */
	principal?: string;
	scopeKey?: string;
	/** Fail instead of skipping the outbox when its migration is missing. */
	requireOutbox?: boolean;
	clock?: () => string;
	/** Told after each attachment upload is stored. */
	attachmentStored?: AttachmentStored;
};

function retractSummariesAndMarkCut(
	db: Database,
	sourceRefs: readonly string[],
	at: string,
) {
	const affected = retractSummariesBySourceRefs(db, sourceRefs, at);
	for (const conversationId of affected)
		markCutDue(db, conversationId, "forget");
	return affected;
}

function readConversation(
	store: SqliteStore,
	serviceOptions: ConversationServiceOptions,
) {
	return function get(
		id: string,
		options?: { includeDisplay?: boolean },
	): Conversation {
		return store.read((db) => {
			const { messages, hasMore } = tailMessages(
				db,
				id,
				GET_MESSAGE_LIMIT,
				options?.includeDisplay,
			);
			if (options?.includeDisplay && serviceOptions.reportIdsInTransaction) {
				const ids = serviceOptions.reportIdsInTransaction(
					db,
					id,
					messages.filter((m) => m.role === "assistant").map((m) => m.id),
				);
				for (const m of messages) if (ids.has(m.id)) m.hasReport = true;
			}
			return {
				id,
				revision: revision(db, id),
				messages,
				...(hasMore ? { hasMore: true } : {}),
			};
		});
	};
}

export function createConversationService(
	store: SqliteStore,
	serviceOptions: ConversationServiceOptions = {},
) {
	const outbox: OutboxOptions = {
		principal: serviceOptions.principal ?? CONVERSATION_DEFAULT_PRINCIPAL,
		scopeKey: serviceOptions.scopeKey ?? CONVERSATION_DEFAULT_SCOPE,
		required: serviceOptions.requireOutbox ?? false,
	};
	const clock = serviceOptions.clock ?? (() => new Date().toISOString());
	const history = createHistory(() => Date.parse(clock()), outbox);
	const topics = createTopics(store, (db, id) => sourceState(db, id, outbox));
	const apiOwner = (conversationId: string): HistoryOwner => ({
		key: "api:local:owner",
		conversationId,
		deadline: Date.parse(clock()) + 900000,
	});
	/** Called inside every applied correction, after the message holds its new text. */
	const correctHooks: Array<
		(db: Database, messageId: string, at: string) => void
	> = [];
	const correctInTransaction = (
		db: Database,
		input: { messageId: string; text: string; at?: string },
	): ChangeResult => {
		const at = input.at ?? clock();
		const result = correctMessage(
			db,
			{ messageId: input.messageId, text: input.text, at },
			outbox,
		);
		if (result.status === "applied") {
			invalidateCorrectedSummaries(db, input.messageId, at);
			for (const hook of correctHooks) hook(db, input.messageId, at);
		}
		return result;
	};
	/** Called inside every retraction, before the message is tombstoned (each higher domain drops what it derived from it). */
	const retractHooks: Array<(db: Database, messageId: string) => void> = [];
	const retractInTransaction = (
		db: Database,
		input: { messageId: string; at?: string },
	): ChangeResult => {
		for (const hook of retractHooks) hook(db, input.messageId);
		for (const conversationId of retractUtterances(
			db,
			[input.messageId],
			input.at ?? clock(),
		))
			dropStates(db, conversationId);
		return retractMessage(
			db,
			{ messageId: input.messageId, at: input.at ?? clock() },
			outbox,
		);
	};
	return {
		imageReferencesInTransaction: imageReferences,
		/** Whether any user utterance that stands in the conversation has an attached image (one `EXISTS`). */
		hasImageInputsInTransaction: hasImageInputs,
		recordImageAnswerInTransaction: recordImageAnswer,
		...createAttachments(
			store,
			outbox.principal,
			serviceOptions.attachmentStored,
		),
		/**
		 * What the conversation's input is built from (the conversation input specification, sections 6.3, 6.1.1 and
		 * 7.4). Every function runs inside the caller's transaction.
		 */
		input: {
			appendUtteranceInTransaction: appendUtterance,
			attachToolCallsInTransaction: attachToolCalls,
			reviseUtteranceInTransaction: reviseUtterance,
			utterancesAfterInTransaction: utterancesAfter,
			utterancesByMessageIdsInTransaction: utterancesByMessageIds,
			latestUtterancesInTransaction: latestUtterances,
			latestReplyWithToolInTransaction: latestReplyWithTool,
			retractUtterancesInTransaction: retractUtterances,
			correctUtterancesInTransaction: correctUtterances,
			recordScreenOutcomeInTransaction: recordScreenOutcome,
			screenMessageIdsInTransaction: screenMessageIds,
			markScreenResultInTransaction: markScreenResult,
			cutInTransaction: readCut,
			writeCutInTransaction: writeCut,
			bindCodexThreadInTransaction: bindCodexThread,
			markCutDueInTransaction: markCutDue,
			latestStateInTransaction: latestState,
			appendStateInTransaction: appendState,
			dropStatesInTransaction: dropStates,
			activeSummaryInTransaction: activeSummary,
			stagedSummaryInTransaction: stagedSummary,
			saveStagedSummaryInTransaction: saveStagedSummary,
			activateStagedSummaryInTransaction: activateStagedSummary,
			replaceActiveSummaryInTransaction: replaceActiveSummary,
			clearStagedSummariesInTransaction: clearStagedSummaries,
			clearSummariesInTransaction: clearSummaries,
			retractSummariesBySourceRefsInTransaction: retractSummariesAndMarkCut,
		},
		historyFingerprintInTransaction: history.fingerprint,
		topics,
		historySearchInTransaction: history.search,
		historyReadInTransaction: history.read,
		sourceContextInTransaction(
			db: Database,
			identity: Parameters<typeof sourceContext>[1],
		) {
			return sourceContext(db, identity, outbox);
		},
		historyRangeInTransaction: historyRange,
		validateHistoryInTransaction: history.validate,
		releaseHistory: history.release,
		searchHistory(id: string, raw: unknown) {
			return store.readSnapshot((db) => history.search(db, apiOwner(id), raw));
		},
		readHistory(id: string, raw: unknown) {
			return store.readSnapshot((db) => history.read(db, apiOwner(id), raw));
		},
		/** True when the outbox migration is applied to this connection. */
		outboxReadyInTransaction(db: Database): boolean {
			return outboxReady(db);
		},
		/** Explicit correction of a confirmed message; source write + event in one transaction. */
		correctInTransaction,
		correct(input: {
			messageId: string;
			text: string;
			at?: string;
		}): Promise<ChangeResult> {
			return store.write((db) => correctInTransaction(db, input));
		},
		/**
		 * Adds a function run in the transaction of every retraction, while the message can still be read.
		 * Conversation imports nothing of its users: each injects what must follow a retraction.
		 */
		addRetractHook(hook: (db: Database, messageId: string) => void) {
			retractHooks.push(hook);
		},
		/**
		 * Adds a function run in the transaction of every applied correction, after the message holds its new text.
		 * Conversation imports nothing of its users: each injects what must follow a correction.
		 */
		addCorrectHook(
			hook: (db: Database, messageId: string, at: string) => void,
		) {
			correctHooks.push(hook);
		},
		/** True when the retraction tombstone column exists on this connection. */
		retractionReadyInTransaction(db: Database): boolean {
			return retractionReady(db);
		},
		/** Explicit retraction of a confirmed message; the text is removed (tombstoned). */
		retractInTransaction,
		retract(input: { messageId: string; at?: string }): Promise<ChangeResult> {
			return store.write((db) => retractInTransaction(db, input));
		},
		/** Backfill one page of confirmed pre-outbox messages in the caller's writer. */
		backfillSourceEventsInTransaction: (db: Database, after = 0, limit = 200) =>
			backfillSourceEvents(db, outbox, after, limit),
		/** Outbox events after `after` (exclusive), oldest first. Gaps in seq are normal. */
		changesInTransaction(
			db: Database,
			after: number,
			limit: number,
		): OutboxEvent[] {
			return listOutbox(db, after, limit);
		},
		/** The newest outbox seq (0 when there is none): where a consumer that skips the past starts. */
		outboxHeadInTransaction(db: Database): number {
			return outboxHead(db);
		},
		/** The recorded search belongs to the original delivery of this message. */
		originalMessageInTransaction(db: Database, id: string) {
			return latestEvent(db, id)?.kind === "added";
		},
		/** Current source state of a message: available / retracted / missing. */
		ownerScope: () => ({
			principal: outbox.principal,
			scopeKey: outbox.scopeKey,
		}),
		sourceInTransaction(db: Database, id: string): ConversationSourceState {
			return sourceState(db, id, outbox);
		},
		sourceGenerationInTransaction(db: Database, id: string): number | null {
			return latestEvent(db, id)?.seq ?? null;
		},
		recordAnswerMotionInTransaction(
			db: Database,
			runId: string,
			conversationId: string,
			motion: AvatarMotion,
		) {
			return recordAnswerMotion(db, runId, conversationId, motion);
		},
		recordAnswerDeliveryInTransaction(
			db: Database,
			runId: string,
			conversationId: string,
			delivery: SpeechDelivery,
		) {
			return recordAnswerDelivery(db, runId, conversationId, delivery);
		},
		get: readConversation(store, serviceOptions),
		message(id: string): Message | null {
			return store.read((db) => messageWithDelivery(db, id));
		},
		/** Up to `limit` messages accepted before `messageId`, oldest first. */
		turnsBefore(
			conversationId: string,
			messageId: string,
			limit: number,
		): Message[] {
			return store.read((db) => {
				const at = getMessage(db, messageId);
				return at ? messagesBefore(db, conversationId, at.ordinal, limit) : [];
			});
		},
		turnsBeforeInTransaction(
			db: Database,
			conversationId: string,
			messageId: string,
			limit: number,
		): Message[] {
			const at = getMessage(db, messageId);
			return at?.message.conversationId === conversationId
				? messagesBefore(db, conversationId, at.ordinal, limit)
				: [];
		},
		messagesInTransaction(db: Database, id: string): Message[] {
			return listMessages(db, id);
		},
		userMessagesByTextInTransaction: userMessagesByText,
		messageInTransaction(db: Database, id: string) {
			return getMessage(db, id);
		},
		/** Live messages accepted after `afterOrdinal`, oldest first, with their ordinals (the memory agent's cursor). */
		messagesAfterInTransaction(
			db: Database,
			conversationId: string,
			afterOrdinal: number,
			limit: number,
		) {
			return messagesAfter(db, conversationId, afterOrdinal, limit);
		},
		/** The live messages one run produced (input and adopted answer), oldest first, with their ordinals. */
		/** An input message answered again by a new run: its exchange is that run's from now on. */
		moveToRunInTransaction(db: Database, messageId: string, runId: string) {
			moveMessageRun(db, messageId, runId);
		},
		messagesOfRunInTransaction(
			db: Database,
			conversationId: string,
			runId: string,
		) {
			return messagesOfRun(db, conversationId, runId);
		},
		/** The ordinal of the conversation's newest live message; 0 when it has none. */
		latestOrdinalInTransaction(db: Database, conversationId: string): number {
			return latestOrdinal(db, conversationId);
		},
		/** The ordinal of the n-th newest live user message (1 = newest); 0 when there are fewer. */
		nthLatestUserOrdinalInTransaction(
			db: Database,
			conversationId: string,
			n: number,
		): number {
			return nthLatestUserOrdinal(db, conversationId, n);
		},
		appendInTransaction(db: Database, message: Message): number {
			ensureConversation(db, message.conversationId, message.createdAt);
			const result = appendMessage(db, message, outbox);
			if (message.attachments?.length)
				linkAttachments(
					db,
					message.id,
					message.attachments.map((a) => a.id),
					outbox.principal,
					message.conversationId,
				);
			return result;
		},
		append(message: Message): Promise<number> {
			return store.write((db) => {
				ensureConversation(db, message.conversationId, message.createdAt);
				const result = appendMessage(db, message, outbox);
				if (message.attachments?.length)
					linkAttachments(
						db,
						message.id,
						message.attachments.map((a) => a.id),
						outbox.principal,
						message.conversationId,
					);
				return result;
			});
		},
	};
}
export type ConversationService = ReturnType<typeof createConversationService>;
