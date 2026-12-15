import type {
	voiceDetectorErrorCode,
	VoiceDetectorError,
} from "./voice-detector-error";

export type LostReason =
	| "mic_lost"
	| "audio_context_lost"
	| "audio_output_lost"
	| typeof voiceDetectorErrorCode;
export type AudioOptions = {
	inputDevice?: string;
	outputDevice?: string;
	threshold?: number;
	silenceMs?: number;
	echoCancellation?: boolean;
	noiseSuppression?: boolean;
	autoGainControl?: boolean;
	/** Capture was discarded (for example while output becomes half duplex), with no segment to send. */
	onDiscard?: () => void;
	/** Headerless mono 16 kHz s16le, from speech confirmation (including pre-roll) through flush. */
	onPcm?: (bytes: Uint8Array) => void;
	/**
	 * Half duplex: while our own speech plays (and briefly after, for output
	 * latency such as Bluetooth) the microphone is treated as silent, so the
	 * reply is never recognized as the next utterance. Evaluated per frame.
	 */
	halfDuplex?: () => boolean;
	/** Keep the output device awake with an inaudible bed (default on). */
	keepAlive?: boolean;
	/** Capture or output cannot continue, with details for a failed speech detector. */
	onLost?: (reason: LostReason, error?: VoiceDetectorError) => void;
	onNotice?: (reason: "saved_device_missing" | "recording_limit") => void;
};

export type AudioSession = {
	context: AudioContext | undefined;
	disposed: boolean;
};
