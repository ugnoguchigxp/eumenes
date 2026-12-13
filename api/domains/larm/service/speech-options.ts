import { fixedControls } from "../contracts";
import type { LarmCallOptions, TtsVoices } from "../contracts";

type SpeechSettings = NonNullable<LarmCallOptions["speechOverride"]>;
type Speaker = TtsVoices["voices"][number];

/** Older, unstyled services may advertise a claim voice outside their sample menu. */
export function catalogVoice(
	catalog: TtsVoices,
	requested?: string,
	claim?: string,
) {
	const governed = catalog.voices.some(
		(v) => v.styles.length > 0 || Object.keys(v.capabilities).length > 0,
	);
	if (requested && catalog.voices.some((v) => v.id === requested))
		return requested;
	if (!governed && !requested && claim) return claim;
	const selected = catalog.default_voice ?? claim;
	if (!selected || !catalog.voices.some((v) => v.id === selected))
		throw new Error("larm_tts_voice_missing");
	return selected;
}

export function speechParameters(
	speaker: Speaker | undefined,
	saved: SpeechSettings,
	options?: LarmCallOptions,
) {
	const settings = { ...saved, ...options?.speechOverride };
	const result: Record<string, string | number> = {};
	if (fixedControls(speaker)) return result;
	if (speaker && settings.style && speaker.styles.length) {
		if (speaker.styles.some((style) => style.id === settings.style)) {
			result.style = settings.style;
		} else if (options?.speechOverride?.style) {
			throw new Error("larm_tts_voice_style_invalid");
		}
	}
	for (const [key, field] of [
		["speed", "speed"],
		["pitch_scale", "pitchScale"],
		["intonation_scale", "intonationScale"],
	] as const) {
		const range = speaker?.capabilities[key];
		if (!range && key !== "speed") continue;
		if (range && range.minimum === range.maximum) continue;
		const adjustment = speaker && options?.[field];
		const value = adjustment ?? settings[field];
		if (value === undefined) continue;
		if (!Number.isFinite(value)) throw new Error("larm_tts_parameter_invalid");
		if (!range || (value >= range.minimum && value <= range.maximum))
			result[key] = value;
		else if (adjustment !== undefined)
			result[key] = Math.max(range.minimum, Math.min(range.maximum, value));
		else if (options?.speechOverride?.[field] !== undefined)
			throw new Error("larm_tts_parameter_invalid");
	}
	return result;
}
