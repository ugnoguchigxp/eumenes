import { type TurnLog } from "./turn-log";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { DialogueService } from "../../dialogue";
import type { TtsInference } from "../../inference";
import { toErrorCode } from "../../../infrastructure/error-code";
import type { SpeechPreparation } from "../../delivery";
import type { PcmTarget } from "./pcm-clause";
import type { Speech } from "./speech-state";
import { createSpeechQueue } from "./speech-queue";
import { get, update } from "../repository";
import { getLogger } from "../../../infrastructure/logger";
const log = getLogger("voice-dialogue");

export function createSpeechSynthesis({
	summary,
	store,
	dialogue,
	tts,
	audio,
	clock,
	canSpeak,
	makeRoomForSpeech,
	stream,
}: {
	summary: TurnLog;
	store: SqliteStore;
	dialogue: DialogueService;
	tts: Omit<TtsInference, "speakWithDelivery">;
	audio: Map<string, Speech>;
	clock: () => string;
	canSpeak: (id: string, runId: string, signal: AbortSignal) => boolean;
	makeRoomForSpeech: () => void;
	stream: (
		id: string,
		generation: number,
		signal: AbortSignal,
	) => Promise<PcmTarget | undefined>;
}) {
	return function createSpeech(
		id: string,
		runId: string,
		controller: AbortController,
		preparation: SpeechPreparation = {},
		sequence = { generation: 0, nextIndex: 0 },
	): Speech {
		makeRoomForSpeech();
		const generation = sequence.generation;
		const state = createSpeechQueue({
			controller,
			preparation,
			sequence,
			clock,
			confirmed: (count) =>
				log.debug("voice.clause_confirmed", {
					utteranceId: id,
					runId,
					generation,
					count,
				}),
			canSpeak: () =>
				audio.get(id)?.generation === generation &&
				canSpeak(id, runId, controller.signal),
			stream: () => stream(id, generation, controller.signal),
			async synthesize(text, n, clausePreparation, signal, write) {
				const started = performance.now();
				const requestId = tts.captureSpeechChunkInTransaction
					? await store.write((db) =>
							tts.captureSpeechChunkInTransaction!(db, id, n),
						)
					: undefined;
				const receipt =
					requestId && tts.executeRequest
						? await tts.executeRequest(
								requestId,
								text,
								signal,
								clausePreparation,
								write &&
									((actual, bytes, delivery) => {
										if (actual !== requestId)
											throw new Error("permission_revoked");
										write(actual, bytes, delivery);
									}),
							)
						: undefined;
				const wav = receipt
					? (receipt.value as Uint8Array)
					: await tts.speak(text, signal);
				summary.speech(id)?.synthesized(started);
				return { requestId, receipt, wav };
			},
			publish(_chunk, { receipt }, adopt) {
				return store.write((db) => {
					const turn = get(db, id);
					if (
						!turn ||
						turn.runId !== runId ||
						audio.get(id)?.generation !== generation ||
						!["responding", "synthesizing", "ready"].includes(turn.status) ||
						controller.signal.aborted
					)
						return false;
					if (receipt && !tts.acceptInTransaction?.(db, receipt))
						throw new Error("permission_revoked");
					if (receipt?.delivery && preparation.deliveryScope !== "chunk")
						dialogue.recordAnswerDeliveryInTransaction?.(
							db,
							runId,
							receipt.delivery,
						);
					adopt();
					return update(db, id, turn.revision, turn.status, clock());
				});
			},
			ready(chunk, first, elapsedMs) {
				if (first)
					log.debug("voice.first_chunk_ready", {
						utteranceId: id,
						runId,
						inferenceId: chunk.requestId,
						durationMs: elapsedMs,
					});
				log.debug("voice.chunk_ready", {
					utteranceId: id,
					generation,
					chunkIndex: chunk.index,
				});
			},
			skipped(n, error) {
				log.warn("voice.speech_skipped", {
					utteranceId: id,
					runId,
					count: n,
					reason: toErrorCode(error, "tts_failed"),
				});
			},
		});
		audio.set(id, state);
		return state;
	};
}
