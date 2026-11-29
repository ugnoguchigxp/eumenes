import {
	voiceResponseEventSchema,
	type VoiceResponseEvent,
	type VoiceResponseOwner,
} from "../api/domains/voice-dialogue/contracts";
import { readSse } from "./sse";
import { withQuery, type Transport } from "./transport";

export function watchVoiceResponse(
	transport: Transport,
	id: string,
	owner: VoiceResponseOwner,
	signal: AbortSignal,
	receive: (event: VoiceResponseEvent) => void,
) {
	let revision = -1;
	return readSse(
		(signal) =>
			transport.call(
				withQuery(
					`/api/voice/turns/${encodeURIComponent(id)}/response-events`,
					owner,
				),
				{
					signal,
					headers: { Accept: "text/event-stream" },
				},
			),
		{
			signal,
			connectMs: 10_000,
			idleMs: 45_000,
			maxFrame: 4_096,
			errors: { invalid: "invalid_voice_response_stream" },
			onEvent({ data }) {
				if (!data) return;
				const event = voiceResponseEventSchema.parse(JSON.parse(data));
				if (event.type === "revoked") {
					receive(event);
					return true;
				}
				if (event.utteranceId !== id || event.generation !== owner.generation)
					throw new Error("voice_response_stream_mismatch");
				if (event.revision < revision) return;
				revision = event.revision;
				receive(event);
				return event.terminal;
			},
		},
	);
}
