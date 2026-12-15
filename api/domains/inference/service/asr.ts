import type { AsrStream, LarmPort, LarmCallOptions } from "../../larm";
import { isCapture, type Request } from "./execute-types";
import { pcmWav } from "./wav";

/** A cooldown or a permitted failure *before* consuming PCM can still select the saved cloud route. */
export async function cloudAudio(input: AsrStream, signal: AbortSignal) {
	const pcm = new Uint8Array(60 * 16000 * 2);
	let size = 0;
	for (;;) {
		signal.throwIfAborted();
		const part = await input.read(signal);
		if (part === null) break;
		if (!part.length || part.length % 2 || size + part.length > pcm.length)
			throw new Error("invalid_audio");
		pcm.set(part, size);
		size += part.length;
	}
	if (!size) throw new Error("invalid_audio");
	return pcmWav(pcm.subarray(0, size));
}

/** The lane belongs to the actual call, so a cancellation fence cannot release it before socket shutdown. */
export function runAsr(
	r: Request,
	port: LarmPort,
	signal: AbortSignal,
	options: LarmCallOptions,
) {
	const { env, row, input } = r;
	return env.asrLane.run(signal, async () => {
		let checkedAt = -1;
		function check() {
			signal.throwIfAborted();
			const generation = env.commitGeneration();
			if (
				Date.now() >= row.deadline ||
				env.active.get(row.id) !== r.running ||
				(generation !== checkedAt &&
					!env.store.read((db) => env.allowed(db, row)))
			)
				throw new Error("permission_revoked");
			checkedAt = generation;
		}
		check();
		if (!isCapture(input))
			return port.transcribe(input as Uint8Array, signal, options);
		if (!port.transcribeStream || options.asrLanguage !== "ja")
			throw new Error("larm_asr_stream_unavailable");
		let drained = false;
		const result = await port.transcribeStream(
			{
				async read(reading) {
					const part = await input.read(reading);
					reading.throwIfAborted();
					check();
					// One-way consumption: no fallback can replay this recording after the first read.
					if (part) r.published = true;
					else drained = true;
					return part;
				},
				update(text, kind) {
					check();
					r.published = true;
					input.update(text, kind);
				},
			},
			signal,
			options,
		);
		if (!drained) throw new Error("voice_pcm_incomplete");
		return result;
	});
}
