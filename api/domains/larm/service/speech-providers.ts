import { protocols } from "./profiles";
import { string } from "./guards";

type Rec = Record<string, unknown>;
/** A catalog may use an external name, or publish only the legacy TTS role. */
export function catalogSpeechProvider(catalog: Rec[]) {
	const choices = catalog.filter((p) => p.capability === "speech.tts");
	if (choices.length > 1) throw new Error("larm_catalog_provider_missing");
	return (
		choices[0] ??
		catalog.find((p) => p.name === "tts" && p.capability === undefined)
	);
}

/** Do not reserve additional synthesizers or classifiers when opening the shared voice connection. */
export function voiceScopeProviders(catalog: Rec[], excludeLlm = false) {
	const tts = catalogSpeechProvider(catalog);
	const requested = catalog.filter((p) => {
		if (p.name === "llm") return !excludeLlm;
		if (p.protocol === protocols.tts) return p === tts;
		if (p.protocol === protocols["system-one"])
			return p.capability === "decision.system-one";
		return true;
	});
	// Keep the full-profile request when no subset is needed.
	if (!excludeLlm && requested.length === catalog.length) return undefined;
	return requested.map((p) => string(p.name));
}
