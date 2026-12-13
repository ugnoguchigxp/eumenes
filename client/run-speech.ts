import {
	runPcmSchema,
	speechPcmAccept,
	type RunPcm,
	runSpeechEventSchema,
	type RunSpeechEvent,
} from "../api/domains/voice-dialogue/contracts";
import { readSse } from "./sse";
import { json, type Transport } from "./transport";

/** One claimed audio stream; a disconnect is terminal so reconnect cannot repeat a spoken clause. */
export async function watchRunSpeech(
	transport: Transport,
	runId: string,
	screenId: string,
	signal: AbortSignal,
	receive: (event: RunSpeechEvent) => void,
	pcm?: (value: RunPcm) => void,
) {
	let sessionId: string | undefined;
	let generationId: string | undefined;
	let lastIndex = -1;
	const retired = new Set<string>();
	const result = await readSse(
		(attempt) =>
			transport.call(`/api/voice/runs/${encodeURIComponent(runId)}/speech`, {
				...json({ screenId }),
				signal: attempt,
				headers: {
					"Content-Type": "application/json",
					Accept: pcm ? speechPcmAccept : "text/event-stream",
				},
			}),
		{
			signal,
			idleMs: 45_000,
			connectMs: 15_000,
			maxFrame: 5_500_000,
			errors: {
				invalid: "invalid_speech_stream",
				tooLarge: "speech_frame_too_large",
			},
			onEvent({ data, event: name }) {
				if (!data) return;
				if (name === "pcm" && pcm) {
					const value = runPcmSchema.parse(JSON.parse(data));
					if (value.runId !== runId || value.sessionId !== sessionId)
						throw new Error("speech_stream_mismatch");
					if (retired.has(value.generationId)) return;
					if (value.generationId !== generationId)
						throw new Error("speech_generation_mismatch");
					if (value.frame.phase === "begin") {
						if (value.frame.index <= lastIndex)
							throw new Error("speech_stream_mismatch");
						lastIndex = value.frame.index;
					} else if (value.frame.index !== lastIndex)
						throw new Error("speech_stream_mismatch");
					pcm(value);
					return;
				}
				const event = runSpeechEventSchema.parse(JSON.parse(data));
				if (
					event.runId !== runId ||
					(sessionId && event.sessionId !== sessionId)
				)
					throw new Error("speech_stream_mismatch");
				if (!sessionId) {
					if (event.type !== "start") throw new Error("invalid_speech_stream");
					sessionId = event.sessionId;
				}
				if (event.type === "generation") {
					if (
						retired.has(event.generationId) ||
						event.generationId === generationId
					)
						return;
					if (generationId) retired.add(generationId);
					generationId = event.generationId;
				} else if (event.type === "audio") {
					if (retired.has(event.generationId) || event.index <= lastIndex)
						return;
					if (event.generationId !== generationId)
						throw new Error("speech_generation_mismatch");
					lastIndex = event.index;
				}
				receive(event);
				if (event.type === "error") throw new Error(event.reason);
				return event.type === "finished";
			},
		},
	);
	signal.throwIfAborted();
	if (result !== "stopped") throw new Error("speech_stream_disconnected");
}
