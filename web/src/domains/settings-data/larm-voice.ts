import { useQuery } from "@tanstack/react-query";
import { fixedControls } from "../../../../api/domains/larm/contracts";
import type { Settings } from "../../../../api/domains/settings/contracts";
import type { EumenesClient } from "../../../../client";
import { queryRoots } from "../../queryKeys";

export function useLarmVoices(
	client: EumenesClient,
	larm: Settings["larm"] | undefined,
	enabled = true,
) {
	return useQuery({
		queryKey: [
			queryRoots.larmVoices,
			client.identity,
			larm?.baseUrl,
			larm?.profile,
			larm?.audience,
		],
		queryFn: ({ signal }) => client.larmVoices(signal),
		enabled: enabled && !!larm?.baseUrl,
		retry: false,
		staleTime: 60_000,
	});
}

export type VoiceCatalog = Awaited<ReturnType<EumenesClient["larmVoices"]>>;

export function larmVoiceSelection(
	catalog: VoiceCatalog | undefined,
	larm: Settings["larm"] | undefined,
) {
	const fixed = !!catalog?.voices.length && catalog.voices.every(fixedControls);
	const requested = (fixed ? larm?.streamVoice : undefined) ?? larm?.voice;
	const selected =
		catalog?.voices.find((voice) => voice.id === requested) ??
		catalog?.voices.find((voice) => voice.id === catalog.default_voice);
	return { fixed, requested, selected };
}

export function larmVoiceTuning(
	voice: VoiceCatalog["voices"][number] | undefined,
	larm: Settings["larm"],
) {
	const tuning: Pick<
		Settings["larm"],
		"style" | "speed" | "pitchScale" | "intonationScale"
	> = {
		style: voice?.default_style,
	};
	for (const [field, capability] of [
		["speed", "speed"],
		["pitchScale", "pitch_scale"],
		["intonationScale", "intonation_scale"],
	] as const) {
		const range = voice?.capabilities[capability];
		const current = larm[field];
		if (
			range &&
			current !== undefined &&
			(current < range.minimum || current > range.maximum)
		)
			tuning[field] = range.default;
	}
	return tuning;
}
