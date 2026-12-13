/** S16LE on the wire. HTTP reads may end in the middle of a sample. */
export function pcmWriter(write: (bytes: Uint8Array) => void) {
	let trailing: number | undefined;
	let bytes = 0;
	return {
		push(chunk: Uint8Array) {
			bytes += chunk.length;
			if (bytes > 4_000_000) throw new Error("audio_too_large");
			if (trailing !== undefined) {
				const joined = new Uint8Array(chunk.length + 1);
				joined[0] = trailing;
				joined.set(chunk, 1);
				chunk = joined;
			}
			const end = chunk.length - (chunk.length % 2);
			trailing = chunk[end];
			for (let offset = 0; offset < end; offset += 24_000)
				write(chunk.subarray(offset, Math.min(end, offset + 24_000)));
		},
		finish(samples = bytes / 2) {
			if (
				!bytes ||
				trailing !== undefined ||
				!Number.isSafeInteger(samples) ||
				samples * 2 !== bytes
			)
				throw new Error("tts_audio_invalid");
		},
	};
}

export async function readSpeechPcm(
	response: Response,
	signal: AbortSignal,
	write: (bytes: Uint8Array) => void,
) {
	const reader = response.body?.getReader();
	if (!reader) throw new Error("larm_empty_response");
	const pcm = pcmWriter((bytes) => {
		signal.throwIfAborted();
		write(bytes);
	});
	const stop = () => void reader.cancel().catch(() => {});
	signal.addEventListener("abort", stop, { once: true });
	try {
		signal.throwIfAborted();
		for (;;) {
			const { done, value } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			pcm.push(value);
		}
		pcm.finish();
	} finally {
		signal.removeEventListener("abort", stop);
		stop();
		reader.releaseLock();
	}
}
