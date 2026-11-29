import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { TerminalSize } from "./types";

/** Recorded work output supplied by the Claude Code domain. */
export type TerminalWatchPort = {
	hasInTransaction(db: Database, id: string): boolean;
	stream(id: string, signal: AbortSignal): Promise<Response | null>;
};

/** Read a recorded work by id through the terminal output API. */
export function createWatchPanes(input: {
	store?: SqliteStore;
	resize(id: string, size: TerminalSize): void;
}) {
	let watch: TerminalWatchPort | undefined;
	const watched = (id: string) =>
		!!watch &&
		!!input.store &&
		input.store.read((db) => watch!.hasInTransaction(db, id));

	return {
		configureWatch(port: TerminalWatchPort) {
			watch = port;
		},
		/** A read-only pane has no size of its own to send anywhere. */
		resize(id: string, size: TerminalSize) {
			if (watched(id)) return;
			return input.resize(id, size);
		},
		/** The output of a read-only pane; null when the id is a session's (use `stream`). */
		watchStream(id: string, signal: AbortSignal): Promise<Response> | null {
			if (!watched(id)) return null;
			return watch!.stream(id, signal).then((response) => {
				if (!response) throw new Error("terminal_not_found");
				return response;
			});
		},
	};
}
