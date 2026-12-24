import { recordSelfUse, selfCurrent } from "./agent-self";
import { runViewingResource } from "../repository/resources";
import { saveLatestSearch } from "../repository/search-offers";
import {
	historyOnlyScreen,
	historyOnlyScreenScope,
	sentScreen,
} from "./run-screen";
import { lastShownSearch } from "./tool-exchange";
import type { Database } from "bun:sqlite";
import { recordUtteranceInTransaction } from "./utterances";
import type { HandlerDefinition } from "../../queue";
import type { AnswerAdoptionInference, Receipt } from "../../inference";
import type { ImageAnswerTrace } from "../../conversation";
import { hostDelivery, type DeliveryEmotion } from "../../delivery";
import { jstSeconds } from "../../../infrastructure/jst-time";
import { getLogger } from "../../../infrastructure/logger";
import type { Run } from "../contracts";
import type { ToolchainRoutingPort } from "../contracts/toolchains";
import {
	byId,
	linkAnswer,
	saveRunArtifactOpen,
	transition,
} from "../repository";
import {
	cancelWorkIntake,
	finishWorkIntake,
	workIntake,
} from "../repository/work-intake";
import { artifactLaunchers, type ArtifactRequest } from "./artifact-open";
import {
	DEFAULT_DEADLINE_MS,
	GENERATE_KIND,
	type DialogueDeps,
	type GenerateInput,
	type GeneratePayload,
} from "./context";
import type {
	GenerationOutcome,
	Handover,
	ReadSources,
} from "./executor-context";
import { eventFields, SIDE_EFFECTS } from "./event-fields";
import { generationStale } from "./generation-stream";
import { adoptMemoryWindow } from "./memory-window";
import { consumeAnswer } from "./result-intake";
import { acceptRunAnswer, endRun, type RunEndState } from "./run-end";
import { maybeEnqueueCompactionInTransaction } from "./compaction-summary";
import { carriedToolCalls, type ExchangeStep } from "./tool-exchange";
import { currentWorkSources } from "./work-intent";

const log = getLogger("dialogue");

export type GenerationResult = {
	screenOnly?: boolean;
	operationApplied?: boolean;
	artifactRequest?: GenerationOutcome["artifactRequest"];
	finishSilentReplyInTransaction?: GenerationOutcome["finishSilentReplyInTransaction"];
	debugTarget?: string;
	imageAnswer?: ImageAnswerTrace;
	/** The speech the generation ends with ("" for silence or a handover). */
	text: string;
	replyError?: GenerationOutcome["replyError"];
	receipt?: Receipt;
	/** The feeling the agent chose for its reply: the reply's voice tone and motion (never judged again). */
	emotion?: DeliveryEmotion;
	/** A delegation ended the generation: the announcement was delivered and a session took the conversation over. */
	handover?: Handover;
	/** Its searches and hand-overs: kept with the agent's utterance that ends the turn. */
	exchange?: ExchangeStep[];
	/** Sources referenced by read tools during this turn, merged into the run's provenance manifest. */
	readSources?: ReadSources;
	/** The trace of an utterance generation that answered without handing work over. */
	selection?: Omit<
		Parameters<ToolchainRoutingPort["recordSelectionInTransaction"]>[1],
		"runId"
	>;
};
export type GenerationHandler = HandlerDefinition<
	GeneratePayload,
	GenerateInput,
	GenerationResult
>;

/** The actions that commit a side effect (section 8.2); reads and searches are not among them. */
/**
 * A generation that committed an action and then was not adopted (section 13): its speech is dropped and a new
 * generation of the run starts on the trigger "not adopted", once. False when it committed nothing, or already
 * was such a retry.
 */
function retryNotAdopted(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	input: GenerateInput | null | undefined,
	payload: GeneratePayload,
	/** Retry even without a committed action if a source or the agent's presentation changed. */
	force = false,
): boolean {
	if (!input || payload.notAdopted) return false;
	const committed =
		force ||
		deps.continuity.events
			.loggedAfterInTransaction(tx, run.conversationId, input.lastSeq)
			.some(
				(event) =>
					event.type === "acted" &&
					event.by === "agent" &&
					SIDE_EFFECTS.has(String(eventFields(event).action)),
			);
	if (!committed) return false;
	const { job } = deps.queue.enqueueInTransaction(tx, {
		scope: "dialogue",
		kind: GENERATE_KIND,
		dedupeKey: `not-adopted:${run.id}:${run.revision}`,
		payload: {
			runId: run.id,
			notAdopted: true,
			...(input.selfContext?.forgotten
				? {
						commandNote:
							"依頼されたあなたの姿についての忘却は適用済みです。操作は繰り返さず、結果を伝えます。",
					}
				: {}),
		},
		subjectRef: run.id,
		lane: "interactive",
		resourceKey: "inference.llm",
		maxAttempts: 1,
		concurrencyKey: `conversation:${run.conversationId}`,
		deadlineAtMs: Date.parse(run.deadlineAt!),
	});
	linkAnswer(tx, run.id, job.id);
	return transition(tx, run.id, run.revision, "queued", deps.clock());
}

/** Only a turn with a saved decision is safe to replay after the queue loses its worker. */
function recoverWorkIntake(deps: DialogueDeps, tx: Database, run: Run) {
	const intake = workIntake(tx, run.id);
	if (!intake || intake.state === "cancelled") return false;
	const now = deps.clock();
	const original = run.deadlineAt ? Date.parse(run.deadlineAt) : Infinity;
	if (run.deadlineFixed && original <= Date.parse(now)) return false;
	const deadlineAtMs = run.deadlineFixed
		? original
		: Date.parse(now) + DEFAULT_DEADLINE_MS;
	const { job } = deps.queue.enqueueInTransaction(tx, {
		kind: GENERATE_KIND,
		scope: "dialogue",
		dedupeKey: `recover-work:${run.id}:${run.revision}`,
		payload: { runId: run.id, notAdopted: true },
		subjectRef: run.id,
		lane: "interactive",
		concurrencyKey: `conversation:${run.conversationId}`,
		deadlineAtMs: Number.isFinite(deadlineAtMs) ? deadlineAtMs : null,
	});
	linkAnswer(
		tx,
		run.id,
		job.id,
		job.deadlineAtMs === null
			? undefined
			: new Date(job.deadlineAtMs).toISOString(),
	);
	return transition(tx, run.id, run.revision, "queued", now);
}

/** A failed adoption ends the run and the decision it carried. */
/**
 * A failed generation's utterances join the log unanswered: the user saw the failure and says it again if it still
 * matters. Left pending, every later generation would answer them all again, and a pile of them made the model
 * answer each in turn without end (2026-10-24). A cancelled run keeps them pending (the user stopped it).
 */
function handleFailedUtterances(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	input: GenerateInput | null | undefined,
) {
	if (input?.final.kind === "utterances")
		deps.continuity.events.handleInTransaction(
			tx,
			run.conversationId,
			input.final.seqs,
		);
}

/**
 * What the agency gave this run's reply (memory, notes, its state) and the words a model call of it took (eumenes-steer)
 * rest in the run's input, so forgetting them forgets the reply. False when any of it is gone: the reply is not adopted.
 */
function recordAgencyInput(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	readSources?: ReadSources,
): boolean {
	const memory = deps.memory?.referenceInputs;
	const given = deps.agency?.replyInputInTransaction?.(tx, run.id) ?? null;
	const steered = steeredIds(deps, tx, run);
	const taken =
		steered.length && memory
			? memory.captureInTransaction(tx, { messageIds: steered })
			: null;
	const readCaptured =
		readSources && memory
			? memory.captureInTransaction(tx, {
					messageIds: readSources.messageIds,
					itemIds: readSources.itemIds,
				})
			: null;
	const readAllSources = [
		...new Set([
			...(readCaptured?.sources ?? []),
			...(readSources?.messageIds ?? []),
			...(readSources?.itemIds?.map((itemId) => `memory:${itemId}`) ?? []),
			...(readSources?.sources ?? []),
		]),
	];
	const readValid =
		!readAllSources.length ||
		!memory ||
		memory.staleInTransaction(tx, readAllSources).length === 0;
	const known =
		memory && (given || taken || readAllSources.length)
			? memory.readRunInTransaction(tx, run.id)
			: null;
	if (memory && known)
		memory.recordRunInTransaction(tx, run.id, {
			sources: [
				...new Set([
					...known.sources,
					...(given?.sources ?? []),
					...(taken?.sources ?? []),
					...readAllSources,
				]),
			],
			complete:
				known.complete &&
				(given?.complete ?? true) &&
				(taken?.complete ?? true),
		});
	return (given?.complete ?? true) && (taken?.complete ?? true) && readValid;
}

const steeredIds = (deps: DialogueDeps, tx: Database, run: Run) =>
	deps.agency?.steeredInTransaction?.(tx, run.id) ?? [];

/**
 * Words the user sent while this run's reply was written and a model call of it took (eumenes-steer) are answered by
 * this reply: they join the log with it, so no run answers them a second time. The reply that was not adopted leaves
 * them pending, for the next run.
 */
function handleSteered(deps: DialogueDeps, tx: Database, run: Run) {
	for (const id of steeredIds(deps, tx, run)) {
		const seqs = deps.continuity.events
			.ofMessageInTransaction(tx, id)
			.filter(
				(event) =>
					event.conversationId === run.conversationId &&
					event.status === "pending" &&
					event.type === "said" &&
					event.by === "user",
			)
			.map((event) => event.seq);
		if (seqs.length)
			deps.continuity.events.handleInTransaction(tx, run.conversationId, seqs);
	}
}

function fail(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	code: string,
	input: GenerateInput,
) {
	if (run.agentTaskId) deps.agents?.failAnswerInTransaction(tx, run.id, code);
	if (endRun(deps, tx, run, "failed", code))
		handleFailedUtterances(deps, tx, run, input);
	deps.toolchains?.settleSelectionInTransaction(tx, run.id, {
		outcome: "failed",
		code,
	});
	return { status: "failed" as const, errorCode: code };
}

function adoptArtifactRequest(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	request: ArtifactRequest,
) {
	const reading = request.kind === "read_screen_result";
	if (!currentWorkSources(deps, tx, conversationId, request.sources))
		return {
			text: reading
				? "元の依頼が更新されたため、結果を確認できませんでした。"
				: "元の依頼が更新されたため、画面を開けませんでした。",
		};
	const launcher = artifactLaunchers(deps, tx).find(
		({ id }) => id === request.artifactRevisionId,
	);
	if (reading) {
		const value = launcher
			? deps.toolchains?.latestScreenResultInTransaction?.(tx, launcher.id)
			: undefined;
		if (!launcher || value === undefined)
			return { text: "その画面の最終結果は確認できません。" };
		return {
			text: value ?? "確定した結果はまだありません。",
			resultOf: { artifactRevisionId: launcher.id, title: launcher.title },
		};
	}
	return launcher
		? {
				text: `「${launcher.label}」の画面を表示します。`,
				revisionId: launcher.id,
			}
		: { text: "指定された画面の公開状態が変わったため、開けませんでした。" };
}

// A settings change can arrive after the last streamed token, before adoption.
function settleStale(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	input: GenerateInput,
	payload: GeneratePayload,
	reason: string,
) {
	const refresh =
		reason === "memory_stale" &&
		(!!input.argumentMemory ||
			!selfCurrent(deps, tx, input.conversationId, input.selfContext));
	return retryNotAdopted(deps, tx, run, input, payload, refresh)
		? ("applied" as const)
		: fail(deps, tx, run, reason, input);
}

/**
 * The adoption of a generation in the queue writer transaction (the ContextWindow specification, sections 8 and
 * 11.3): the speech becomes the assistant message and the agent's `said` event, the handled utterances join the
 * log, and the run ends.
 */
export function createGenerationSettlement(
	deps: DialogueDeps,
): GenerationHandler["settleInTransaction"] {
	const { memory, clock, id, conversation, continuity } = deps;
	const larm: AnswerAdoptionInference = deps.larm;
	const events = continuity.events;
	return (tx, claim, input, outcome) => {
		const run = byId(tx, claim.payload.runId);
		if (!run) return "stale";
		if (outcome.type === "success") {
			const result = outcome.result;
			if (!input) return "stale";
			// A handed-over run is queued behind its session already; nothing more is adopted here.
			if (result.handover) {
				// Words the handing-over reply took are answered by it.
				if (input.final.kind === "utterances") handleSteered(deps, tx, run);
				return "applied";
			}
			if (
				run.status !== "running" ||
				run.revision !== input.revision ||
				run.jobId !== claim.jobId
			)
				return "stale";
			const stale = generationStale(deps, tx, input);
			if (stale) return settleStale(deps, tx, run, input, claim.payload, stale);
			if (result.operationApplied !== undefined) {
				const intake = workIntake(tx, run.id);
				if (
					intake?.plan?.kind !== "conversation_operation" ||
					!currentWorkSources(deps, tx, run.conversationId, intake.sources)
				) {
					cancelWorkIntake(tx, run.id);
					return fail(deps, tx, run, "work_intake_source_changed", input);
				}
			}
			// What the agency or read tools gave the reply is gone (forgotten meanwhile): it is written again, not adopted.
			if (!recordAgencyInput(deps, tx, run, result.readSources)) {
				const retried = retryNotAdopted(
					deps,
					tx,
					run,
					input,
					claim.payload,
					true,
				);
				log.warn("dialogue.adoption_rejected", {
					runId: run.id,
					phase: "agency_input",
					reason: "memory_stale",
					status: retried ? "queued" : "failed",
				});
				return retried ? "applied" : fail(deps, tx, run, "memory_stale", input);
			}
			// Keep sub-agent answer consumption atomic with memory/LARM adoption so a failed adoption never loses the report.
			tx.exec("SAVEPOINT settle_adopt");
			const rollbackAdopt = () => {
				tx.exec("ROLLBACK TO settle_adopt");
				tx.exec("RELEASE settle_adopt");
			};
			// The answer spoke of a report whose evidence changed since (H4/R8): it is not adopted, nor is the report.
			if (input.agent && !consumeAnswer(deps, tx, run, input.agent)) {
				rollbackAdopt();
				return fail(deps, tx, run, "report_invalidated", input);
			}
			if (input.memory && memory) {
				const adopted = adoptMemoryWindow(memory, tx, run, input.memory);
				if (!adopted.ok) {
					rollbackAdopt();
					return retryNotAdopted(deps, tx, run, input, claim.payload)
						? "applied"
						: fail(deps, tx, run, adopted.reason, input);
				}
			}
			const adoption =
				input.storedAnswer && input.requestId
					? (larm.prepareAnswerAdoptionInTransaction?.(
							tx,
							input.requestId,
							result.receipt,
						) ?? null)
					: null;
			if (
				result.receipt &&
				!(input.storedAnswer
					? adoption
					: larm.acceptInTransaction?.(tx, result.receipt))
			) {
				rollbackAdopt();
				memory?.discardUsageInTransaction(tx, run.id);
				return retryNotAdopted(deps, tx, run, input, claim.payload)
					? "applied"
					: fail(deps, tx, run, "permission_revoked", input);
			}
			tx.exec("RELEASE settle_adopt");
			// A turn the host answered itself (its own words, or nothing) has no model answer to accept: its request is
			// accepted as the host's answer, so what stands on it (the voice turn) goes on as for a model answer. One that
			// can no longer be accepted only means nothing stands on it: the run still completes.
			if (
				!result.receipt &&
				!(input.storedAnswer ? adoption : acceptRunAnswer(deps, tx, run))
			)
				log.warn("dialogue.answer_request_not_accepted", {
					runId: run.id,
					reason: "permission_revoked",
				});
			if (input.final.kind === "utterances") {
				events.handleInTransaction(tx, run.conversationId, input.final.seqs);
				handleSteered(deps, tx, run);
			}
			const artifactRequest =
				result.artifactRequest &&
				adoptArtifactRequest(
					deps,
					tx,
					run.conversationId,
					result.artifactRequest,
				);
			const silent = artifactRequest
				? undefined
				: result.finishSilentReplyInTransaction?.(tx);
			const text = artifactRequest?.text ?? silent ?? result.text;
			if (result.operationApplied !== undefined)
				finishWorkIntake(tx, run.id, {
					state: result.operationApplied && !silent ? "accepted" : "failed",
					say: "",
				});
			let messageId: string | null = null;
			const external =
				!result.screenOnly &&
				(deps.externalOutput?.offer(tx, run, text) ?? false);
			if (text.trim() && !external) {
				messageId = id();
				conversation.appendInTransaction(tx, {
					id: messageId,
					conversationId: run.conversationId,
					role: "assistant",
					text,
					createdAt: clock(),
					runId: run.id,
				});
				if (run.sourceKind === "notice" && deps.resourceLedger) {
					const uri = runViewingResource(tx, run.id);
					const resource =
						uri &&
						deps.resourceLedger.byUriInTransaction(tx, run.conversationId, uri);
					if (resource && !resource.forgottenAt)
						deps.resourceLedger.linkMessageInTransaction(tx, messageId, [
							resource.id,
						]);
				}
				deps.agency?.linkReplyResourcesInTransaction?.(
					tx,
					run.conversationId,
					run.id,
					messageId,
				);
				if (result.imageAnswer) {
					if (
						result.imageAnswer.requestId !== result.receipt?.requestId ||
						result.imageAnswer.attemptId !== result.receipt.attemptId
					)
						throw new Error("image_answer_receipt_mismatch");
					conversation.recordImageAnswerInTransaction(
						tx,
						messageId,
						result.imageAnswer,
						clock(),
					);
				}
				said(deps, tx, run, messageId, text, result, input);
				if (artifactRequest?.resultOf)
					conversation.input.markScreenResultInTransaction(
						tx,
						run.conversationId,
						[run.inputMessageId, messageId],
						{ ...artifactRequest.resultOf, sessionId: run.id },
					);
				const delivery = result.emotion
					? hostDelivery(result.emotion)
					: result.receipt?.delivery?.version === 2
						? result.receipt.delivery
						: null;
				if (delivery)
					conversation.recordAnswerDeliveryInTransaction(
						tx,
						run.id,
						run.conversationId,
						delivery,
					);
			}

			saveLatestSearch(
				tx,
				run.id,
				messageId ?? run.inputMessageId,
				lastShownSearch(result.exchange ?? []),
			);
			if (result.selection)
				deps.toolchains?.recordSelectionInTransaction(tx, {
					runId: run.id,
					utteranceId: run.utteranceId ?? null,
					requestId: run.requestId ?? null,
					...result.selection,
				});
			const done = endRun(
				deps,
				tx,
				run,
				"completed",
				result.replyError ?? null,
				messageId,
				adoption,
			);
			if (input.storedAnswer && !done) throw new Error("answer_adoption_stale");
			if (done && artifactRequest?.revisionId)
				saveRunArtifactOpen(tx, run.id, artifactRequest.revisionId);
			if (
				done &&
				(result.selection || workIntake(tx, run.id)?.state === "accepted")
			)
				deps.toolchains?.settleSelectionInTransaction(tx, run.id, {
					outcome: "completed",
				});
			if (done && result.debugTarget)
				deps.debugDiagnostics?.enqueue(
					tx,
					run.conversationId,
					result.debugTarget,
					run.id,
					true,
				);
			if (done)
				maybeEnqueueCompactionInTransaction(
					deps,
					tx,
					run.conversationId,
					input.limits,
				);
			return done ? "applied" : "stale";
		}
		// A run that is already terminal (e.g. cancelled), or handed over to another job, keeps its state.
		if (run.status !== "queued" && run.status !== "running") return "applied";
		if (run.jobId !== claim.jobId) return "applied";
		if (outcome.type === "interrupted" && recoverWorkIntake(deps, tx, run))
			return "applied";
		// A failure after an action committed starts the "not adopted" generation instead of ending the run. So does
		// a generation aborted while streaming because the memory it stood on changed (generationStale): its partial
		// body was dropped with the abort, and it is written again like one found stale at adoption.
		if (
			outcome.type !== "retry" &&
			retryNotAdopted(
				deps,
				tx,
				run,
				input,
				claim.payload,
				outcome.type === "failed" && outcome.errorCode === "memory_stale",
			)
		)
			return "applied";
		const next: [RunEndState | "queued", string | null] =
			outcome.type === "retry"
				? ["queued", outcome.errorCode]
				: outcome.type === "failed"
					? ["failed", outcome.errorCode]
					: outcome.type === "expired"
						? ["failed", "deadline_exceeded"]
						: ["interrupted", outcome.errorCode];
		if (run.agentTaskId)
			deps.agents?.failAnswerInTransaction(
				tx,
				run.id,
				next[1] ?? "answer_failed",
			);
		if (next[0] !== "queued")
			deps.toolchains?.settleSelectionInTransaction(tx, run.id, {
				outcome: outcome.type === "expired" ? "expired" : "failed",
				code: next[1],
			});
		if (next[0] !== "queued") cancelWorkIntake(tx, run.id);
		const moved =
			next[0] === "queued"
				? transition(tx, run.id, run.revision, "queued", clock(), next[1])
				: endRun(deps, tx, run, next[0], next[1]);
		if (moved && next[0] === "failed")
			handleFailedUtterances(deps, tx, run, input);
		return moved ? "applied" : "stale";
	};
}

/** What later turns see of this turn's searches and hand-overs (the tool-call reliability design, P1). */
const toolCallsOf = (deps: DialogueDeps, result: GenerationResult) =>
	result.exchange?.length ? carriedToolCalls(result.exchange) : [];

/**
 * The agent's utterance as an event (section 8.1). A text-only reply is delivered in full when it is stored; a spoken one waits for its playback's `delivered`.
 */
function said(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	messageId: string,
	text: string,
	result: GenerationResult,
	input: GenerateInput,
) {
	recordSelfUse(deps, tx, input, messageId, text);
	const events = deps.continuity.events;
	const at = jstSeconds(Date.parse(deps.clock()));
	const screen = sentScreen(tx, run.id);
	const effectiveScreen =
		screen === undefined ? deps.screens?.current(run.conversationId) : screen;
	const historyOnly =
		result.artifactRequest?.kind === "read_screen_result" ||
		historyOnlyScreen(deps, tx, effectiveScreen);
	const screenScope = historyOnlyScreenScope(deps, tx, effectiveScreen);
	const { event } = events.appendInTransaction(tx, {
		conversationId: run.conversationId,
		at,
		type: "said",
		by: "agent",
		fields: { text, ...(historyOnly ? { memory: "history_only" } : {}) },
		messageIds: [messageId],
		deliveryKey: `run:${run.id}`,
	});
	const spoken =
		!result.screenOnly &&
		!!run.utteranceId &&
		(deps.larm.snapshotFor?.(tx, run.id)?.voice.autoSpeak ?? true);
	// The reply takes its place in the input's order now (a user who cuts in speaks after it); a spoken one is
	// revised to what was heard when its playback reports (`recordHeardInTransaction`).
	recordUtteranceInTransaction(deps, tx, {
		conversationId: run.conversationId,
		speaker: "agent",
		text,
		messageId,
		at: deps.clock(),
		toolCalls: toolCallsOf(deps, result),
		...(screenScope ? { screenScope } : {}),
	});
	if (spoken) return;
	events.appendInTransaction(tx, {
		conversationId: run.conversationId,
		at,
		type: "delivered",
		by: "host",
		fields: { ref: event.id, heard: "full" },
		dedupeKey: `delivered:${event.id}`,
	});
}
