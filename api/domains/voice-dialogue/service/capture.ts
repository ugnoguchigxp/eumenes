import type { AsrStream } from "../../inference";
import type { Capture, VoiceTurn } from "../contracts";

/** A single producer and a single consumer. No replay, even while waiting for the ASR lane. */
export function createPcmCapture(
	turn: VoiceTurn,
	owner: string | undefined,
	signal: AbortSignal,
	current: () => boolean,
) {
	const pcm = new Uint8Array(60 * 16000 * 2);
	const listeners = new Set<() => void>();
	let written = 0,
		read = 0,
		ended = false;
	let wake: (() => void) | undefined;
	let text: string | null = null,
		asrRevision = 0;
	const check = () => {
		signal.throwIfAborted();
		if (!current()) throw new Error("voice_input_stale");
	};
	const source: AsrStream = {
		async read(reading) {
			check();
			reading.throwIfAborted();
			if (!ended && written === read) {
				await new Promise<void>((resolve, reject) => {
					const stop = () => {
						cleanup();
						reject(reading.reason);
					};
					const timer = setTimeout(() => {
						cleanup();
						reject(new Error("voice_input_timeout"));
					}, 15_000);
					function cleanup() {
						clearTimeout(timer);
						reading.removeEventListener("abort", stop);
						wake = undefined;
					}
					reading.addEventListener("abort", stop, { once: true });
					wake = () => {
						cleanup();
						resolve();
					};
				});
			}
			check();
			reading.throwIfAborted();
			if (written === read) return null;
			const block = pcm.subarray(read, written);
			read = written;
			return block;
		},
		update(next) {
			check();
			text = next;
			asrRevision++;
			for (const send of listeners) send();
		},
	};
	return {
		turn,
		source,
		snapshot: () => (current() && !signal.aborted ? { text, asrRevision } : {}),
		watch(send: () => void) {
			listeners.add(send);
			return () => listeners.delete(send);
		},
		append(input: Capture, offset: number, bytes: Uint8Array | null) {
			check();
			if (input.screenId !== owner) throw new Error("not_playback_screen");
			if (
				input.generation !== turn.generation ||
				input.sessionId !== turn.sessionId ||
				input.utteranceId !== turn.utteranceId ||
				input.sequence !== turn.sequence
			)
				throw new Error("voice_input_stale");
			if (ended || offset * 2 !== written)
				throw new Error("voice_pcm_out_of_order");
			if (bytes === null) {
				if (!written) throw new Error("voice_pcm_invalid");
				ended = true;
			} else {
				if (
					!bytes.length ||
					bytes.length % 2 ||
					written + bytes.length > pcm.length
				)
					throw new Error("voice_pcm_invalid");
				pcm.set(bytes, written);
				written += bytes.length;
			}
			wake?.();
		},
	};
}
export type PcmCapture = ReturnType<typeof createPcmCapture>;
