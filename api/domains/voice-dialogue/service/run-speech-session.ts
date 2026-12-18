import type { RunSpeechDeps } from "./run-speech";
import type { RunSpeechEvent, RunSpeechPlayed, RunPcm } from "../contracts";
import {
	playbackPosition,
	type Speech,
	type SpeechChunk,
} from "./speech-state";
import { createSpeechQueue } from "./speech-queue";
import { recordRunSpeech } from "./run-speech-record";
import { reconcileSpeechBody, spokenPrefix } from "./spoken-text";
import { spokenBySpeaker } from "./speech-claims";
import { toErrorCode } from "../../../infrastructure/error-code";
import { createSpeechLog, speechDetails } from "./turn-log";
import { getLogger, withLogContext } from "../../../infrastructure/logger";
const log = getLogger("voice-dialogue");

function logSpeechEnd(
	identity: { runId: string; sessionId: string },
	summary: ReturnType<typeof createSpeechLog>,
	reason?: string,
) {
	const code = reason ? toErrorCode(reason, "tts_failed") : undefined;
	const fields = { ...identity, reason: code };
	const cancelled =
		code &&
		[
			"cancelled",
			"generation_cancelled",
			"disconnected",
			"permission_revoked",
		].includes(code);
	if (code === "disconnected" || code === "speech_timeout")
		log.warn("voice.speech_interrupted", fields);
	else if (code && !cancelled) log.error("voice.speech_failed", fields);
	log.info("voice.speech_summary", {
		...fields,
		...summary.fields(),
		status: !code ? "played" : cancelled ? "cancelled" : "failed",
	});
}

function heardText(past: Speech[], speech?: Speech) {
	return [...past, ...(speech ? [speech] : [])]
		.flatMap((s) => s.played)
		.sort((a, b) => a.index - b.index)
		.map((c) => c.text)
		.join("");
}

function acknowledgeChunk(
	speech: Speech,
	chunk: SpeechChunk,
	audible: boolean,
) {
	if (audible) speech.played.push({ index: chunk.index, text: chunk.text });
	else speech.skipped++;
	speech.played.sort((a, b) => a.index - b.index);
	speech.chunks.delete(chunk.index);
	speech.markPlayed(chunk.index);
	speech.wake();
}

function emitReadyChunk(
	identity: Pick<RunPcm, "runId" | "sessionId">,
	next: string,
	emit: (event: RunSpeechEvent) => void,
	chunk: SpeechChunk,
	first: boolean,
	elapsed: number,
) {
	const { runId } = identity;
	log.debug("voice.chunk_ready", {
		runId,
		count: chunk.index,
		inferenceId: chunk.requestId,
		bytes: chunk.wav.length,
	});
	if (first)
		log.debug("voice.first_chunk_ready", { runId, durationMs: elapsed });
	if (chunk.streamed) return;
	emit({
		...identity,
		type: "audio",
		generationId: next,
		index: chunk.index,
		text: chunk.text,
		wav: Buffer.from(chunk.wav).toString("base64"),
		delivery: chunk.delivery,
	});
}

const currentRequest = (turns: RunSpeechDeps["turns"], ref?: string | null) =>
	!ref || !!(turns.liveRequest?.(ref) ?? turns.validRequest?.(ref));

function currentRun(
	deps: RunSpeechDeps,
	runId: string,
	screenId: string,
	speech: Speech | undefined,
	forPlayback: boolean,
) {
	const { store, turns, dialogue } = deps;

	const run = dialogue.get(runId);
	if (
		deps.externalActive() ||
		!run ||
		!["queued", "running", "completed"].includes(run.status) ||
		!turns.isPlaybackScreen?.(screenId) ||
		!spokenBySpeaker(run, dialogue)
	)
		return false;
	if (run.status === "queued") return !forPlayback;
	const ref = store.read((db) => turns.requestFor?.(db, runId, "llm"));
	return (
		currentRequest(turns, ref) &&
		[...(speech?.chunks.values() ?? [])].every((chunk) =>
			currentRequest(turns, chunk.requestId),
		)
	);
}

export function createRunSpeechSession(
	deps: RunSpeechDeps,
	input: {
		id: string;
		runId: string;
		screenId: string;
		signal: AbortSignal;
		pcm?: boolean;
		remove: () => void;
	},
) {
	const { store, dialogue, tts, turns } = deps;
	const { id: sessionId, runId, screenId } = input;
	const identity = { runId, sessionId };
	const summary = createSpeechLog();
	let emit: (event: RunSpeechEvent) => void = () => {};
	let end = () => {};
	let sendPcm: ((value: RunPcm) => void) | undefined;
	let closed = false,
		adopted = false,
		recording = false;
	let generationId = "",
		prefix = "";
	let queued = false;
	let speech: Speech | undefined;
	let generation = new AbortController();
	const sequence = { generation: 0, nextIndex: 0 };
	const past: Speech[] = [];
	const cleanups: Array<() => void> = [];
	const register = (stop: () => void) => {
		if (closed) stop();
		else cleanups.push(stop);
	};
	const acknowledged = new Set<number>();
	const valid = (forPlayback = false) =>
		!closed && currentRun(deps, runId, screenId, speech, forPlayback);
	async function record(full: boolean) {
		const heard = speech?.played ?? [];
		const position = playbackPosition(screenId, heard);
		await recordRunSpeech(
			deps,
			runId,
			heardText(past, speech),
			full,
			adopted && (!full || position?.position === heard.length)
				? position
				: undefined,
		);
	}
	function close(reason?: string) {
		if (closed) return;
		closed = true;
		logSpeechEnd(identity, summary, reason);
		for (const cleanup of cleanups.splice(0)) cleanup();
		generation.abort(new Error(reason ?? "speech_finished"));
		speech?.chunks.clear();
		input.remove();
		emit(
			reason
				? { ...identity, type: "error", reason }
				: { ...identity, type: "finished" },
		);
		end();
		if (!recording) {
			recording = true;
			void record(false);
		}
	}
	function finishIfPlayed() {
		if (!closed && adopted && speech?.finished && !speech.chunks.size) {
			recording = true;
			const full = speech.skipped === 0;
			void record(full);
			close();
		}
	}
	function append(body: string, final = false) {
		prefix = reconcileSpeechBody(body, prefix, final);
		speech!.append(spokenPrefix(prefix, final), final);
	}
	function replaceGeneration(next: string) {
		generation.abort(new Error("generation_replaced"));
		if (speech) {
			speech.chunks.clear();
			past.push(speech);
			speech = undefined;
		}
		generation = new AbortController();
		generationId = next;
		prefix = "";
	}
	function start(next: string, signal?: AbortSignal) {
		replaceGeneration(next);
		const local = generation;
		sequence.generation++;
		if (signal) {
			const abort = () => {
				if (local !== generation || closed) return;
				// A replacement follows synchronously; do not close the session between its generations.
				if (
					signal.reason instanceof Error &&
					signal.reason.message === "generation_replaced"
				) {
					local.abort(signal.reason);
					speech?.chunks.clear();
				} else close(toErrorCode(signal.reason, "generation_cancelled"));
			};
			signal.addEventListener("abort", abort, {
				once: true,
				signal: local.signal,
			});
			if (signal.aborted) {
				abort();
				return;
			}
		}
		emit({ ...identity, type: "generation", generationId });
		const run = dialogue.get(runId)!;
		const canSpeak = () =>
			!local.signal.aborted && local === generation && valid(true);
		speech = createSpeechQueue({
			controller: local,
			sequence,
			clock: deps.clock,
			preparation: {
				deliveryScope: "chunk",
				context: dialogue.answerContext(runId) ?? undefined,
				collection: {
					conversationId: run.conversationId,
					turnId: runId,
					granularity: "chunk",
					chunkOrder: null,
				},
			},
			confirmed: (count) =>
				log.debug("voice.clause_confirmed", {
					runId,
					count,
				}),
			canSpeak,
			stream: () =>
				input.pcm && sendPcm
					? {
							signal: local.signal,
							send: (frame) => {
								if (!canSpeak()) throw new Error("permission_revoked");
								sendPcm?.({ ...identity, generationId: next, frame });
							},
						}
					: undefined,
			async synthesize(text, index, preparation, signal, write) {
				log.debug("voice.chunk_synthesis_started", { runId, count: index });
				const started = performance.now();
				const result = await withLogContext(
					{ runId, debugComponents: speechDetails },
					async () =>
						tts.speakWithDelivery
							? tts.speakWithDelivery(text, signal, preparation, write)
							: { wav: await tts.speak(text, local.signal) },
				);
				summary.synthesized(started);
				if (result.wav.length > 4_000_000) throw new Error("audio_too_large");
				return result;
			},
			async publish(chunk, _result, accept) {
				if (!canSpeak() || !currentRequest(turns, chunk.requestId))
					throw new Error("permission_revoked");
				accept();
				return true;
			},
			ready(chunk, first, elapsed) {
				if (closed || local !== generation || local.signal.aborted) return;
				emitReadyChunk(identity, next, emit, chunk, first, elapsed);
			},
			skipped(index, error) {
				log.warn("voice.speech_skipped", {
					runId,
					count: index,
					reason: toErrorCode(error, "tts_failed"),
				});
			},
		});
		const current = speech;
		void current.work.then(() => {
			if (closed || local !== generation || local.signal.aborted) return;
			if (current.error) close(toErrorCode(current.error, "tts_failed"));
			else finishIfPlayed();
		});
	}
	return {
		runId,
		screenId,
		close,
		connect(
			send: typeof emit,
			finish: () => void,
			pcm?: (value: RunPcm) => void,
		) {
			sendPcm = pcm;
			emit = send;
			end = finish;
			emit({ ...identity, type: "start" });
			const aborted = () => close("cancelled");
			input.signal.addEventListener("abort", aborted, { once: true });
			cleanups.push(() => input.signal.removeEventListener("abort", aborted));
			const timer = setTimeout(() => close("speech_timeout"), 600_000);
			cleanups.push(() => clearTimeout(timer));
			if (input.signal.aborted || !valid()) {
				close("permission_revoked");
				return () => {};
			}
			queued = dialogue.get(runId)?.status === "queued";
			register(
				dialogue.subscribeAnswerStream(runId, (body) => {
					if (closed || queued) return;
					try {
						if (generationId !== body.generationId)
							start(body.generationId, body.signal);
						if (!closed && speech) append(body.text);
					} catch (error) {
						close(toErrorCode(error, "tts_failed"));
					}
				}),
			);
			register(
				dialogue.subscribeProgress(runId, (value) => {
					if (closed) return;
					try {
						queued = value.status === "queued";
						if (queued && speech) {
							// Invalidate buffered audio while the next answer still waits for the queue.
							replaceGeneration(crypto.randomUUID());
							emit({ ...identity, type: "generation", generationId });
						}
						if (["failed", "cancelled", "interrupted"].includes(value.status)) {
							close(value.error ?? "generation_cancelled");
							return;
						}
						if (value.status !== "completed" || adopted) return;
						adopted = true;
						if (!speech) start(crypto.randomUUID());
						append(
							dialogue.get(runId)?.answerMessageId ? value.text : prefix,
							true,
						);
						finishIfPlayed();
					} catch (error) {
						close(toErrorCode(error, "tts_failed"));
					}
				}),
			);
			register(
				store.onCommit(() => {
					if (!closed && !valid()) close("permission_revoked");
				}),
			);
			const changed = turns.onChange?.(() => {
				if (!closed && !valid()) close("permission_revoked");
			});
			if (changed) register(changed);
			return () => close("disconnected");
		},
		async played(value: RunSpeechPlayed) {
			const report = { ...identity, chunkIndex: value.index };
			log.debug("voice.playback_report_received", report);
			if (!valid(true) || value.generationId !== generationId || !speech)
				throw new Error("speech_session_stale");
			if (acknowledged.has(value.index)) return;
			const current = speech,
				chunk = current.chunks.get(value.index);
			if (!chunk) throw new Error("speech_session_stale");
			// Serialize receipt handling with source invalidation and other playback acknowledgements.
			const accepted = await store.write(
				() =>
					valid(true) && current === speech && current.chunks.has(value.index),
			);
			if (current !== speech) throw new Error("speech_session_stale");
			if (acknowledged.has(value.index)) return;
			if (!accepted || closed) throw new Error("speech_session_stale");
			acknowledged.add(value.index);
			acknowledgeChunk(current, chunk, value.audible);
			summary.played(value.audible, value);
			log.debug("voice.playback_report_accepted", report);
			finishIfPlayed();
		},
	};
}
