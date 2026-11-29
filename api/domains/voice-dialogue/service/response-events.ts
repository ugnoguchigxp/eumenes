import { sseFrame, sseStream } from "../../../infrastructure/sse";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { InferencePort } from "../../inference";
import type { VoiceResponseEvent, VoiceTurn } from "../contracts";
import type { Speech } from "./speech-state";

export function voiceResponseEvents(deps: {
	store: SqliteStore;
	larm: InferencePort;
	current(): { turn: VoiceTurn; speech?: Speech } | null;
	signal: AbortSignal;
}) {
	const frame = (event: VoiceResponseEvent) =>
		sseFrame({ data: JSON.stringify(event) });
	return sseStream({
		signal: deps.signal,
		highWaterMark: 1,
		lagging: "latest",
		open(sink) {
			let previous = "";
			let pending: ReturnType<typeof setTimeout> | undefined;
			const send = () => {
				const current = deps.current();
				if (!current) return sink.end(frame({ type: "revoked" }));
				const { turn, speech } = current;
				const terminal = !["responding", "synthesizing", "ready"].includes(
					turn.status,
				);
				const next = frame({
					type: "snapshot",
					utteranceId: turn.utteranceId,
					generation: turn.generation,
					revision: turn.revision,
					audioGeneration: speech?.generation,
					indices: terminal ? [] : [...(speech?.chunks.keys() ?? [])],
					terminal,
				});
				if (next === previous) return;
				previous = next;
				if (terminal) sink.end(next);
				else sink.send(next);
			};
			const stop = deps.store.onCommit(() => {
				// The played report removes its acknowledged chunk after the writer resolves.
				pending ??= setTimeout(() => {
					pending = undefined;
					send();
				}, 0);
			});
			const stopPlayback = deps.larm.onPlaybackScreenChanged?.(send);
			send();
			return () => {
				clearTimeout(pending);
				stop();
				stopPlayback?.();
			};
		},
	});
}
