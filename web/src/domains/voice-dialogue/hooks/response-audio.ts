import type {
	VoiceResponseEvent,
	VoiceResponseOwner,
} from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import { chunkTiming, timedVoiceAudio } from "./audio-timing";

type Download = { bytes: Uint8Array; at: number };

function pendingPlaybackConfirmation() {
	let release!: () => void;
	const promise = new Promise<void>((resolve) => {
		release = resolve;
	});
	return { promise, release };
}

/** Preload bytes while the turn snapshot is on its way. The existing queue still schedules playback. */
export function createVoicePrefetch(
	client: VoiceDialogueClient,
	id: string,
	owner: VoiceResponseOwner,
) {
	let generation: number | undefined;
	let available = true;
	let retired = false;
	let confirmation: ReturnType<typeof pendingPlaybackConfirmation> | undefined =
		pendingPlaybackConfirmation();
	const entries = new Map<
		number,
		{ version: number; abort: AbortController; download: Promise<Download> }
	>();
	function forget(index: number) {
		entries.get(index)?.abort.abort();
		entries.delete(index);
	}
	function releasePlaybackWait() {
		confirmation?.release();
		confirmation = undefined;
	}
	function clear() {
		releasePlaybackWait();
		for (const index of entries.keys()) forget(index);
	}
	const permits = (version: number) =>
		!retired &&
		available &&
		(generation === undefined || generation === version);
	function request(version: number, index: number) {
		if (!permits(version)) return;
		const saved = entries.get(index);
		if (saved?.version === version) return saved.download;
		forget(index);
		const abort = new AbortController();
		const download = timedVoiceAudio(
			client,
			chunkTiming(id, index),
			abort.signal,
			{
				...owner,
				audioGeneration: version,
			},
		).then((bytes) => ({ bytes, at: performance.now() }));
		entries.set(index, { version, abort, download });
		void download.catch(() => {
			if (entries.get(index)?.download === download) entries.delete(index);
		});
		return download;
	}
	return {
		get retired() {
			return retired;
		},
		publish(event: Extract<VoiceResponseEvent, { type: "snapshot" }>) {
			if (retired) return;
			generation = event.audioGeneration;
			available = !event.terminal;
			for (const [index, entry] of entries)
				if (
					!available ||
					entry.version !== generation ||
					!event.indices.includes(index)
				)
					forget(index);
			if (available && generation !== undefined)
				for (const index of event.indices) request(generation, index);
			releasePlaybackWait();
		},
		suspend() {
			confirmation ??= pendingPlaybackConfirmation();
		},
		waitForPlayback() {
			return confirmation?.promise;
		},
		request,
		permits,
		clear,
		retire() {
			retired = true;
			clear();
		},
	};
}
