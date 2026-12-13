import type { SpeechPcm } from "../../inference";
import type { SpeechPcmFrame } from "../contracts";

export type PcmTarget = {
	signal: AbortSignal;
	send: (frame: SpeechPcmFrame) => void;
};

/** Only the clause receipt can finish a stream. The first frame opens it provisionally. */
export function pcmClause(
	target: PcmTarget | undefined,
	index: number,
	text: string,
	canSpeak: () => boolean,
) {
	let offset = 0;
	let requestId: string | undefined;
	let closed = false;
	const write: SpeechPcm = (id, bytes, delivery) => {
		if (
			!target ||
			closed ||
			target.signal.aborted ||
			!canSpeak() ||
			!id ||
			(requestId && id !== requestId)
		)
			throw new Error("permission_revoked");
		if (
			!bytes.length ||
			bytes.length % 2 ||
			bytes.length > 24000 ||
			offset + bytes.length > 4_000_000
		)
			throw new Error("tts_audio_invalid");
		requestId = id;
		const fields = {
			index,
			requestId,
			offset,
			audio: Buffer.from(bytes).toString("base64"),
		};
		target.send(
			offset === 0
				? { ...fields, phase: "begin", text, delivery }
				: { ...fields, phase: "data" },
		);
		offset += bytes.length;
	};
	return {
		write: target ? write : undefined,
		get streaming() {
			return !!requestId;
		},
		check(id?: string) {
			if (
				requestId &&
				(requestId !== id || target?.signal.aborted || !canSpeak())
			)
				throw new Error("permission_revoked");
		},
		finish(phase: "end" | "discard") {
			if (closed) return;
			closed = true;
			if (requestId && target && !target.signal.aborted)
				target.send({ index, requestId, offset, phase });
		},
	};
}
