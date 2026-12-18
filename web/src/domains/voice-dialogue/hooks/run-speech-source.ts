import type { PcmFeed } from "../../audio";
import { createPcmReceiver } from "./pcm-receiver";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import { deliveryAvatarCue, type AvatarCue } from "../../avatar/contracts";
import type { RunSpeechEvent } from "../../../../../api/domains/voice-dialogue/contracts";
import { reportPlayed, speechTrace } from "./audio-timing";

export type StreamedSpeechChunk = {
	text: string;
	wav: Uint8Array;
	pcm?: PcmFeed;
	motion: AvatarCue["motion"];
	emotion?: AvatarCue["emotion"];
	tone?: AvatarCue["tone"];
	index: number;
	signal: AbortSignal;
	played: (audible: boolean, playbackMs?: number) => Promise<unknown>;
};

/** Starts synthesis immediately; the consumer may wait for the screen's output to become free. */
export function createRunSpeechSource(
	client: VoiceDialogueClient,
	runId: string,
	screenId: string,
) {
	const receiver = createPcmReceiver();
	const lifetime = new AbortController();
	const receipts = new AbortController();
	let generation = new AbortController();
	const chunks: StreamedSpeechChunk[] = [];
	let finished = false,
		ended = false,
		error: unknown;
	let notify = () => {};
	let ready!: (value: boolean) => void;
	const readyPromise = new Promise<boolean>((resolve) => {
		ready = resolve;
	});
	const stop = () => {
		lifetime.abort();
		// The final receipt may still be receiving its HTTP response when the
		// server's finished event arrives. It already accepted all played clauses.
		if (!finished) receipts.abort();
		generation.abort();
		receiver.clear();
		chunks.length = 0;
		ended = true;
		ready(false);
		notify();
	};
	function enqueue(
		event: Omit<Extract<RunSpeechEvent, { type: "audio" }>, "type" | "wav"> & {
			wav?: string;
		},
		pcm?: PcmFeed,
	) {
		if (chunks.length >= 3) throw new Error("speech_audio_backpressure");
		const identity = { runId, chunkIndex: event.index };
		speechTrace("received", identity);
		const signal = pcm
			? AbortSignal.any([generation.signal, pcm.signal])
			: generation.signal;
		const cue = deliveryAvatarCue(
			`stream:${runId}:${event.index}`,
			event.delivery,
		);
		chunks.push({
			text: event.text,
			wav: event.wav
				? Uint8Array.from(atob(event.wav), (c) => c.charCodeAt(0))
				: new Uint8Array(),
			pcm,
			motion: cue.motion,
			emotion: cue.emotion,
			tone: cue.tone,
			index: event.index,
			signal,
			played: (audible, playbackMs) =>
				reportPlayed(identity, () =>
					client.runSpeechPlayed(
						runId,
						event.sessionId,
						{
							screenId,
							generationId: event.generationId,
							index: event.index,
							audible,
							playbackMs,
						},
						receipts.signal,
					),
				),
		});
		ready(true);
		notify();
	}
	const receive = (event: RunSpeechEvent) => {
		if (lifetime.signal.aborted || finished) return;
		if (event.type === "generation") {
			generation.abort();
			receiver.clear();
			generation = new AbortController();
			chunks.length = 0;
			notify();
		} else if (event.type === "audio") {
			enqueue(event);
		} else if (event.type === "finished") {
			finished = true;
			ended = true;
			ready(false);
			notify();
		}
	};
	void client
		.watchRunSpeech(
			runId,
			screenId,
			lifetime.signal,
			receive,
			({ frame, ...identity }) => {
				if (lifetime.signal.aborted || finished || generation.signal.aborted)
					return;
				const feed = receiver.receive(frame);
				if (frame.phase === "begin") enqueue({ ...identity, ...frame }, feed);
			},
		)
		.catch((cause) => {
			if (!lifetime.signal.aborted) {
				error = cause;
				generation.abort();
				receiver.clear();
				chunks.length = 0;
			}
			ended = true;
			ready(false);
			notify();
		});
	return {
		runId,
		ready: readyPromise,
		stop,
		hasBufferedChunk: () => chunks.length > 0,
		async next(): Promise<StreamedSpeechChunk | null> {
			for (;;) {
				if (error) throw error;
				if (chunks.length) return chunks.shift()!;
				if (ended) return null;
				await new Promise<void>((resolve) => {
					notify = resolve;
				});
			}
		},
	};
}
export type RunSpeechSource = ReturnType<typeof createRunSpeechSource>;
