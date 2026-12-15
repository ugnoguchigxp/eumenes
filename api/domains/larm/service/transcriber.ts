import type { LarmPort } from "../contracts";
import type { WithProvider, Infer } from "./speech";
import { transcribeWav } from "./transcription";
import { transcribePcm } from "./asr-socket";

/** Both transports borrow the same claimed ASR provider, never the TTS socket. */
export function createTranscriber(
	withProvider: WithProvider,
	infer: Infer,
	lifetime: AbortSignal,
	preempt: () => void,
): Required<Pick<LarmPort, "transcribe" | "transcribeStream">> {
	return {
		transcribe(wav, signal, options) {
			preempt();
			return withProvider("asr", signal, (p, connectionId) =>
				transcribeWav(p, wav, infer, signal, connectionId, options),
			);
		},
		transcribeStream(source, caller, options) {
			preempt();
			const signal = AbortSignal.any([caller, lifetime]);
			return withProvider("asr", signal, async (p, connectionId) => {
				const started = Date.now();
				try {
					return await transcribePcm(p, source, signal, options);
				} finally {
					await options?.onExchange?.({
						connectionId,
						model: p.model,
						operation: "audio/transcriptions/stream",
						started,
					});
				}
			});
		},
	};
}
