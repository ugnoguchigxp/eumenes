import { beginPreferenceTurn } from "./agent-self";
import { withdrawQueuedNotice } from "./execution-notices";
import { saveDeadlinePolicy, savePinnedToolchain } from "../repository";
import { setRunViewingResource } from "../repository/resources";
import { jstSeconds } from "../../../infrastructure/jst-time";
import { getLogger } from "../../../infrastructure/logger";
import { recordUtteranceInTransaction } from "./utterances";
import { historyOnlyScreen, historyOnlyScreenScope } from "./run-screen";
import { withAttachmentNotes } from "./attachment-context";
import { eventText } from "./event-text";
import type { TargetDefinition } from "../../scheduler";
import type { Tx } from "../../queue";
import {
	isSystemPrompt,
	noticeSchema,
	promptTargetSchema,
	type Notice,
	type PromptTarget,
	type Run,
	type Submit,
} from "../contracts";
import {
	byRequest,
	byUtterance,
	insert,
	patchSession,
	setRunSession,
	setRunViewing,
	type SessionRecord,
} from "../repository";
import {
	DEFAULT_DEADLINE_MS,
	GENERATE_KIND,
	PROMPT_TARGET_KIND,
	SPECIALIST_KIND,
	type Accept,
	type DialogueDeps,
} from "./context";
import {
	recordSessionMessagesInTransaction,
	expiryAfter,
	flushCancelled,
} from "./specialist-core";
import { addresseeMatches, sessionRunMs } from "./specialist-intake";
import { enterSharedInTransaction, sharedInputUris } from "./shared-files";
import { listenerOf, recordScreenHandover } from "./specialist-screen-route";
import { bindTextAnswerAuthority } from "./answer-adoption";
type ExistingInput = {
	requestId: string;
	conversationId: string;
	messageId: string;
	text: string;
};
function existingAccept(input: ExistingInput): Accept {
	return {
		requestId: input.requestId,
		conversationId: input.conversationId,
		existingMessageId: input.messageId,
		text: input.text,
		sourceKind: "manual",
	};
}
const log = getLogger("dialogue");

/**
 * The input as an event of the conversation (the ContextWindow specification, section 8.2): a user's or a
 * schedule's utterance waits as pending until a generation handles it; one addressed to a specialist is handled
 * where it goes, so it joins the log at once. A host notice is logged
 * as what happened; its text is the generation's trigger.
 */
function recordInputInTransaction(
	deps: DialogueDeps,
	db: Tx,
	input: Accept,
	messageId: string,
	now: string,
	toSpecialist: boolean,
) {
	const { conversation, continuity } = deps;
	const at = jstSeconds(Date.parse(now));
	if (input.sourceKind === "notice") {
		let kind: unknown;
		try {
			kind = (JSON.parse(input.text) as { kind?: unknown }).kind;
		} catch {
			kind = undefined;
		}
		continuity.events.appendInTransaction(db, {
			conversationId: input.conversationId,
			at,
			type: "notice",
			by: "host",
			fields:
				typeof kind === "string"
					? { kind }
					: { text: input.text.slice(0, 500) },
			messageIds: [messageId],
		});
		return;
	}
	const attachments = input.attachmentIds?.length
		? conversation.attachmentsByIdsInTransaction(
				db,
				input.conversationId,
				input.attachmentIds,
			)
		: undefined;
	const screen =
		input.viewing?.screen === undefined
			? deps.screens?.current(input.conversationId)
			: input.viewing.screen;
	const screenScope = historyOnlyScreenScope(deps, db, screen);
	// The input's copy of the user's words: what the main agent is told, never the words said to a specialist.
	if (
		!toSpecialist &&
		!screenScope &&
		input.sourceKind !== "schedule" &&
		!input.existingMessageId
	)
		beginPreferenceTurn(conversation, db, messageId, now);
	if (!toSpecialist)
		recordUtteranceInTransaction(deps, db, {
			conversationId: input.conversationId,
			speaker: "user",
			text: withAttachmentNotes(input.text, attachments),
			messageId,
			at: now,
			...(screenScope ? { screenScope } : {}),
		});
	continuity.events.appendInTransaction(db, {
		conversationId: input.conversationId,
		at,
		type: "said",
		by: "user",
		fields: {
			text: eventText(deps, withAttachmentNotes(input.text, attachments)),
			...(historyOnlyScreen(deps, db, screen)
				? { memory: "history_only" }
				: {}),
			...(input.sourceKind === "schedule" ? { origin: "schedule" } : {}),
			...(toSpecialist ? { to: "specialist" } : {}),
		},
		messageIds: [messageId],
		pending: !toSpecialist,
	});
}

function generationPayload(
	runId: string,
	input: Accept,
	specialistEpoch?: number,
) {
	if (specialistEpoch !== undefined)
		return {
			runId,
			epoch: specialistEpoch,
			...(input.guidanceLanguage
				? { guidanceLanguage: input.guidanceLanguage }
				: {}),
		};
	return { runId };
}

/** Associate the source with its recipient even if its turn has to wait for the work slot. */
function recordSessionIntake(
	deps: DialogueDeps,
	db: Tx,
	run: Run,
	session: SessionRecord | null,
	opened: SessionRecord | null,
	text: string,
	now: string,
) {
	if (!session) return;
	setRunSession(db, run.id, session.id);
	recordSessionMessagesInTransaction(db, session, "input", [
		run.inputMessageId,
	]);
	if (opened?.id === session.id)
		recordScreenHandover(deps, db, session, run.id, text);
	if (session.activeRunId === null) {
		deps.specialist!.beginTurnInTransaction(
			db,
			session.adapterRef,
			session.workRef,
			run.id,
		);
		patchSession(db, session.id, { activeRunId: run.id }, now);
	}
	patchSession(db, session.id, { expiresAt: expiryAfter(now) }, now);
}

function openingFor(deps: DialogueDeps, input: Accept) {
	const pending =
		deps.openings &&
		Array.from(deps.openings.values()).find(
			(o) => o.run.requestId === input.requestId,
		);
	if (
		pending &&
		(!pending.admitting ||
			pending.sent.text !== input.text ||
			pending.sent.conversationId !== input.conversationId ||
			pending.run.utteranceId !== (input.utteranceId ?? null))
	)
		throw Error("request_conflict");
	return pending;
}

/** Input acceptance: idempotent run creation, manual/voice submit, notices and the schedule target. */
export function createIntake(deps: DialogueDeps) {
	const { store, conversation, larm, queue, memory, clock, id } = deps;
	/** One transaction: user message + run + queue job. Throws (rolling all back) when the queue is full. */
	function acceptInTransaction(
		db: Tx,
		input: Accept,
	): {
		run: Run;
		fresh: boolean;
		/** What ending an expired session withdrew: abort it after the commit. */
		cancelled?: { flush: string[]; runs: string[] };
	} {
		const existing =
			byRequest(db, input.requestId) ??
			(input.utteranceId ? byUtterance(db, input.utteranceId) : null);
		if (existing) {
			const original = conversation
				.messagesInTransaction(db, existing.conversationId)
				.find((message) => message.id === existing.inputMessageId);
			if (
				existing.conversationId !== input.conversationId ||
				original?.text !== input.text ||
				(original?.presentation ?? "conversation") !==
					(input.presentation ?? "conversation") ||
				JSON.stringify(original?.attachments?.map((a) => a.id) ?? []) !==
					JSON.stringify(input.attachmentIds ?? []) ||
				existing.utteranceId !== (input.utteranceId ?? null) ||
				(existing.pinnedToolchainId ?? null) !== (input.toolchainId ?? null)
			)
				throw new Error("request_conflict");
			return { run: existing, fresh: false };
		}
		const now = clock();
		const pending = openingFor(deps, input);
		const runId = pending?.run.id ?? id();
		const messageId =
			pending?.run.inputMessageId ?? input.existingMessageId ?? id();
		// An active specialist session takes the utterance directly: no main-agent generation at all.
		// A screen's pinned form submit is the main conversation's: it never goes to a session.
		const {
			session: addressee,
			opened,
			cancelled,
		} = listenerOf(deps, db, input, now);
		// What the screen showed when the user sent must still be who listens, or nothing is stored.
		if (pending && addressee) throw Error("addressee_changed");
		if (input.addressee && !addresseeMatches(input.addressee, addressee))
			throw new Error("addressee_changed");
		if (input.existingMessageId) {
			const found = conversation.messageInTransaction(db, messageId)?.message;
			if (
				!found ||
				found.conversationId !== input.conversationId ||
				found.role !== "user" ||
				found.text !== input.text
			)
				throw new Error("live_input_changed");
		} else
			conversation.appendInTransaction(db, {
				id: messageId,
				conversationId: input.conversationId,
				role: "user",
				text: input.text,
				presentation: input.presentation ?? "conversation",
				...(input.attachmentIds?.length
					? {
							attachments: conversation.attachmentsByIdsInTransaction(
								db,
								input.conversationId,
								input.attachmentIds,
							),
						}
					: {}),
				createdAt: now,
				runId,
			});
		// A session toolchain with its own run time gives the utterance addressed to it that time.
		const runMs = addressee ? sessionRunMs(deps, db, addressee) : 0;
		const deadlineAtMs = pending
			? Date.parse(pending.run.deadlineAt!)
			: Date.parse(now) +
				Math.max(input.deadlineMs ?? DEFAULT_DEADLINE_MS, runMs);
		const generated = pending
			? { job: { id: pending.run.jobId! } }
			: queue.enqueueInTransaction(db, {
					// Scheduled runs get their own scope so background work cannot exhaust interactive acceptance.
					scope: isSystemPrompt(input.sourceKind)
						? "dialogue.schedule"
						: "dialogue",
					kind: addressee ? SPECIALIST_KIND : GENERATE_KIND,
					dedupeKey: addressee ? `specialist-turn:${runId}` : runId,
					payload: generationPayload(runId, input, addressee?.epoch),
					subjectRef: runId,
					lane: isSystemPrompt(input.sourceKind) ? "background" : "interactive",
					resourceKey: "inference.llm",
					maxAttempts: 1,
					concurrencyKey: `conversation:${input.conversationId}`,
					deadlineAtMs,
				});
		const run: Run = {
			id: runId,
			requestId: input.requestId,
			conversationId: input.conversationId,
			utteranceId: input.utteranceId ?? null,
			status: "queued",
			revision: 0,
			inputMessageId: messageId,
			answerMessageId: null,
			error: null,
			jobId: generated.job.id,
			deadlineAt: new Date(deadlineAtMs).toISOString(),
			sourceKind: input.sourceKind,
			pinnedToolchainId: input.toolchainId ?? null,
			scheduleId: input.scheduleId ?? null,
			occurrenceId: input.occurrenceId ?? null,
			specialistSessionId: addressee?.id ?? null,
			createdAt: now,
			updatedAt: now,
		};
		let textRequest: string | undefined;
		if (input.voiceSubject && larm.bindInTransaction)
			larm.bindInTransaction(
				db,
				input.voiceSubject,
				runId,
				deadlineAtMs,
				input.transcriptionRequestIds,
			);
		else if (!pending)
			textRequest = larm.captureInTransaction?.(db, runId, "llm", deadlineAtMs);
		// A voice turn's requests were captured with the voice deadline: the toolchain's run time reaches them too.
		if (runMs) larm.extendDeadlineInTransaction?.(db, runId, deadlineAtMs);
		insert(db, run);
		deps.steward?.preemptLocalCurationInTransaction?.(db);
		if (!pending) bindTextAnswerAuthority(deps, db, run, textRequest);
		deps.externalOutput?.reattach(db, runId, input.conversationId, {
			text: input.text,
			existing: !!input.existingMessageId,
		});
		saveDeadlinePolicy(db, run.id, input.deadlineMs !== undefined);
		if (input.toolchainId) savePinnedToolchain(db, runId, input.toolchainId);
		recordSessionIntake(deps, db, run, addressee, opened, input.text, now);
		const viewing = input.viewing;
		if (viewing && "resource" in viewing) {
			setRunViewingResource(db, runId, viewing.resource);
			if (viewing.screen !== undefined)
				setRunViewing(db, runId, { screen: viewing.screen });
		} else if (viewing) setRunViewing(db, runId, viewing);
		recordInputInTransaction(deps, db, input, messageId, now, !!addressee);
		if (input.sharedUris?.length)
			enterSharedInTransaction(
				deps,
				db,
				input.conversationId,
				messageId,
				input.sharedUris,
			);
		// A scheduled prompt is stored as a user message but is the host's: it is never learned from.
		if (isSystemPrompt(input.sourceKind))
			memory?.blockMessagesInTransaction(db, {
				conversationId: input.conversationId,
				messageIds: [messageId],
				reason: "scheduled_prompt",
			});
		return { run, fresh: true, cancelled };
	}

	function acceptNotice(db: Tx, input: Notice) {
		const { supersedes, screen, resource, ...notice } =
			noticeSchema.parse(input);
		if (supersedes) withdrawQueuedNotice(deps, db, { ...notice, supersedes });
		return acceptInTransaction(db, {
			...notice,
			...(screen
				? { viewing: resource ? { screen, resource } : { screen } }
				: {}),
			presentation: "artifact",
			sourceKind: "notice",
		});
	}
	const promptTarget: TargetDefinition<PromptTarget> = {
		kind: PROMPT_TARGET_KIND,
		version: 1,
		schema: promptTargetSchema,
		materializeInTransaction(tx, occurrence) {
			const { run } = acceptInTransaction(tx, {
				requestId: `schedule:${occurrence.occurrenceId}`,
				conversationId: occurrence.payload.conversationId,
				text: occurrence.payload.text,
				sourceKind: "schedule",
				scheduleId: occurrence.scheduleId,
				occurrenceId: occurrence.occurrenceId,
				deadlineMs: occurrence.payload.deadlineMs,
			});
			return { jobId: run.jobId as string, subjectRef: run.id };
		},
	};
	return {
		acceptExistingInTransaction: (db: Tx, input: ExistingInput) =>
			acceptInTransaction(db, existingAccept(input)).run,
		promptTarget,
		acceptInTransaction,
		async submitVoice(
			input: Submit,
			voiceSubject: string,
			transcriptionRequestIds: string[],
			/** Runs in the same writer transaction as acceptance; throw to roll the run back. */
			link: (db: Tx, run: Run) => void,
			signal?: AbortSignal,
		): Promise<Run> {
			signal?.throwIfAborted();
			if (!larm.bindInTransaction) throw new Error("invalid_voice_inference");
			const sharedUris = await sharedInputUris(deps, input);
			const accepted = await store.write((db) => {
				signal?.throwIfAborted();
				const result = acceptInTransaction(db, {
					...input,
					...(sharedUris ? { sharedUris } : {}),
					voiceSubject,
					transcriptionRequestIds,
					sourceKind: "voice",
				});
				link(db, result.run);
				return result;
			});
			log.info(accepted.fresh ? "dialogue.accepted" : "dialogue.reused", {
				requestId: accepted.run.requestId,
				runId: accepted.run.id,
				conversationId: accepted.run.conversationId,
				jobId: accepted.run.jobId ?? undefined,
				utteranceId: accepted.run.utteranceId ?? undefined,
				status: accepted.run.status,
			});
			flushCancelled(
				deps,
				accepted.cancelled?.flush ?? [],
				accepted.cancelled?.runs ?? [],
			);
			if (accepted.fresh) queue.wake();
			return accepted.run;
		},
		/** The system's notice: a hidden input the conversation answers (e.g. a task finished). */
		notifyInTransaction(db: Tx, input: Notice) {
			return acceptNotice(db, input).run;
		},
		async notify(input: Notice): Promise<Run> {
			const accepted = await store.write((db) => acceptNotice(db, input));
			log.info(accepted.fresh ? "dialogue.accepted" : "dialogue.reused", {
				requestId: accepted.run.requestId,
				runId: accepted.run.id,
				conversationId: accepted.run.conversationId,
				jobId: accepted.run.jobId ?? undefined,
				status: accepted.run.status,
			});
			flushCancelled(
				deps,
				accepted.cancelled?.flush ?? [],
				accepted.cancelled?.runs ?? [],
			);
			if (accepted.fresh) queue.wake();
			return accepted.run;
		},
		async submit(
			input: Submit,
			beforeAccept?: (db: Tx) => void,
			afterAccept?: (db: Tx, run: Run) => void,
		): Promise<Run> {
			const sharedUris = await sharedInputUris(deps, input);
			const accepted = await store.write((db) => {
				beforeAccept?.(db);
				const result = acceptInTransaction(db, {
					...input,
					...(sharedUris ? { sharedUris } : {}),
					sourceKind: input.utteranceId ? "voice" : "manual",
				});
				afterAccept?.(db, result.run);
				return result;
			});
			log.info(accepted.fresh ? "dialogue.accepted" : "dialogue.reused", {
				requestId: accepted.run.requestId,
				runId: accepted.run.id,
				conversationId: accepted.run.conversationId,
				jobId: accepted.run.jobId ?? undefined,
				utteranceId: accepted.run.utteranceId ?? undefined,
				status: accepted.run.status,
			});
			flushCancelled(
				deps,
				accepted.cancelled?.flush ?? [],
				accepted.cancelled?.runs ?? [],
			);
			if (accepted.fresh) queue.wake();
			return accepted.run;
		},
	};
}
