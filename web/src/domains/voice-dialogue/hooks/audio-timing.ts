import { browserTiming, type TimingIdentity } from "../../../performance";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import type { VoiceAudioOwner } from "../../../../../api/domains/voice-dialogue/contracts";

/** Freeze the elapsed duration before any playback receipt retries. */
export function playbackDuration(
	start: number | undefined,
	end = performance.now(),
) {
	return start === undefined
		? undefined
		: Math.min(600_000, Math.max(0, Math.round(end - start)));
}

export const chunkTiming = (utteranceId: string, chunkIndex: number) => ({
	utteranceId,
	chunkIndex,
});

/** Browser-local operational timings; no text, audio or provider details. */
export function speechTrace(
	stage:
		| "fetch_started"
		| "received"
		| "report_sent"
		| "report_completed"
		| "report_failed",
	identity: TimingIdentity & { audioGeneration?: number },
	durationMs?: number,
) {
	try {
		(stage === "report_failed" ? console.warn : console.debug)(
			"eumenes.speech_transport",
			JSON.stringify({
				stage,
				at: Date.now(),
				runId: identity.runId,
				utteranceId: identity.utteranceId,
				chunkIndex: identity.chunkIndex,
				audioGeneration: identity.audioGeneration,
				durationMs,
			}),
		);
	} catch {
		// A diagnostic sink must never change playback or receipt handling.
	}
}

export async function reportPlayed<T>(
	identity: TimingIdentity,
	send: () => Promise<T>,
) {
	const started = performance.now();
	speechTrace("report_sent", identity);
	try {
		const result = await send();
		speechTrace("report_completed", identity, performance.now() - started);
		return result;
	} catch (error) {
		speechTrace("report_failed", identity, performance.now() - started);
		throw error;
	} finally {
		browserTiming("playback_report", identity, started);
	}
}

export async function timedVoiceAudio(
	client: VoiceDialogueClient,
	identity: ReturnType<typeof chunkTiming>,
	signal: AbortSignal,
	owner?: VoiceAudioOwner,
) {
	const started = performance.now();
	const trace = owner
		? { ...identity, audioGeneration: owner.audioGeneration }
		: identity;
	if (owner) speechTrace("fetch_started", trace);
	const bytes = await client.voiceAudio(
		identity.utteranceId,
		identity.chunkIndex,
		signal,
		...(owner ? ([owner] as const) : ([] as const)),
	);
	browserTiming("audio_fetch", identity, started);
	speechTrace("received", trace);
	return bytes;
}
