import { playbackPosition } from "./speech-state";
import { type TurnLog } from "./turn-log";
import type { Run, RunViewing } from "../../dialogue/contracts";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { Database } from "bun:sqlite";
import type { DialogueService } from "../../dialogue";
import type { VoiceTurnInference } from "../../inference";
import type { SpeechPreparation } from "../../delivery";
import type { VoiceTurn } from "../contracts";
import type { Speech } from "./speech-state";
import { reconcileSpeechBody, spokenPrefix, spokenText } from "./spoken-text";
import { getLogger } from "../../../infrastructure/logger";
import { get, update } from "../repository";
const log = getLogger("voice-dialogue");
export type VoiceAdvance = (
	id: string,
	status: VoiceTurn["status"],
) => Promise<boolean>;
/**
 * How long a played turn waits at most for its run to end before it records what was heard: one still running then
 * keeps its own words (a hand-over's work answers with its report).
 */
const UNADOPTED_WAIT_MS = 180_000;
/** Waits for the run to end (up to its deadline), then records what was heard of it if it kept no answer. */
async function recordUnadopted(
	store: SqliteStore,
	dialogue: DialogueService,
	runId: string,
	deadlineAt: string | null | undefined,
	heard: string,
) {
	try {
		await dialogue.waitForTerminal(runId, {
			timeoutMs: Math.min(
				UNADOPTED_WAIT_MS,
				deadlineAt
					? Math.max(0, Date.parse(deadlineAt) - Date.now()) + 10_000
					: UNADOPTED_WAIT_MS,
			),
		});
		await store.write((db) =>
			dialogue.recordUnadoptedSpeechInTransaction(db, runId, heard),
		);
	} catch {
		// The store closed or the wait ended: the run's own record stands.
	}
}
type SpokenBindings = {
	speech: Speech | undefined;
	speechController: AbortController;
	generationId: string | undefined;
	sourcePrefix: string;
	bodyPrefix: string;
	detachBody: () => void;
	announcement: string;
};

/**
 * Follows one run's answer text and tool notices into the speech already started for that turn.
 * Recording what was heard stays with the caller, after the run ends or the speech fails.
 */
function watchSpokenAnswer({
	bindings,
	dialogue,
	run,
	controller,
	speechFailure,
	preparation,
	previousSpeech,
	sequence,
	startSpeech,
	store,
	utteranceId,
	clock,
	failSpeech,
	audio,
	append,
}: {
	bindings: SpokenBindings;
	dialogue: DialogueService;
	run: { id: string };
	controller: AbortController;
	speechFailure: AbortController;
	preparation: SpeechPreparation;
	previousSpeech: Speech[];
	sequence: { generation: number; nextIndex: number };
	startSpeech: () => Speech;
	store: SqliteStore;
	utteranceId: string;
	clock: () => string;
	failSpeech: (error: unknown) => void;
	audio: Map<string, Speech>;
	append: (body: string, final?: boolean) => void;
}) {
	let handoff: string | undefined;
	let departedGeneration: string | undefined;
	const rotateSpeech = () => {
		bindings.detachBody();
		previousSpeech.push(bindings.speech!);
		bindings.speechController.abort();
		bindings.speechController = new AbortController();
		sequence.generation++;
		bindings.bodyPrefix = "";
		bindings.sourcePrefix = "";
		bindings.speech = startSpeech();
		// Update the player's generation even while the next phase has nothing to play.
		const scoped = bindings.speechController.signal;
		void store
			.write((db) => {
				const current = get(db, utteranceId);
				if (!scoped.aborted && current?.status === "responding")
					update(db, utteranceId, current.revision, current.status, clock());
			})
			.catch((error) => {
				if (!scoped.aborted) failSpeech(error);
			});
	};
	const unsubscribeBody = dialogue.subscribeAnswerStream(run.id, (body) => {
		if (
			controller.signal.aborted ||
			speechFailure.signal.aborted ||
			body.generationId === departedGeneration
		)
			return;
		try {
			if (bindings.generationId !== body.generationId) {
				bindings.detachBody();
				const replacing = bindings.generationId !== undefined;
				bindings.generationId = body.generationId;
				// Freeze the prepared input's conversation once for this generation.
				preparation.context =
					dialogue.answerContext(run.id) ?? preparation.context;
				if (replacing) rotateSpeech();
				const revoke = () => {
					const reason =
						body.signal.reason ?? new Error("generation_cancelled");
					if (
						reason instanceof Error &&
						reason.message === "generation_replaced"
					) {
						// The next body is published synchronously by AnswerStreams.open.
						bindings.speechController.abort(reason);
						audio.delete(utteranceId);
					} else failSpeech(reason);
				};
				body.signal.addEventListener("abort", revoke, { once: true });
				bindings.detachBody = () =>
					body.signal.removeEventListener("abort", revoke);
				if (body.signal.aborted) return revoke();
			}
			preparation.context = {
				...preparation.context!,
				answer: spokenText(body.text),
			};
			append(body.text);
		} catch (error) {
			failSpeech(error);
		}
	});
	const unsubscribe =
		dialogue.subscribeProgress?.(run.id, (progress) => {
			if (controller.signal.aborted || bindings.speechController.signal.aborted)
				return;
			if (["failed", "cancelled", "interrupted"].includes(progress.status)) {
				bindings.speechController.abort();
				audio.delete(utteranceId);
				return;
			}
			if (progress.handoff) {
				if (progress.handoff === handoff) return;
				try {
					handoff = progress.handoff;
					departedGeneration = bindings.generationId;
					bindings.generationId = undefined;
					bindings.announcement =
						progress.announcement ?? bindings.announcement;
					rotateSpeech();
				} catch (error) {
					failSpeech(error);
				}
				return;
			}
			const newNotice =
				!!progress.announcement &&
				progress.announcement !== bindings.announcement;
			if (progress.status !== "running" && progress.status !== "queued") return;
			if (!newNotice) return;
			bindings.announcement = progress.announcement!;
			try {
				// A tool notice may follow a preamble that was already streamed.
				bindings.sourcePrefix += `${bindings.sourcePrefix ? "\n" : ""}${bindings.announcement}\n`;
				preparation.context = {
					...(dialogue.answerContext?.(run.id) ?? preparation.context!),
					answer: spokenText(bindings.sourcePrefix),
				};
				bindings.speech!.append(
					spokenPrefix(bindings.sourcePrefix, true),
					false,
					true,
				);
			} catch (error) {
				failSpeech(error);
			}
		}) ?? (() => {});
	return { unsubscribeBody, unsubscribe };
}

const waitFor = (deadlineAt: string | null | undefined) =>
	deadlineAt
		? Math.max(0, Date.parse(deadlineAt) - Date.now()) + 10_000
		: undefined;

async function waitForVoiceRun(
	dialogue: DialogueService,
	run: Run,
	signal: AbortSignal,
) {
	let final = await dialogue.waitForTerminal(run.id, {
		signal,
		timeoutMs: waitFor(run.deadlineAt),
	});
	// A toolchain may extend the deadline when it takes over the run.
	while (
		!signal.aborted &&
		final &&
		["queued", "running"].includes(final.status) &&
		final.deadlineAt &&
		Date.parse(final.deadlineAt) + 10_000 > Date.now()
	)
		final = await dialogue.waitForTerminal(run.id, {
			signal,
			timeoutMs: waitFor(final.deadlineAt),
		});
	return final;
}

export function createVoiceResponder({
	summary,
	store,
	dialogue,
	turns,
	advance,
	createSpeech,
	audio,
	linkRunInTransaction,
	clock,
	onReady,
}: {
	summary: TurnLog;
	store: SqliteStore;
	dialogue: DialogueService;
	turns: Pick<
		VoiceTurnInference,
		"validRequest" | "snapshotFor" | "skipInTransaction"
	>;
	advance: VoiceAdvance;
	createSpeech: (
		id: string,
		runId: string,
		controller: AbortController,
		preparation: SpeechPreparation,
		sequence: { generation: number; nextIndex: number },
	) => Speech;
	audio: Map<string, Speech>;
	linkRunInTransaction: (
		db: Database,
		id: string,
		runId: string,
		text?: string,
	) => void;
	clock: () => string;
	onReady?: (id: string) => void;
}) {
	async function follow(
		turn: VoiceTurn,
		run: Run,
		controller: AbortController,
	) {
		const snapshot = store.read((db) =>
			turns.snapshotFor?.(db, turn.utteranceId),
		);
		const autoSpeak = !snapshot || snapshot.voice.autoSpeak;
		const live: SpokenBindings = {
			speech: undefined,
			speechController: new AbortController(),
			generationId: undefined,
			sourcePrefix: "",
			bodyPrefix: "",
			detachBody: () => {},
			announcement: "",
		};
		const speechFailure = new AbortController();
		const sequence = { generation: 0, nextIndex: 0 };
		const previousSpeech: Speech[] = [];
		const stopSpeech = () =>
			live.speechController.abort(controller.signal.reason);
		controller.signal.addEventListener("abort", stopSpeech, { once: true });
		let preparation: SpeechPreparation | undefined;
		let unsubscribe = () => {};
		let unsubscribeBody = () => {};
		const failSpeech = (error: unknown) => {
			speechFailure.abort(error);
			live.speechController.abort(error);
			audio.delete(turn.utteranceId);
		};
		const startSpeech = () =>
			createSpeech(
				turn.utteranceId,
				run.id,
				live.speechController,
				preparation!,
				sequence,
			);
		const append = (body: string, final = false) => {
			body = reconcileSpeechBody(body, live.bodyPrefix, final);
			live.sourcePrefix += body.slice(live.bodyPrefix.length);
			live.bodyPrefix = body;
			live.speech!.append(spokenPrefix(live.sourcePrefix, final), final);
		};
		try {
			if (autoSpeak) {
				await store.write((db) =>
					turns.skipInTransaction?.(db, turn.utteranceId, "tts"),
				);
				controller.signal.throwIfAborted();
				preparation = {
					deliveryScope: "chunk",
					collection: run.projectIntake
						? undefined
						: {
								conversationId: run.conversationId,
								turnId: run.id,
								granularity: "chunk",
								chunkOrder: null,
							},
					context: dialogue.answerContext?.(run.id) ?? {
						answer: "",
						turns: [],
					},
				};
				live.speech = startSpeech();
				log.debug("voice.synthesis_started", { runId: run.id });
				({ unsubscribeBody, unsubscribe } = watchSpokenAnswer({
					bindings: live,
					dialogue,
					run,
					controller,
					speechFailure,
					preparation: preparation!,
					previousSpeech,
					sequence,
					startSpeech,
					store,
					utteranceId: turn.utteranceId,
					clock,
					failSpeech,
					audio,
					append,
				}));
			}
			const responseSignal = AbortSignal.any([
				controller.signal,
				speechFailure.signal,
			]);
			const final = await waitForVoiceRun(dialogue, run, responseSignal);
			if (controller.signal.aborted) return;
			speechFailure.signal.throwIfAborted();
			if (final && ["queued", "running"].includes(final.status)) {
				await dialogue.stopReply(run.id);
				throw new Error("dialogue_wait_timeout");
			}
			if (final?.status !== "completed")
				throw new Error(final?.error ?? "dialogue_incomplete");
			// The generation chose not to speak (ContextWindow section 2): the turn ends quietly, not as a failure.
			const screenOnly = dialogue.answerScreenOnly?.(run.id) ?? false;
			summary.answered(
				turn.utteranceId,
				screenOnly
					? "screen_only"
					: !final.answerMessageId
						? "no_answer"
						: !live.speech
							? "auto_speak_disabled"
							: undefined,
			);
			if (screenOnly || !final.answerMessageId) {
				live.speechController.abort();
				audio.delete(turn.utteranceId);
				log.debug("voice.synthesis_skipped", {
					runId: run.id,
					reason: screenOnly ? "screen_only" : "no_answer",
				});
				if (!live.speech)
					await store.write((db) =>
						turns.skipInTransaction?.(db, turn.utteranceId, "tts"),
					);
				await advance(turn.utteranceId, live.speech ? "played" : "completed");
				return;
			}
			const answer = dialogue.answerText(run.id);
			if (!answer) throw new Error("answer_missing");
			if (!live.speech) {
				log.debug("voice.synthesis_skipped", {
					runId: run.id,
					reason: "auto_speak_disabled",
				});
				await store.write((db) =>
					turns.skipInTransaction?.(db, turn.utteranceId, "tts"),
				);
				await advance(turn.utteranceId, "completed");
				return;
			}
			if (!(await advance(turn.utteranceId, "synthesizing"))) return;
			preparation!.context = dialogue.answerContext?.(run.id) ?? {
				answer,
				turns: preparation!.context?.turns ?? [],
			};
			live.announcement = final.announcement ?? live.announcement;
			// Work that runs on its own answers with its announcement, which was already spoken.
			append(answer === live.announcement ? live.bodyPrefix : answer, true);
			await live.speech.work;
			if (controller.signal.aborted) return;
			if (live.speech.error) throw live.speech.error;
			log.debug("voice.synthesis_completed", {
				runId: run.id,
				count: live.speech.chunks.size,
			});
			if (live.speech.skipped > 0)
				log.warn("voice.speech_truncated", {
					runId: run.id,
					count: live.speech.skipped,
				});
			// All streamed clauses may have played before adoption created the answer's receipt.
			if (!live.speech.chunks.size && live.speech.played.length)
				await store.write((db) =>
					dialogue.recordHeardInTransaction(
						db,
						run.id,
						live.speech!.skipped > 0 ? "partial" : "full",
						live.speech!.played.map((part) => part.text).join(""),
						playbackPosition(turn.sessionId, live.speech!.played),
					),
				);
			const moved = await advance(
				turn.utteranceId,
				live.speech.chunks.size ? "ready" : "played",
			);
			if (!live.speech.chunks.size) audio.delete(turn.utteranceId);
			else if (moved) onReady?.(turn.utteranceId);
		} catch (error) {
			live.speechController.abort();
			// An adopted answer whose speech failed reached the user only as far as it was played.
			const played = live.speech?.played ?? [];
			await store
				.write((db) =>
					dialogue.recordHeardInTransaction(
						db,
						run.id,
						played.length ? "partial" : "none",
						played.map((part) => part.text).join(""),
						playbackPosition(turn.sessionId, played),
					),
				)
				.catch(() => undefined);
			audio.delete(turn.utteranceId);
			throw error;
		} finally {
			unsubscribe();
			unsubscribeBody();
			live.detachBody();
			controller.signal.removeEventListener("abort", stopSpeech);
			if (controller.signal.aborted) {
				live.speechController.abort();
				audio.delete(turn.utteranceId);
			}
			// What was played of a run that keeps no answer is what the user heard: the chat and the record keep it once
			// the run has ended (a stop ends it just after this turn lets go; one still answering keeps its own words).
			const heard = [...previousSpeech, ...(live.speech ? [live.speech] : [])]
				.flatMap((part) => part.played)
				.map((part) => part.text)
				.join("");
			if (heard)
				void recordUnadopted(store, dialogue, run.id, run.deadlineAt, heard);
		}
	}
	return async (
		turn: VoiceTurn,
		text: string,
		transcriptionRequestIds: string[],
		controller: AbortController,
		viewing?: RunViewing,
		attachmentIds?: string[],
	) => {
		controller.signal.throwIfAborted();
		if (!transcriptionRequestIds.every((id) => turns.validRequest?.(id)))
			throw new Error("permission_revoked");
		const id = turn.utteranceId;
		let run: Run;
		try {
			run = await dialogue.submitVoice(
				{
					requestId: id,
					utteranceId: id,
					conversationId: "main",
					text,
					...(attachmentIds?.length ? { attachmentIds } : {}),
					...(viewing ? { viewing } : {}),
				},
				id,
				transcriptionRequestIds,
				(db, accepted) =>
					linkRunInTransaction(
						db,
						id,
						accepted.id,
						accepted.projectIntake ? undefined : text,
					),
				controller.signal,
			);
		} catch (error) {
			// Cancellation rolls back the run and its link together.
			if (error instanceof Error && error.message === "voice_turn_inactive")
				return;
			throw error;
		}
		summary.linked(id, run.id, run.jobId);
		return { completion: follow(turn, run, controller) };
	};
}
