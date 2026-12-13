import type { SpeechPcmFrame } from "../../../../../api/domains/voice-dialogue/contracts";
import { createPcmFeed, type PcmFeed } from "../../audio";

export function createPcmReceiver() {
	let active:
		| { requestId: string; index: number; offset: number; feed: PcmFeed }
		| undefined;
	let last = -1;
	return {
		receive(frame: SpeechPcmFrame) {
			if (frame.phase === "begin") {
				if (active || frame.index <= last)
					throw new Error("speech_pcm_invalid");
				last = frame.index;
				active = {
					requestId: frame.requestId,
					index: frame.index,
					offset: 0,
					feed: createPcmFeed(),
				};
			}
			if (
				!active ||
				active.index !== frame.index ||
				active.requestId !== frame.requestId ||
				active.offset !== frame.offset
			)
				throw new Error("speech_pcm_mismatch");
			const { feed } = active;
			if (frame.phase === "begin" || frame.phase === "data") {
				const bytes = Uint8Array.from(atob(frame.audio), (c) =>
					c.charCodeAt(0),
				);
				active.offset += bytes.length;
				feed.push(bytes);
			} else {
				active = undefined;
				if (frame.phase === "end") feed.accept();
				else feed.discard();
			}
			return feed;
		},
		clear() {
			active?.feed.discard();
			active = undefined;
		},
	};
}
