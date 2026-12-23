export type {
	AudioController,
	CreateAudio,
	OutputController,
} from "./controller";
export { createAudioController } from "./controller";
export {
	VoiceDetectorError,
	voiceDetectorErrorCode,
} from "./controller/voice-detector-error";
export { useTimerTone } from "./useTimerTone";
export { createScreenOutput, type ScreenOutput } from "./screen-output";
export type { UpdateAudio } from "./store";
export type { SegmentTiming } from "./controller/segment-timing";
export {
	AudioProvider,
	useAudioLevel,
	useAudioStatus,
	useUpdateAudio,
} from "./store";
export { createLivePcm } from "./live-pcm";

export { readAssistantMouth, type MouthArticulation } from "./assistant-speech";
export type { VowelMix } from "./japanese-vowels";

export { createPcmFeed, type PcmFeed } from "./controller/pcm-playback";
