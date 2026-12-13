import type { TurnPcm, VoiceTurn } from "../contracts";
import type { PcmTarget } from "./pcm-clause";
import type { Speech } from "./speech-state";

type Current = () => { turn: VoiceTurn; speech?: Speech } | null;

/** A subscription is bound to a verified screen. A reconnect cannot inherit a partial clause. */
export function createTurnPcm(cancel: (id: string) => Promise<unknown>) {
	const readers = new Map<string, (generation: number) => PcmTarget>();
	// A fast answer can beat the commit response back to the screen. Wait outside
	// the inference lane only for an explicitly negotiated subscription.
	const waiting = new Map<
		string,
		ReturnType<typeof Promise.withResolvers<void>>
	>();
	return {
		expectReader(id: string, signal: AbortSignal) {
			const pending = Promise.withResolvers<void>();
			waiting.set(id, pending);
			signal.addEventListener(
				"abort",
				() => {
					waiting.delete(id);
					pending.resolve();
				},
				{ once: true },
			);
		},
		async stream(id: string, generation: number, signal: AbortSignal) {
			const pending = waiting.get(id);
			if (pending) {
				const timeout = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
				const stop = () => pending.resolve();
				timeout.addEventListener("abort", stop, { once: true });
				try {
					if (!timeout.aborted) await pending.promise;
				} finally {
					timeout.removeEventListener("abort", stop);
				}
				if (!readers.has(id)) throw new Error("permission_revoked");
			}
			signal.throwIfAborted();
			return readers.get(id)?.(generation);
		},
		subscribe(id: string, current: Current, send: (value: TurnPcm) => void) {
			if (!current() || readers.has(id)) return;
			const lifetime = new AbortController();
			let streaming = false;
			const open = (audioGeneration: number): PcmTarget => {
				streaming = true;
				return {
					signal: lifetime.signal,
					send(frame) {
						const state = current();
						if (
							readers.get(id) !== open ||
							!state ||
							state.speech?.generation !== audioGeneration ||
							!["responding", "synthesizing", "ready"].includes(
								state.turn.status,
							)
						)
							throw new Error("permission_revoked");
						// Older WAV clauses may still be in transit when this first frame arrives.
						const preceding =
							frame.phase === "begin"
								? [...state.speech.chunks.values()]
										.filter((c) => !c.streamed)
										.map(({ index, text, delivery }) => ({
											index,
											text,
											delivery,
										}))
								: undefined;
						send({
							utteranceId: id,
							generation: state.turn.generation,
							audioGeneration,
							frame,
							preceding,
						});
					},
				};
			};
			readers.set(id, open);
			waiting.get(id)?.resolve();
			waiting.delete(id);
			return () => {
				if (readers.get(id) !== open) return;
				readers.delete(id);
				lifetime.abort();
				if (streaming) void cancel(id).catch(() => {});
			};
		},
	};
}
