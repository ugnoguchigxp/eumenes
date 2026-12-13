import { useEffect, useEffectEvent } from "react";
import type { QueryClient } from "@tanstack/react-query";
import type {
	VoiceResponseOwner,
	VoiceTurn,
} from "../../../../../api/domains/voice-dialogue/contracts";
import type { VoiceDialogueClient } from "../../../../../client/voice-dialogue";
import { ApiError } from "../../../../../client/transport";
import { queryRoots } from "../../../queryKeys";
import type { createVoicePrefetch } from "./response-audio";

export type AcceptedVoiceResponse = {
	id: string;
	owner: VoiceResponseOwner;
	prefetch: ReturnType<typeof createVoicePrefetch>;
};

/** Refresh the turn immediately when the response publishes a new revision. The existing player owns its cursor. */
export function useVoiceResponse(
	client: VoiceDialogueClient,
	cache: QueryClient,
	accepted: AcceptedVoiceResponse | null,
	onRevoked: (id: string) => void,
	onPcm: (
		value: import("../../../../../api/domains/voice-dialogue/contracts").TurnPcm,
	) => void,
	onAudioState: (
		id: string,
		generation: number | undefined,
		terminal: boolean,
	) => void,
) {
	const pcm = useEffectEvent(onPcm);
	const revoke = useEffectEvent(onRevoked);
	const changed = useEffectEvent(onAudioState);
	useEffect(() => {
		if (!accepted) return;
		const { id, owner, prefetch } = accepted;
		prefetch.suspend();
		const controller = new AbortController();
		const { signal } = controller;
		const key = [queryRoots.voiceDialogue, client.identity, id];
		let target = -1;
		let settled = -1;
		let refreshing = false;
		let retryMs = 250;
		let refreshDelay = 250;
		let reconnect: ReturnType<typeof setTimeout> | undefined;
		let refreshTimer: ReturnType<typeof setTimeout> | undefined;
		const active = () => !signal.aborted && !prefetch.retired;
		function release() {
			prefetch.retire();
			controller.abort();
			revoke(id);
		}
		async function refresh() {
			if (refreshing || !active() || settled >= target) return;
			refreshing = true;
			const requested = target;
			try {
				const snapshot = await client.voiceTurn(id, signal);
				if (!active()) return;
				if (
					snapshot.utteranceId !== id ||
					snapshot.sessionId !== owner.sessionId ||
					snapshot.generation !== owner.generation
				)
					return release();
				if (snapshot.revision < target) return;
				cache.setQueryData<VoiceTurn>(key, (old) =>
					old && old.revision > snapshot.revision ? old : snapshot,
				);
				settled = snapshot.revision;
				refreshDelay = 250;
			} catch (error) {
				if (active() && error instanceof ApiError && error.status === 404)
					release();
			} finally {
				refreshing = false;
				if (active() && settled < target) {
					clearTimeout(refreshTimer);
					const newerNotice = requested < target;
					refreshTimer = setTimeout(
						() => void refresh(),
						newerNotice ? 0 : refreshDelay,
					);
					if (!newerNotice) refreshDelay = Math.min(4_000, refreshDelay * 2);
				}
			}
		}
		async function follow() {
			if (!active()) return;
			try {
				const result = await client.watchVoiceResponse(
					id,
					owner,
					signal,
					(event) => {
						if (!active()) return;
						if (event.type === "revoked") return release();
						if (event.revision < target) return;
						retryMs = 250;
						prefetch.publish(event);
						changed(id, event.audioGeneration, event.terminal);
						target = Math.max(target, event.revision);
						void refresh();
					},
					(value) => {
						if (!active()) return;
						if (prefetch.receive(value)) {
							changed(id, value.audioGeneration, false);
							pcm(value);
						}
					},
				);
				if (result === "stopped") return;
			} catch {
				// Reconnect and read the latest retained snapshot. The server rechecks the screen's authority.
			}
			if (active()) {
				if (prefetch.streaming) return release();
				prefetch.suspend();
				reconnect = setTimeout(() => void follow(), retryMs);
				retryMs = Math.min(4_000, retryMs * 2);
			}
		}
		void follow();
		return () => {
			controller.abort();
			prefetch.clear();
			clearTimeout(reconnect);
			clearTimeout(refreshTimer);
		};
	}, [client, cache, accepted]);
}
