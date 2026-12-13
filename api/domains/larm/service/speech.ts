import type { LarmCallOptions, LarmPort, TtsVoices } from "../contracts";
import { readSpeechPcm } from "./speech-pcm";
import type { createSpeechSocket } from "./speech-socket";
import { catalogVoice, speechParameters } from "./speech-options";
import { fixedControls } from "../contracts";
import { pairedEnglishVoice } from "./english-voice";
import type { Provider, ProviderName } from "./profiles";
import { readBounded } from "../../../infrastructure/bounded-read";
import { getLogger } from "../../../infrastructure/logger";
const log = getLogger("larm");
export type WithProvider = <T>(
	name: ProviderName,
	signal: AbortSignal,
	use: (p: Provider, connectionId: string) => Promise<T>,
) => Promise<T>;
export type Infer = (
	p: Provider,
	operation: string,
	init: RequestInit,
	signal: AbortSignal,
	connectionId: string,
	options?: LarmCallOptions,
) => Promise<Response>;
export function createSpeechSynthesizer({
	lifetime,
	withProvider,
	socket,
	infer,
	japaneseVoice,
	readVoices,
	voiceCatalogs,
	config,
	voice,
}: {
	lifetime?: AbortSignal;
	withProvider: WithProvider;
	socket?: ReturnType<typeof createSpeechSocket>;
	infer: Infer;
	/** The Japanese voice of the lease already held by the English synthesis. */
	japaneseVoice: () => Provider | undefined;
	readVoices: (p: Provider, signal: AbortSignal) => Promise<TtsVoices>;
	voiceCatalogs: WeakMap<Provider, TtsVoices>;
	config: {
		streamVoice?: string;
		speed?: number;
		style?: string;
		pitchScale?: number;
		intonationScale?: number;
	};
	voice?: string;
}): LarmPort["speak"] {
	return (text, signal, options) => {
		if (lifetime) signal = AbortSignal.any([signal, lifetime]);
		return withProvider(
			options?.speechLanguage === "en" ? "tts-english" : "tts",
			signal,
			async (p, connectionId) => {
				if (!text.trim() || Array.from(text).length > 4096)
					throw new Error("larm_tts_input_invalid");
				const english = options?.speechLanguage === "en";
				const pcm = !english ? options?.pcm : undefined;

				const requestedVoice =
					options?.speechOverride &&
					Object.hasOwn(options.speechOverride, "voice")
						? options.speechOverride.voice || undefined
						: voice;
				const selected = (catalog: TtsVoices, claim?: string) => {
					const useStreamVoice =
						config.streamVoice !== undefined &&
						!options?.speechOverride &&
						catalog.voices.length > 0 &&
						catalog.voices.every(fixedControls);
					return catalogVoice(
						catalog,
						useStreamVoice ? config.streamVoice : requestedVoice,
						claim,
					);
				};
				let selectedVoice = requestedVoice ?? p.voice;
				if (english) {
					// Reading the paired Japanese catalog must not reacquire the lease
					// this call already holds: a renewal would wait on this very use.
					const jp = japaneseVoice();
					if (!jp) throw new Error("larm_credential_expired");
					const japanese =
						voiceCatalogs.get(jp) ?? (await readVoices(jp, signal));
					const englishCatalog =
						voiceCatalogs.get(p) ?? (await readVoices(p, signal));
					selectedVoice = pairedEnglishVoice(
						japanese,
						englishCatalog,
						japanese.voices.every(fixedControls)
							? selected(japanese)
							: requestedVoice,
					);
					signal.throwIfAborted();
				}
				// The Japanese voice's catalog declares which synthesis parameters the
				// service accepts (styles and per-voice ranges); English speech sends none.
				let catalog: TtsVoices | undefined;
				if (!english || !selectedVoice) {
					try {
						catalog = voiceCatalogs.get(p) ?? (await readVoices(p, signal));
					} catch (error) {
						// The catalog only validates and clamps; a voice that is already
						// chosen can still be synthesized when the catalog is refused.
						signal.throwIfAborted();
						log.warn("larm.voice_catalog_unavailable", {
							reason: "voice_catalog_unavailable",
							kind: selectedVoice ? "continue_with_selected_voice" : "no_voice",
						});
						if (
							pcm ||
							!selectedVoice ||
							(error instanceof Error &&
								error.message === "larm_invalid_voice_catalog")
						)
							throw error;
					}
				}
				if (catalog) selectedVoice = selected(catalog, p.voice);
				if (!selectedVoice) throw new Error("larm_tts_voice_unconfigured");
				const speaker = catalog?.voices.find((v) => v.id === selectedVoice);
				signal.throwIfAborted();
				if (pcm && !speaker) throw new Error("larm_tts_voice_missing");
				if (pcm?.transport === "websocket") {
					if (!socket) throw new Error("larm_tts_socket_unavailable");
					const started = Date.now();
					const pending = socket.speak(p, {
						voice: selectedVoice,
						text,
						signal,
						write: pcm.write,
						sent: pcm.sent,
					});
					pcm.drain?.(pending);
					try {
						await pending;
					} finally {
						await options?.onExchange?.({
							connectionId,
							model: p.model,
							operation: "audio/speech",
							started,
							speechVoice: selectedVoice,
						});
					}
					return new Uint8Array();
				}
				const parameters = english
					? { speed: 1 }
					: speechParameters(speaker, config, options);
				pcm?.sent?.();
				const response = await infer(
					p,
					"audio/speech",
					{
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							model: p.model,
							input: text,
							voice: selectedVoice,
							...(pcm
								? { response_format: "pcm", stream: true }
								: { ...parameters, response_format: "wav" }),
						}),
					},
					signal,
					connectionId,
					{ ...options, speechVoice: selectedVoice },
				);
				if (pcm) {
					const reading = readSpeechPcm(response, signal, pcm.write);
					pcm.drain?.(reading);
					await reading;
					return new Uint8Array();
				}
				const bytes = await readBounded(response.body, {
					limit: 16_000_000,
					tooLarge: "larm_response_too_large",
					missing: "larm_empty_response",
				});
				if (
					bytes.length < 44 ||
					String.fromCharCode(...bytes.subarray(0, 4)) !== "RIFF" ||
					String.fromCharCode(...bytes.subarray(8, 12)) !== "WAVE"
				)
					throw new Error("tts_audio_invalid");
				return bytes;
			},
		);
	};
}
