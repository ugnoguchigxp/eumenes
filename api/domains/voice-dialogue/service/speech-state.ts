import type { SpeechDelivery } from "../../delivery";
export type SpeechChunk = {
	index: number;
	text: string;
	wav: Uint8Array;
	streamed?: boolean;
	requestId?: string;
	delivery?: SpeechDelivery;
};
export type Speech = {
	createdAtMs: number;
	generation: number;
	/** Clauses given up on after retries. */
	skipped: number;
	chunks: Map<number, SpeechChunk>;
	finished: boolean;
	append: (text: string, final?: boolean, flush?: boolean) => void;
	work: Promise<void>;
	wake: () => void;
	/** Wait for the clauses already enqueued to be acknowledged by the player. */
	waitForPlayback: (signal: AbortSignal) => Promise<void>;
	markPlayed: (index: number) => void;
	/** Acknowledged clauses in playback order, independent of report arrival order. */
	played: Array<{ index: number; text: string }>;
	error?: Error;
};

/** No resume position can cross a missing, replaced or muted clause. */
export function playbackPosition(
	destination: string,
	heard: readonly { index: number }[],
) {
	if (!heard.length) return;
	let position = 0;
	for (const part of heard) {
		if (part.index !== position) break;
		position++;
	}
	// A later generation can start past zero. With no trustworthy prefix
	// of this answer there is no acknowledgement to attach to it.
	if (!position) return;
	return { destination, position };
}
