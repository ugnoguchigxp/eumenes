import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import {
	createScreenOutput,
	type AudioController,
	type OutputController,
	type ScreenOutput,
} from "../../audio";
import type { AvatarCue } from "../../avatar";
import { describeError } from "../../../errorMessages";

import {
	createRunSpeechSource,
	type RunSpeechSource,
} from "./run-speech-source";
import { playbackDuration } from "./audio-timing";
import { playClause } from "./play-clause";

type Run = { abort: AbortController; automatic: boolean };
export type ReplayAudioSettings = {
	outputVolume?: number;
	outputDevice?: string;
};
export type ReplayDeps = {
	onReportAudio?: (
		id: string,
		event: "interrupted" | "ended",
		position: number,
	) => void;
	/** The live voice session's controller, when one is running (shares gate and epoch). */
	sessionAudio?: () => Pick<AudioController, "play" | "stopPlayback"> | null;
	/** Cuts off the live reply before a replay starts. */
	interruptLive?: () => void;
	/** The screen's output shared with notices (spec tts-single-lane §4.4). */
	output?: ScreenOutput;
	/** Makes the controller of the hook's own output when no screen output is shared. */
	createOutput?: (outputDevice: string) => OutputController;
};

/** Only a contiguous prefix of audible, naturally completed clauses counts. */
function reportPlayback(id: string, receipt: ReplayDeps["onReportAudio"]) {
	let position = 0,
		started = false,
		complete = false;
	return {
		started(volume: number) {
			started ||= volume > 0;
		},
		heard(index: number) {
			if (index === position) position++;
		},
		end(total: number) {
			complete = position > 0 && position === total;
		},
		finish() {
			if (started) receipt?.(id, complete ? "ended" : "interrupted", position);
		},
	};
}
function fetchClauses(
	client: Pick<VoiceDialogueClient, "replaySpeech">,
	id: string,
	runId: string | null | undefined,
	sentences: string[],
	signal: AbortSignal,
) {
	return (index: number) =>
		sentences[index] === undefined
			? undefined
			: client.replaySpeech(
					sentences[index],
					signal,
					runId ?? undefined,
					runId ? undefined : id,
				);
}

async function prepareOutput(
	{ settings, deps }: { settings: ReplayAudioSettings; deps: ReplayDeps },
	ownOutput: ReturnType<typeof createScreenOutput>,
) {
	const session = deps.sessionAudio?.();
	if (session) return session;
	const output = deps.output ?? ownOutput;
	const owned = output.controller(settings.outputDevice ?? "");
	await output.start(owned);
	return owned.audio;
}
function clampedVolume(volume: number | undefined) {
	return Math.min(1, Math.max(0, volume ?? 1));
}

function replayAvatarCue(
	key: string,
	volume: number,
	gestureKey: string,
	/** The clause as it is spoken: how the figure moves, what it feels and the tone of the voice. */
	{
		motion,
		emotion,
		tone,
		runId,
	}: Pick<AvatarCue, "motion" | "emotion" | "tone" | "runId">,
): AvatarCue | null {
	return volume > 0 || emotion
		? {
				key,
				motion,
				...(emotion ? { emotion } : {}),
				...(tone ? { tone } : {}),
				...(runId ? { runId } : {}),
				gestureKey,
				speaking: volume > 0,
			}
		: null;
}

/**
 * Reads a finished answer aloud again, clause by clause, outside any voice turn. A reading holds the
 * screen output's speech lane, so a notice waits for it; each clause waits for a sounding notice.
 */
export function useReplay(
	client: VoiceDialogueClient,
	settings: ReplayAudioSettings = {},
	deps: ReplayDeps = {},
) {
	const [playingId, setPlayingId] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [subtitle, setSubtitle] = useState<string | null>(null);
	const [avatarCue, setAvatarCue] = useState<AvatarCue | null>(null);
	const run = useRef<Run | null>(null);
	const [ownOutput] = useState(() => createScreenOutput(deps.createOutput));
	/** The output a clause of this hook is sounding on; stopping cuts only that. */
	const sounding = useRef<Pick<AudioController, "stopPlayback"> | null>(null);
	const latest = useRef({ settings, deps });
	useEffect(() => {
		latest.current = { settings, deps };
	});
	const resetUi = useCallback(() => {
		setPlayingId(null);
		setSubtitle(null);
		setAvatarCue(null);
	}, []);
	const stop = useCallback(() => {
		const current = run.current;
		run.current = null;
		current?.abort.abort();
		const cut = sounding.current;
		sounding.current = null;
		cut?.stopPlayback();
		resetUi();
	}, [resetUi]);
	const stopAutomatic = useCallback(() => {
		if (run.current?.automatic) stop();
	}, [stop]);
	useEffect(
		() => () => {
			stop();
			ownOutput.release();
		},
		[stop, ownOutput],
	);
	// Unlock output from a user gesture before the asynchronous answer arrives.
	const prepare = useCallback(async () => {
		return prepareOutput(latest.current, ownOutput);
	}, [ownOutput]);
	const play = useCallback(
		async (
			id: string,
			text: string,
			runId?: string | null,
			options: { automatic?: boolean } = {},
		) => {
			stop();
			setError(null);
			const mine: Run = {
				abort: new AbortController(),
				automatic: options.automatic ?? false,
			};
			run.current = mine;
			setPlayingId(id);
			const { signal } = mine.abort;
			const valid = () => !signal.aborted && run.current === mine;
			const playbackKey = crypto.randomUUID();
			const receipt = reportPlayback(id, latest.current.deps.onReportAudio);
			let releaseSpeech = () => {};
			try {
				const { deps: live } = latest.current;
				// A new playback interrupts the live reply, like barge-in does.
				if (!options.automatic) live.interruptLive?.();
				const target = await prepare();
				if (!valid()) return;
				const output = latest.current.deps.output ?? ownOutput;
				releaseSpeech = output.beginSpeech();
				const sentences = await client.replaySentences(text);
				if (!valid()) return;
				const fetchAt = fetchClauses(client, id, runId, sentences, signal);
				let next = fetchAt(0);
				next?.catch(() => {});
				// A clause whose speech failed is not spoken; the reading goes on (spec tts-single-lane §4.6).
				let spoken = false;
				let failure: unknown;
				for (let i = 0; i < sentences.length; i++) {
					let speech:
						Awaited<ReturnType<typeof client.replaySpeech>> | undefined;
					try {
						speech = await next;
					} catch (e) {
						failure ??= e;
					}
					if (!valid()) return;
					next = fetchAt(i + 1);
					next?.catch(() => {});
					if (!speech) continue;
					const key = `replay:${playbackKey}:${i}`;
					const volume = clampedVolume(latest.current.settings.outputVolume);
					let cut = false;
					// A notice that is sounding finishes before the clause (spec tts-single-lane §4.4).
					await output.noticeQuiet(signal);
					const played = await playClause(
						target,
						speech.wav,
						signal,
						{
							assistantSpeech: true,
							speechText: sentences[i],
							timing: { runId: runId ?? undefined, chunkIndex: i },
							volume,
							shouldPlay: valid,
							onStarted: () => {
								if (!valid()) return;
								spoken = true;
								receipt.started(volume);
								sounding.current = target;
								setSubtitle(sentences[i] ?? null);
								setAvatarCue(
									replayAvatarCue(
										key,
										volume,
										mine.automatic ? `message:${id}` : playbackKey,
										speech,
									),
								);
							},
						},
						() => {
							if (sounding.current === target) sounding.current = null;
							if (valid()) {
								setSubtitle(null);
								setAvatarCue((cue) =>
									cue?.key === key ? { ...cue, speaking: false } : cue,
								);
							}
						},
						() => sounding.current === target,
					);
					cut = played.interrupted;
					// Interrupted by something else: stop reading the rest.
					if (!valid() || cut) return;
					if (played.started && volume > 0) receipt.heard(i);
				}
				receipt.end(sentences.length);
				// Only a reading the user asked for says that nothing could be spoken.
				if (!spoken && failure !== undefined && !options.automatic)
					setError(describeError(failure));
			} catch (e) {
				if (!signal.aborted) setError(describeError(e));
			} finally {
				releaseSpeech();
				receipt.finish();
				// A microphone interruption may leave the next clause's synthesis in flight.
				mine.abort.abort();
				if (run.current === mine) {
					run.current = null;
					resetUi();
				}
			}
		},
		[client, stop, prepare, ownOutput, resetUi],
	);
	const prepareStream = useCallback(
		(runId: string, screenId: string) =>
			createRunSpeechSource(client, runId, screenId),
		[client],
	);
	const playStream = useCallback(
		async (source: RunSpeechSource) => {
			stop();
			setError(null);
			const mine: Run = { abort: new AbortController(), automatic: true };
			run.current = mine;
			setPlayingId(`run:${source.runId}`);
			const valid = () => run.current === mine && !mine.abort.signal.aborted;
			mine.abort.signal.addEventListener("abort", source.stop, { once: true });
			let release = () => {};
			let gap: AbortController | undefined;
			try {
				const target = await prepare();
				if (!valid()) return;
				const output = latest.current.deps.output ?? ownOutput;
				release = output.beginSpeech();
				for (;;) {
					const chunk = await source.next();
					if (!chunk || !valid()) return;
					if (chunk.signal.aborted) continue;
					const signal = AbortSignal.any([mine.abort.signal, chunk.signal]);
					const current = () => valid() && !signal.aborted;
					await output.noticeQuiet(mine.abort.signal);
					if (!current()) continue;
					const volume = clampedVolume(latest.current.settings.outputVolume);
					const key = `stream:${source.runId}:${chunk.index}`;
					let startedAt: number | undefined;
					const played = await playClause(
						target,
						chunk.wav,
						signal,
						{
							pcm: chunk.pcm,
							assistantSpeech: true,
							speechText: chunk.text,
							volume,
							shouldPlay: current,
							timing: { runId: source.runId, chunkIndex: chunk.index },
							onStarted: () => {
								if (!current()) return;
								startedAt = performance.now();
								gap?.abort();
								sounding.current = target;
								setSubtitle(chunk.text);
								setAvatarCue(
									replayAvatarCue(key, volume, `run:${source.runId}`, {
										motion: chunk.motion,
										emotion: chunk.emotion,
										tone: chunk.tone,
										runId: source.runId,
									}),
								);
							},
						},
						() => {
							if (sounding.current === target) sounding.current = null;
							if (valid()) {
								setSubtitle(null);
								const continues = current() && source.hasBufferedChunk();
								setAvatarCue((cue) => {
									if (cue?.key !== key) return cue;
									return continues ? { ...cue, speaking: false } : null;
								});
								if (continues) {
									gap = new AbortController();
									chunk.signal.addEventListener(
										"abort",
										() =>
											setAvatarCue((cue) => (cue?.key === key ? null : cue)),
										{ once: true, signal: gap.signal },
									);
								}
							}
						},
						() => sounding.current === target,
					);
					if (!valid()) return;
					if (chunk.signal.aborted) continue;
					if (played.interrupted || !played.started) return;
					// A receipt frees a server slot; its network round trip must not delay ready audio.
					void chunk
						.played(volume > 0, playbackDuration(startedAt))
						.catch((error) => {
							if (!chunk.signal.aborted && valid()) {
								setError(describeError(error));
								source.stop();
							}
						});
				}
			} catch (error) {
				if (valid()) setError(describeError(error));
			} finally {
				release();
				gap?.abort();
				source.stop();
				mine.abort.signal.removeEventListener("abort", source.stop);
				if (run.current === mine) {
					run.current = null;
					resetUi();
				}
			}
		},
		[stop, prepare, ownOutput, resetUi],
	);

	return useMemo(
		() => ({
			playingId,
			error,
			subtitle,
			avatarCue,
			play,
			prepareStream,
			playStream,
			stop,
			stopAutomatic,
			prepare,
		}),
		[
			playingId,
			error,
			subtitle,
			avatarCue,
			play,
			prepareStream,
			playStream,
			stop,
			stopAutomatic,
			prepare,
		],
	);
}
