import { sseFrame, sseStream } from "../../../infrastructure/sse";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { VoiceTurnInference } from "../../inference";
import type { VoiceResponseEvent, VoiceTurn, TurnPcm } from "../contracts";
import type { Speech } from "./speech-state";

export function voiceResponseEvents(deps: {
	store: SqliteStore;
	turns: Pick<VoiceTurnInference, "onPlaybackScreenChanged">;
	current(): { turn: VoiceTurn; speech?: Speech } | null;
	signal: AbortSignal;
	subscribe?: (
		current: () => { turn: VoiceTurn; speech?: Speech } | null,
		send: (value: TurnPcm) => void,
	) => (() => void) | undefined;
}) {
	const frame = (event: VoiceResponseEvent) =>
		sseFrame({ data: JSON.stringify(event) });
	return sseStream({
		signal: deps.signal,
		highWaterMark: deps.subscribe ? 256 : 1,
		lagging: deps.subscribe ? "disconnect" : "latest",
		open(sink) {
			const unsubscribe = deps.subscribe?.(deps.current, (value) =>
				sink.send(sseFrame({ event: "pcm", data: JSON.stringify(value) })),
			);
			if (deps.subscribe && !unsubscribe)
				return sink.end(frame({ type: "revoked" }));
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
					indices: terminal
						? []
						: [...(speech?.chunks.values() ?? [])]
								.filter((c) => !c.streamed)
								.map((c) => c.index),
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
			const stopPlayback = deps.turns.onPlaybackScreenChanged?.(send);
			send();
			return () => {
				clearTimeout(pending);
				stop();
				stopPlayback?.();
				unsubscribe?.();
			};
		},
	});
}
