import type { QueryClient } from "@tanstack/react-query";
import type {
	VoiceAudioOwner,
	VoiceTurn,
} from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import { ApiError } from "../../../../../client/transport";
import type { AudioController, PcmFeed } from "../../audio";
import { deliveryAvatarCue, type AvatarCue } from "../../avatar/contracts";
import { queryRoots } from "../../../queryKeys";
import {
	chunkTiming,
	playbackDuration,
	reportPlayed,
	timedVoiceAudio,
} from "./audio-timing";

/** One turn's chunks in playback order; `lastEndedAt` is when the latest one finished. */
export type ChunkQueue = {
	id: string;
	epoch: number;
	abort: AbortController;
	audioGeneration?: number;
	tail: Promise<void>;
	lastEndedAt?: number;
	lastCompletedClause?: string;
};

export function clearChunkQueue(queue: { current: ChunkQueue | null }) {
	queue.current?.abort.abort();
	queue.current = null;
}

type Subtitle = { key: string; text: string } | null;
type KeyedCue = AvatarCue | null;

const RETRY_DELAY_MS = 250;

async function retryTransport<T>(
	request: () => Promise<T>,
	signal: AbortSignal,
	playable: () => boolean,
): Promise<T> {
	try {
		signal.throwIfAborted();
		return await request();
	} catch (error) {
		const transient =
			error instanceof TypeError ||
			(error instanceof ApiError &&
				[408, 500, 502, 503, 504].includes(error.status));
		if (!transient || !playable()) throw error;
		await new Promise<void>((resolve, reject) => {
			const stop = () => {
				clearTimeout(timer);
				reject(signal.reason);
			};
			const timer = setTimeout(() => {
				signal.removeEventListener("abort", stop);
				resolve();
			}, RETRY_DELAY_MS);
			signal.addEventListener("abort", stop, { once: true });
		});
		if (!playable()) throw error;
		return request();
	}
}

/**
 * Plays a turn's chunks back to back. Each chunk is fetched as soon as it is listed, decoded while
 * the one before still plays (`waitForPrevious`), and reported played without holding up the next.
 * The silence between chunks and how late the audio arrived go with the played report.
 */
export function queueChunks(
	turn: VoiceTurn,
	chunkQueue: ChunkQueue,
	deps: {
		client: VoiceDialogueClient;
		owner?: VoiceAudioOwner;
		pcm?: (index: number) => PcmFeed | undefined;
		releasePcm?: (index: number) => void;
		prefetched?: (
			index: number,
		) => Promise<{ bytes: Uint8Array; at: number }> | undefined;
		waitForPlayback?: () => Promise<void> | undefined;
		cache: QueryClient;
		controller: () => AudioController | null;
		volume: () => number | undefined;
		delivered: (key: string) => boolean;
		markDelivered: (key: string) => void;
		queued: () => boolean;
		valid: () => boolean;
		setSubtitle: (update: (s: Subtitle) => Subtitle) => void;
		setAvatarCue: (update: (cue: KeyedCue) => KeyedCue) => void;
		fail: (error: unknown) => void;
		/** Waits for a notice that is sounding on the screen (spec tts-single-lane §4.4). */
		noticeQuiet?: () => Promise<void>;
	},
) {
	const { client, queued, valid } = deps;
	const { signal } = chunkQueue.abort;
	const playable = () => !signal.aborted && valid() && queued();
	const fail = (error: unknown) => {
		if (playable()) deps.fail(error);
	};
	for (const chunk of turn.audioChunks ?? []) {
		const key = `${turn.utteranceId}:${chunk.index}`;
		const text = chunk.text.trim();
		if (deps.delivered(key)) continue;
		deps.markDelivered(key);
		const identity = chunkTiming(turn.utteranceId, chunk.index);
		const pcm = deps.pcm?.(chunk.index);
		const audio = pcm
			? Promise.resolve({ bytes: new Uint8Array(), at: performance.now() })
			: retryTransport(
					() =>
						deps.prefetched?.(chunk.index) ??
						timedVoiceAudio(client, identity, signal, deps.owner).then(
							(bytes) => ({
								bytes,
								at: performance.now(),
							}),
						),
					signal,
					playable,
				).catch(async (error: unknown) => {
					if (
						error instanceof ApiError &&
						error.message === "audio_unavailable"
					) {
						if (!playable()) return null;
						// The old URL can expire before the change notification reaches the screen.
						const current = await client
							.voiceTurn(turn.utteranceId, signal)
							.catch(() => null);
						if (
							current &&
							(current.audioGeneration ?? 0) !== (turn.audioGeneration ?? 0)
						)
							return null;
					}
					throw error;
				});
		// Awaited in turn below; a failure before then must not surface as unhandled.
		audio.catch(() => {});
		const scheduled = chunkQueue.tail
			.then(async () => {
				if (!playable()) return;
				const fetched = await audio;
				if (!fetched) return;
				const { bytes, at } = fetched;
				await deps.noticeQuiet?.();
				if (!playable()) return;
				const volume = deps.volume();
				let startedAt: number | undefined;
				let gap: { gapMs: number; fetchLateMs: number } | undefined;
				const ended = () => {
					deps.releasePcm?.(chunk.index);
					chunkQueue.lastEndedAt = performance.now();
					deps.setSubtitle((s) => (s?.key === key ? null : s));
					const continues = playable() && chunkQueue.tail !== scheduled;
					deps.setAvatarCue((cue) => {
						if (cue?.key !== key) return cue;
						return continues ? { ...cue, speaking: false } : null;
					});
					if (!playable()) return;
					const audible = (volume ?? 1) > 0;
					if (audible && text) chunkQueue.lastCompletedClause = text;
					const playbackMs = playbackDuration(
						startedAt,
						chunkQueue.lastEndedAt,
					);
					const report = !audible
						? { ...gap, audible: false }
						: playbackMs === undefined
							? gap
							: { ...gap, playbackMs };
					void retryTransport(
						() =>
							reportPlayed(identity, () =>
								client.voicePlayed(
									turn.utteranceId,
									chunk.index,
									report,
									signal,
									...(deps.owner ? ([deps.owner] as const) : ([] as const)),
								),
							),
						signal,
						playable,
					)
						.then(() => {
							if (!playable()) return;
							return deps.cache.invalidateQueries({
								queryKey: [
									queryRoots.voiceDialogue,
									client.identity,
									turn.utteranceId,
								],
							});
						})
						.catch((error) => {
							if (
								deps.owner &&
								error instanceof ApiError &&
								error.message === "voice_turn_inactive"
							)
								return;
							fail(error);
						});
				};
				let skipped = false;
				const controller = deps.controller();
				if (!controller) {
					fail(new Error("audio_controller_unavailable"));
					return;
				}
				await controller.play(bytes, ended, {
					assistantSpeech: true,
					speechText: text,
					pcm,
					waitForPrevious: true,
					timing: identity,
					volume,
					beforePlayback: deps.waitForPlayback,
					shouldPlay: playable,
					onInterrupted: () => {
						skipped = true;
						if (pcm) {
							deps.releasePcm?.(chunk.index);
							deps.setSubtitle((s) => (s?.key === key ? null : s));
							deps.setAvatarCue((c) => (c?.key === key ? null : c));
						}
					},
					onStarted: () => {
						startedAt = performance.now();
						const previous = chunkQueue.lastEndedAt;
						if (previous !== undefined)
							gap = {
								gapMs: Math.round(startedAt - previous),
								fetchLateMs: Math.max(0, Math.round(at - previous)),
							};
						if (!playable()) return;
						if (pcm && text) deps.setSubtitle(() => ({ key, text }));
						const cue = deliveryAvatarCue(key, chunk.delivery);
						const audible = (deps.volume() ?? 1) > 0;
						if (audible || cue.emotion)
							deps.setAvatarCue(() => ({
								...cue,
								gestureKey: `voice:${turn.utteranceId}`,
								...(turn.runId ? { runId: turn.runId } : {}),
								speaking: audible,
							}));
						else deps.setAvatarCue(() => null);
					},
				});
				if (!pcm && !skipped && playable() && text)
					deps.setSubtitle(() => ({ key, text }));
			})
			.catch(fail);
		chunkQueue.tail = scheduled;
	}
}
