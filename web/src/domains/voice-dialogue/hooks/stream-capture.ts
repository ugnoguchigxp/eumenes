import type {
	Capture,
	VoiceTurn,
} from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";

/** Serial, bounded PCM uploads. Only an explicit non-streaming admission permits the WAV upload. */
export function createStreamCapture(
	client: VoiceDialogueClient,
	open: () => Promise<Capture | null>,
	preview: (value: VoiceTurn) => void,
	disconnected: () => void,
) {
	const stop = new AbortController();
	const { signal } = stop;
	let pending: Uint8Array[] = [],
		bytes = 0,
		received = 0,
		offset = 0;
	let capture: Capture | undefined,
		latest: VoiceTurn | null = null;
	let failure: unknown,
		discarded = false,
		wavOnly = false;
	let uploading: Promise<void> | undefined;
	const cancel = async () => {
		if (signal.aborted) return;
		stop.abort();
		pending = [];
		bytes = 0;
		if (capture) await client.voiceCancel(capture.utteranceId).catch(() => {});
	};
	const fail = (error: unknown) => {
		if (signal.aborted) return;
		failure = error;
		void cancel();
	};
	function flush(final: boolean): Promise<void> | undefined {
		if (uploading) return uploading;
		if (!capture || signal.aborted || !bytes || (!final && bytes < 2560))
			return;
		const owner = capture;
		uploading = (async () => {
			while (bytes && !signal.aborted && (final || bytes >= 2560)) {
				const block = new Uint8Array(Math.min(32_000, bytes));
				let write = 0;
				while (write < block.length) {
					const part = pending[0]!;
					const size = Math.min(part.length, block.length - write);
					block.set(part.subarray(0, size), write);
					if (size === part.length) pending.shift();
					else pending[0] = part.subarray(size);
					write += size;
				}
				bytes -= block.length;
				await client.voiceAppendCapture(
					owner,
					offset,
					block,
					AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
				);
				offset += block.length / 2;
			}
		})()
			.catch(fail)
			.finally(() => {
				uploading = undefined;
			});
		return uploading;
	}
	const ready = (async () => {
		const input = await open();
		if (!input || discarded) return;
		const timeout = AbortSignal.timeout(10_000);
		const turn = await client
			.voiceOpenCapture(input, timeout)
			.catch((error) => {
				// A lost admission response may still have reserved this new id.
				if (timeout.aborted || error instanceof TypeError)
					void client.voiceCancel(input.utteranceId).catch(() => {});
				throw error;
			});
		if (!turn) {
			wavOnly = true;
			pending = [];
			bytes = 0;
			return;
		}
		if (
			turn.utteranceId !== input.utteranceId ||
			turn.sessionId !== input.sessionId ||
			turn.generation !== input.generation ||
			turn.sequence !== input.sequence
		)
			throw new Error("voice_input_stale");
		capture = input;
		latest = turn;
		if (discarded) return cancel();
		void client
			.watchVoiceInput(input.utteranceId, signal, (value) => {
				if (signal.aborted) return;
				if (
					value.sessionId !== input.sessionId ||
					value.generation !== input.generation ||
					value.utteranceId !== input.utteranceId ||
					value.sequence !== input.sequence
				)
					throw new Error("voice_input_stale");
				latest = value;
				preview(value);
				if (["failed", "cancelled", "interrupted"].includes(value.status)) {
					stop.abort();
					pending = [];
					bytes = 0;
				}
			})
			.catch(() => {
				if (!signal.aborted) disconnected();
			});
		void flush(false);
	})().catch(fail);
	return {
		async admitted() {
			await ready;
			return !!capture;
		},
		push(block: Uint8Array) {
			if (wavOnly || discarded || signal.aborted || !block.length) return;
			received += block.length;
			if (received > 1_920_000) return fail(new Error("audio_too_large"));
			pending.push(block);
			bytes += block.length;
			void flush(false);
		},
		async finish(wavBytes: number) {
			await ready;
			if (failure) throw failure;
			if (discarded) throw new Error("voice_input_stale");
			if (wavOnly) return null;
			if (!capture || !latest) throw new Error("voice_input_stale");
			if (signal.aborted) return latest;
			try {
				await uploading;
				await flush(true);
				if (failure) throw failure;
				if (signal.aborted) return latest;
				if (!offset || offset * 2 !== wavBytes - 44)
					throw new Error("voice_pcm_out_of_order");
				await client.voiceAppendCapture(
					capture,
					offset,
					null,
					AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
				);
				if (failure) throw failure;
				// The regular turn subscription resumes from its latest snapshot.
				stop.abort();
				return latest;
			} catch (error) {
				if (signal.aborted && !failure && !discarded) return latest;
				await cancel();
				throw error;
			}
		},
		async discard() {
			discarded = true;
			await ready;
			await cancel();
		},
	};
}
export type StreamCapture = ReturnType<typeof createStreamCapture>;
