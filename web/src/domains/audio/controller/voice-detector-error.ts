export const voiceDetectorErrorCode = "voice_detector_unavailable";

export type VoiceDetectorFailure = {
	reason:
		| "worker_start_failed"
		| "model_fetch_failed"
		| "wasm_fetch_failed"
		| "initialization_failed"
		| "initialization_timeout"
		| "inference_failed"
		| "inference_timeout";
	httpStatus?: number;
};

/** Fixed diagnostic fields that can be copied into the browser's error report. */
export class VoiceDetectorError extends Error {
	constructor(readonly failure: VoiceDetectorFailure & { elapsedMs?: number }) {
		super(voiceDetectorErrorCode);
	}
}
