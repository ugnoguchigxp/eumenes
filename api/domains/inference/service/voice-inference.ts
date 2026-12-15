import type { Database } from "bun:sqlite";
import type { SpeechPreparation } from "../../delivery";
import { asrRequestLanguage } from "../../settings/contracts";
import type { Settings } from "../../settings";
import type { InferencePort, Receipt, SpeechPcm } from "../contracts";

/** Only LARM negotiates PCM. Cloud routes return a completed WAV even to a PCM-capable screen. */
export function speechTransport(snapshot: Pick<Settings, "routes" | "larm">) {
	return snapshot.routes.tts.mode === "cloud-only"
		? "wav"
		: (snapshot.larm.speechTransport ?? "websocket");
}

export function streamsAsr(snapshot: Pick<Settings, "routes" | "general">) {
	return (
		snapshot.routes.asr.mode !== "cloud-only" &&
		asrRequestLanguage(snapshot.general.asrLanguages) === "ja"
	);
}

/** A recording can be transcribed alone or run against an existing turn's ASR request. */
export type AsrInference = Pick<
	InferencePort,
	| "transcribe"
	| "executeAsrStream"
	| "bindAnswerAuthorityInTransaction"
	| "prepareAnswerAdoptionInTransaction"
	| "acceptInTransaction"
> & {
	requestFor?(db: Database, utteranceId: string): string | null;
	executeRequest?(
		requestId: string,
		wav: Uint8Array,
		signal: AbortSignal,
	): Promise<Receipt>;
};

/** PCM is provisional. A turn's clause still needs adoption in the caller's transaction. */
export type TtsInference = Pick<
	InferencePort,
	| "speak"
	| "speakWithDelivery"
	| "captureSpeechChunkInTransaction"
	| "acceptInTransaction"
> & {
	executeRequest?(
		requestId: string,
		text: string,
		signal: AbortSignal,
		preparation?: SpeechPreparation,
		pcm?: SpeechPcm,
	): Promise<Receipt>;
};

/** Authority shared across recognition, the answer and its speech. No execution or shutdown. */
export type VoiceTurnInference = Pick<
	InferencePort,
	| "prepareVoice"
	| "captureInTransaction"
	| "snapshotInTransaction"
	| "snapshotFor"
	| "requestFor"
	| "validInTransaction"
	| "validRequest"
	| "liveRequest"
	| "skipInTransaction"
	| "noteAnswerEndInTransaction"
	| "cancelSubject"
	| "isPlaybackScreen"
	| "onPlaybackScreenChanged"
	| "onChange"
>;

type AsrSource = Pick<InferencePort, keyof AsrInference>;
type TtsSource = Pick<InferencePort, keyof TtsInference>;
export type VoiceInferenceSource = AsrSource & TtsSource & VoiceTurnInference;

export function asrInference(source: AsrSource): AsrInference {
	const requestFor = source.requestFor?.bind(source);
	return {
		transcribe: source.transcribe.bind(source),
		executeAsrStream: source.executeAsrStream?.bind(source),
		requestFor: requestFor && ((db, id) => requestFor(db, id, "asr")),
		executeRequest: source.executeRequest?.bind(source),
		bindAnswerAuthorityInTransaction:
			source.bindAnswerAuthorityInTransaction?.bind(source),
		prepareAnswerAdoptionInTransaction:
			source.prepareAnswerAdoptionInTransaction?.bind(source),
		acceptInTransaction: source.acceptInTransaction?.bind(source),
	};
}

export function ttsInference(source: TtsSource): TtsInference {
	const execute = source.executeRequest?.bind(source);
	return {
		speak: source.speak.bind(source),
		speakWithDelivery: source.speakWithDelivery?.bind(source),
		captureSpeechChunkInTransaction:
			source.captureSpeechChunkInTransaction?.bind(source),
		executeRequest:
			execute &&
			((id, text, signal, preparation, pcm) =>
				execute(id, text, signal, preparation, undefined, pcm)),
		acceptInTransaction: source.acceptInTransaction?.bind(source),
	};
}

/** Project once at host assembly. All three views borrow the same ledger, connections and lane. */
export function voiceInference(source: VoiceInferenceSource) {
	const turns: VoiceTurnInference = {
		prepareVoice: source.prepareVoice?.bind(source),
		captureInTransaction: source.captureInTransaction?.bind(source),
		snapshotInTransaction: source.snapshotInTransaction?.bind(source),
		snapshotFor: source.snapshotFor?.bind(source),
		requestFor: source.requestFor?.bind(source),
		validInTransaction: source.validInTransaction?.bind(source),
		validRequest: source.validRequest?.bind(source),
		liveRequest: source.liveRequest?.bind(source),
		skipInTransaction: source.skipInTransaction?.bind(source),
		noteAnswerEndInTransaction: source.noteAnswerEndInTransaction?.bind(source),
		cancelSubject: source.cancelSubject?.bind(source),
		isPlaybackScreen: source.isPlaybackScreen?.bind(source),
		onPlaybackScreenChanged: source.onPlaybackScreenChanged?.bind(source),
		onChange: source.onChange?.bind(source),
	};
	return { asr: asrInference(source), tts: ttsInference(source), turns };
}
