import { jstSeconds } from "../../../infrastructure/jst-time";
import { recordUtteranceInTransaction } from "./utterances";
import type { Database } from "bun:sqlite";
import type { HandlerDefinition } from "../../queue";
import { hypotheticalEvent } from "../../continuity";
import { getLogger } from "../../../infrastructure/logger";
import type { AnswerAdoption } from "../../inference";
import {
	byId,
	forgetSessionMessages,
	linkAnswer,
	unfinishedSessionRuns,
	patchSession,
	saveRunArtifactOpen,
	sessionById,
	sessionEvents,
	setRunSession,
	transition,
	type SessionRecord,
} from "../repository";
import { saveSpecialistAdoption } from "../repository/answer-adoption";
import { markSpecialistAsked } from "../repository/specialist-asks";
import type { Run } from "../contracts";
import {
	GENERATE_KIND,
	SPECIALIST_KIND,
	type DialogueDeps,
	type SpecialistTurnPayload,
} from "./context";
import { acceptRunAnswer, endRun, type RunEndState } from "./run-end";
import { traceFailure, traceOutcome } from "./selection-outcome";
import {
	recordSessionMessagesInTransaction,
	endOrMarkClosing,
	safeCode,
	turnRefusal,
} from "./specialist-core";
import { releaseSpecialistTurn } from "./specialist-turn-end";
import {
	observationExcerpt,
	specialistObservation,
} from "./specialist-notices";
import { editCurrent } from "./specialist-verification";
import type { TurnInput, TurnOutput } from "./specialist-turn";
import { startSpecialistSession } from "./specialist-start";
import { specialistHandoffReferences } from "./specialist-handoff-context";
import { observedTextTurn } from "./specialist-turn-observer";
import { artifactLaunchers } from "./artifact-open";

function failTurn(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	code: string,
): { status: "failed"; errorCode: string } {
	endRun(deps, tx, run, "failed", code);
	traceFailure(deps, tx, run.id, "failed", code);
	return { status: "failed", errorCode: code };
}

/** The specialist's words as the session's assistant message (recorded as the session's, §4.1). */
function appendSpecialistAnswer(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	text: string,
	hypothetical = false,
	notice = false,
): string | null {
	if (deps.externalOutput?.offer(tx, run, text)) return null;
	const messageId = deps.id();
	deps.conversation.appendInTransaction(tx, {
		id: messageId,
		conversationId: run.conversationId,
		role: "assistant",
		text,
		createdAt: deps.clock(),
		runId: run.id,
	});
	// The main agent knows later what the specialist said (section 6.8): an event of the conversation.
	const session = run.specialistSessionId
		? sessionById(tx, run.specialistSessionId)
		: null;
	if (session)
		recordSessionMessagesInTransaction(tx, session, "answer", [messageId]);
	deps.continuity.events.appendInTransaction(tx, {
		conversationId: run.conversationId,
		at: jstSeconds(Date.parse(deps.clock())),
		type: "said",
		by: "specialist",
		fields: {
			text,
			...(session ? { toolchain: session.toolchainId } : {}),
			...(hypothetical
				? { hypothetical: "question", memory: "history_only" }
				: {}),
			// The host's fixed words for a failed turn teach nothing: kept in the history, not in memory.
			...(notice ? { memory: "history_only" } : {}),
		},
		messageIds: [messageId],
		dedupeKey: `message:${messageId}`,
	});
	return messageId;
}

/** Hand the run to the main agent: its user message is the conversation's again, once. */
export function forwardToMain(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	record: SessionRecord,
	/** What became of the session; `active`: only this utterance went, the session works on. */
	state: "active" | "suspended" | "ended" | "closing",
	label: string,
) {
	// A message recorded before session messages existed still carries the memory block.
	deps.memory?.unblockSpecialistMessagesInTransaction(tx, [run.inputMessageId]);
	forgetSessionMessages(tx, [run.inputMessageId]);
	setRunSession(tx, run.id, null);
	// The utterance is the main agent's unhandled one again (section 6.8), shown as said to it.
	const events = deps.continuity.events;
	const text = deps.conversation.messageInTransaction(tx, run.inputMessageId)
		?.message.text;
	for (const event of events.ofMessageInTransaction(tx, run.inputMessageId))
		if (text !== undefined && event.conversationId === run.conversationId)
			events.reopenInTransaction(tx, run.conversationId, event.seq, {
				text,
				...(hypotheticalEvent(event, "answer")
					? { hypothetical: "answer", memory: "history_only" }
					: {}),
			});
	// The words said to the specialist are the main agent's now: they join the conversation's input.
	if (text !== undefined)
		recordUtteranceInTransaction(deps, tx, {
			conversationId: run.conversationId,
			speaker: "user",
			text,
			messageId: run.inputMessageId,
			at: deps.clock(),
		});
	const handoff = JSON.stringify({
		specialist: record.title,
		work: state,
		label,
	});
	const { job } = deps.queue.enqueueInTransaction(tx, {
		scope: "dialogue",
		kind: GENERATE_KIND,
		dedupeKey: `specialist-forward:${run.id}:${record.id}:${record.epoch}`,
		payload: { runId: run.id, specialistHandoff: handoff },
		subjectRef: run.id,
		lane: "interactive",
		resourceKey: "inference.llm",
		maxAttempts: 1,
		concurrencyKey: `conversation:${run.conversationId}`,
		deadlineAtMs: Date.parse(run.deadlineAt!),
	});
	linkAnswer(tx, run.id, job.id);
	transition(tx, run.id, run.revision, "queued", deps.clock());
}

const log = getLogger("dialogue");

type Handler = HandlerDefinition<SpecialistTurnPayload, TurnInput, TurnOutput>;

/**
 * Apply a finished specialist turn: a reply is adopted as the session's answer; a return suspends (unsaved
 * work) or ends the session and, for a request out of the specialist's scope, hands the same run to the main
 * agent; a discard ends the session and drops the draft.
 */
export function settleSpecialistTurn(
	deps: DialogueDeps,
	tx: Database,
	claim: Parameters<Handler["settleInTransaction"]>[1],
	input: TurnInput | null,
	outcome: Parameters<Handler["settleInTransaction"]>[3],
): ReturnType<Handler["settleInTransaction"]> {
	const run = byId(tx, claim.payload.runId);
	if (!run) return "stale";
	if (outcome.type !== "success") {
		// A run that is already terminal (e.g. cancelled) keeps its state.
		if (run.status !== "queued" && run.status !== "running") return "applied";
		const next: [RunEndState | "queued", string | null] =
			outcome.type === "retry"
				? ["queued", outcome.errorCode]
				: outcome.type === "failed"
					? ["failed", outcome.errorCode]
					: outcome.type === "expired"
						? ["failed", "deadline_exceeded"]
						: ["interrupted", outcome.errorCode];
		if (next[0] !== "queued")
			traceFailure(deps, tx, run.id, outcome.type, next[1]);
		const moved =
			next[0] === "queued"
				? transition(tx, run.id, run.revision, "queued", deps.clock(), next[1])
				: endRun(deps, tx, run, next[0], next[1]);
		return moved ? "applied" : "stale";
	}
	if (!input || run.status !== "running" || run.revision !== input.revision)
		return "stale";
	const session = run.specialistSessionId
		? sessionById(tx, run.specialistSessionId)
		: null;
	const refusal = turnRefusal(
		session,
		run.id,
		claim.payload.epoch,
		deps.clock(),
	);
	if (refusal || !session) return failTurn(deps, tx, run, refusal ?? "x");
	if (
		outcome.result.verification &&
		!editCurrent(deps, tx, input, outcome.result.verification)
	)
		return failTurn(deps, tx, run, "work_revision_conflict");
	let deliveredExcerpt: string | undefined;
	let targetUnselected: boolean;
	try {
		const work = deps.specialist?.workStateInTransaction(
			tx,
			session.adapterRef,
			session.workRef,
		);
		if (!work) return failTurn(deps, tx, run, "specialist_work_revoked");
		targetUnselected = work.savedRef === null;
		if (run.sourceKind === "notice") {
			deliveredExcerpt = observationExcerpt(
				specialistObservation(deps, tx, run.id, session),
			);
			if (input.observedExcerpt !== deliveredExcerpt)
				return failTurn(deps, tx, run, "specialist_event_source_invalid");
			if (outcome.result.action.kind !== "reply")
				return failTurn(deps, tx, run, "specialist_event_action_forbidden");
		}
	} catch {
		return failTurn(deps, tx, run, "specialist_work_revoked");
	}
	const proofs: AnswerAdoption[] = [];
	const owned =
		deps.larm.bindAnswerAuthorityInTransaction &&
		deps.larm.prepareAnswerAdoptionInTransaction;
	for (const receipt of outcome.result.receipts) {
		if (owned) {
			const proof = owned(tx, receipt.requestId, receipt);
			if (!proof) return failTurn(deps, tx, run, "permission_revoked");
			proofs.push(proof);
		} else if (!deps.larm.acceptInTransaction?.(tx, receipt)) {
			return failTurn(deps, tx, run, "permission_revoked");
		}
	}
	// What the turn read is gone (forgotten meanwhile): its answer is written again once, not adopted (§4.2).
	if (!specialistReadsCurrent(deps, tx, run, outcome.result.readSources)) {
		const retried = retryAfterStaleRead(deps, tx, run, claim.payload);
		log.warn("dialogue.adoption_rejected", {
			runId: run.id,
			phase: "specialist_read",
			reason: "memory_stale",
			status: retried ? "queued" : "failed",
		});
		return retried ? "applied" : failTurn(deps, tx, run, "memory_stale");
	}
	// A screen-bound session is not left by an unrelated utterance: only that utterance goes (§4.5).
	const action =
		outcome.result.action.kind === "return" &&
		outcome.result.action.forward &&
		screenBoundSession(deps, tx, session)
			? ({ kind: "pass" } as const)
			: outcome.result.action;
	const replyText = "text" in action ? action.text : undefined;
	// The host's failure notice is no reply to an observed turn (an interview): its observer is not told.
	const failure = outcome.result.failure;
	const observed =
		replyText && !failure ? observedTextTurn(deps, tx, run, session) : null;
	if (replyText && input.observedTurn && !failure) {
		const proposal = action.kind === "reply" ? action.proposal : undefined;
		const at = proposal ? replyText.indexOf(proposal.excerpt) : -1;
		const exact =
			!proposal || (at >= 0 && replyText.lastIndexOf(proposal.excerpt) === at);
		if (
			!exact ||
			!observed?.observer.canReplyInTransaction(
				tx,
				observed.address,
				input.observedTurn.stamp,
				proposal,
			)
		) {
			const retried = retryAfterStaleRead(deps, tx, run, claim.payload);
			return retried
				? "applied"
				: failTurn(deps, tx, run, "specialist_context_stale");
		}
	}
	const finishesHere =
		action.kind !== "handoff" &&
		action.kind !== "pass" &&
		!(action.kind === "return" && action.forward);
	let adoption: AnswerAdoption | null = null;
	if (finishesHere) {
		const requestId = deps.larm.requestFor?.(tx, run.id, "llm");
		if (input.storedAnswer && requestId)
			adoption = owned?.(tx, requestId) ?? null;
		if (!(input.storedAnswer ? adoption : acceptRunAnswer(deps, tx, run)))
			return failTurn(deps, tx, run, "permission_revoked");
	}
	const settled =
		action.kind === "reply"
			? settleReply(
					deps,
					tx,
					run,
					deliveredExcerpt ?? action.text,
					adoption,
					observed,
					action.proposal,
					failure,
				)
			: action.kind === "handoff"
				? settleHandoff(deps, tx, run, session, action)
				: action.kind === "pass"
					? settlePass(deps, tx, run, session)
					: settleHandback(deps, tx, run, session, action, adoption);
	if (settled === "applied") {
		saveSpecialistAdoption(tx, run.id, run.revision, proofs);
		if (outcome.result.asked) markSpecialistAsked(tx, run.id);
		if (
			!failure &&
			action.kind === "reply" &&
			observed &&
			input.set.screenTargetRequired &&
			targetUnselected &&
			sessionEvents(tx, session.id).some(
				(event) =>
					event.kind === "handover" &&
					event.runId === run.id &&
					event.source === undefined &&
					event.previousSessionId === undefined,
			) &&
			artifactLaunchers(deps, tx).some(
				({ id, toolchainId }) =>
					id === session.artifactRevisionId &&
					toolchainId === session.toolchainId,
			)
		)
			saveRunArtifactOpen(tx, run.id, session.artifactRevisionId);
	}
	return settled;
}

function settleReply(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	text: string,
	adoption: AnswerAdoption | null,
	observed: ReturnType<typeof observedTextTurn>,
	proposal: import("../../tool-runtime").SessionReplyProposal | undefined,
	/** The turn failed and `text` is the host's notice: the code stays on the completed run. */
	failure?: string,
): ReturnType<Handler["settleInTransaction"]> {
	const messageId = appendSpecialistAnswer(
		deps,
		tx,
		run,
		text,
		!!observed && proposal?.hypothetical === true,
		failure !== undefined,
	);
	const done = endRun(
		deps,
		tx,
		run,
		"completed",
		failure ?? null,
		messageId,
		adoption,
		observed && messageId
			? () => {
					const source = deps.conversation.sourceInTransaction(tx, messageId);
					if (source.state === "available")
						observed.observer.repliedInTransaction(tx, observed.address, {
							id: messageId,
							revision: source.revision,
							text,
							...(proposal ? { proposal } : {}),
						});
				}
			: undefined,
	);
	if (done && failure) traceFailure(deps, tx, run.id, "failed", failure);
	else if (done) traceOutcome(deps, tx, run.id, { outcome: "completed" });
	return done ? "applied" : "stale";
}

function settleHandoff(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	session: SessionRecord,
	action: Extract<TurnOutput["action"], { kind: "handoff" }>,
): ReturnType<Handler["settleInTransaction"]> {
	tx.exec("SAVEPOINT specialist_handoff");
	try {
		for (const queued of unfinishedSessionRuns(tx, session.id)) {
			const sibling = queued.id === run.id ? null : byId(tx, queued.id);
			if (sibling)
				forwardToMain(deps, tx, sibling, session, "ended", session.label);
		}
		releaseSpecialistTurn(deps, tx, run);
		const ended = endOrMarkClosing(deps, tx, session, "closed", run.id);
		if (ended.state !== "ended") throw Error("specialist_closing");
		setRunSession(tx, run.id, null);
		const started = startSpecialistSession(deps, tx, run, {
			...action.handoff,
			handoffFrom: session.id,
			references: specialistHandoffReferences(tx, session.id),
		});
		if (!started.ok) throw Error(started.code);
		if (!transition(tx, run.id, run.revision, "queued", deps.clock()))
			throw Error("specialist_session_changed");
		if (action.text) appendSpecialistAnswer(deps, tx, run, action.text);
		tx.exec("RELEASE specialist_handoff");
		return "applied";
	} catch (error) {
		tx.exec("ROLLBACK TO specialist_handoff");
		tx.exec("RELEASE specialist_handoff");
		return failTurn(
			deps,
			tx,
			run,
			safeCode(error, "specialist_handoff_failed"),
		);
	}
}

/**
 * Whether the memory items and messages the turn read are all still current; the run then records them as its input
 * (as the conversation agent's reply does), so forgetting one of them later reaches this answer too.
 */
function specialistReadsCurrent(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	reads: TurnOutput["readSources"],
): boolean {
	const memory = deps.memory?.referenceInputs;
	if (!reads || !memory) return true;
	const captured = memory.captureInTransaction(tx, {
		messageIds: reads.messageIds,
		itemIds: reads.itemIds,
	});
	const sources = [
		...new Set([
			...captured.sources,
			...(reads.messageIds ?? []),
			...(reads.itemIds ?? []).map((itemId) => `memory:${itemId}`),
			...(reads.sources ?? []),
		]),
	];
	if (memory.staleInTransaction(tx, sources).length) return false;
	const known = memory.readRunInTransaction(tx, run.id);
	memory.recordRunInTransaction(tx, run.id, {
		sources: [...new Set([...(known?.sources ?? []), ...sources])],
		complete: (known?.complete ?? true) && captured.complete,
	});
	return true;
}

/** The same turn once more, on the same work: the session still addresses this run. */
function retryAfterStaleRead(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	payload: SpecialistTurnPayload,
): boolean {
	if (payload.readRetry) return false;
	const { job, fresh } = deps.queue.enqueueInTransaction(tx, {
		scope: "dialogue",
		kind: SPECIALIST_KIND,
		dedupeKey: `specialist-turn:${run.id}:read-retry`,
		payload: { ...payload, readRetry: true },
		subjectRef: run.id,
		lane: "interactive",
		resourceKey: "inference.llm",
		maxAttempts: 1,
		concurrencyKey: `conversation:${run.conversationId}`,
		deadlineAtMs: Date.parse(run.deadlineAt!),
	});
	// The retry already ran (its flag lost or replayed): failing beats waiting for a job that never runs again.
	if (!fresh) return false;
	linkAnswer(tx, run.id, job.id);
	return !!transition(tx, run.id, run.revision, "queued", deps.clock());
}

function screenBoundSession(
	deps: DialogueDeps,
	tx: Database,
	session: SessionRecord,
): boolean {
	try {
		return !!deps.specialist?.setInTransaction(tx, session.toolchainRevisionId)
			.screenBound;
	} catch {
		return false;
	}
}

/**
 * pass: this utterance alone goes to the main agent (a memory request, or one unrelated to a screen-bound work,
 * spec dedicated-agents-shared-memory 2026-12-09 §4.5). The session stays active: the utterances queued behind
 * it stay its own, and the turn is given up so the next of them takes the work.
 */
function settlePass(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	session: SessionRecord,
): ReturnType<Handler["settleInTransaction"]> {
	const record = sessionById(tx, session.id) as SessionRecord;
	const work = deps.specialist!.workStateInTransaction(
		tx,
		record.adapterRef,
		record.workRef,
	);
	deps.specialist!.guidance?.finishTurn(tx, record.id, run.id, false);
	releaseSpecialistTurn(deps, tx, run);
	forwardToMain(deps, tx, run, record, "active", work?.label ?? record.label);
	return "applied";
}

/** return / discard: the turn gives the work back; the session is suspended or ended. */
function settleHandback(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	session: SessionRecord,
	action: Extract<TurnOutput["action"], { kind: "return" | "discard" }>,
	adoption: AnswerAdoption | null,
): ReturnType<Handler["settleInTransaction"]> {
	const port = deps.specialist!;
	const record = sessionById(tx, session.id) as SessionRecord;
	const work = port.workStateInTransaction(
		tx,
		record.adapterRef,
		record.workRef,
	);
	const label = work?.label ?? record.label;
	// Utterances already queued behind this turn were meant for the specialist, who is leaving: they go to
	// the main agent instead of being lost.
	const leaving =
		action.kind === "return" && work?.dirty ? "suspended" : "ended";
	for (const queued of unfinishedSessionRuns(tx, record.id)) {
		const sibling = queued.id === run.id ? null : byId(tx, queued.id);
		if (sibling) forwardToMain(deps, tx, sibling, record, leaving, label);
	}
	// The turn gives the work back: an end or a suspension must not find it busy.
	port.guidance?.finishTurn(tx, record.id, run.id, false);
	releaseSpecialistTurn(deps, tx, run);
	let state: "suspended" | "ended" | "closing";
	if (action.kind === "return" && work?.dirty) {
		patchSession(
			tx,
			record.id,
			{ state: "suspended", label, bump: true },
			deps.clock(),
		);
		state = "suspended";
	} else {
		const ended = endOrMarkClosing(
			deps,
			tx,
			record,
			action.kind === "discard" ? "discarded" : "returned",
			run.id,
		);
		state = ended.state;
	}
	if (action.kind === "return" && action.forward) {
		forwardToMain(deps, tx, run, record, state, label);
		return "applied";
	}
	const messageId = action.text
		? appendSpecialistAnswer(deps, tx, run, action.text)
		: null;
	const done = endRun(deps, tx, run, "completed", null, messageId, adoption);
	if (done) traceOutcome(deps, tx, run.id, { outcome: "completed" });
	return done ? "applied" : "stale";
}
