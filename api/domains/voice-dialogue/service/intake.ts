import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { AsrInference, VoiceTurnInference } from "../../inference";
import type { VoiceTurn } from "../contracts";
import { asrAuthority, get, insert, lastSequence } from "../repository";
import { canQueueInput } from "../repository/input";
import { toErrorCode } from "../../../infrastructure/error-code";
import { getLogger } from "../../../infrastructure/logger";
const log = getLogger("voice-dialogue");
export function createVoiceIntake({
	store,
	asr,
	turns,
	sessions,
	touchSession,
	dispatch,
	clock,
}: {
	store: SqliteStore;
	asr: Pick<
		AsrInference,
		"bindAnswerAuthorityInTransaction" | "prepareAnswerAdoptionInTransaction"
	>;
	turns: Pick<
		VoiceTurnInference,
		"captureInTransaction" | "snapshotInTransaction"
	>;
	sessions: Map<string, number>;
	touchSession: (id: string) => void;
	clock: () => string;
	dispatch: (turn: VoiceTurn, wav: Uint8Array) => void;
}) {
	const sessionActive = (id: string, generation: number) =>
		sessions.get(id) === generation;
	/** Told when a recording reaches the server for recognition: the user's voice is there. */
	const inputListeners = new Set<() => void>();
	const told = () => {
		for (const listener of inputListeners)
			try {
				listener();
			} catch (error) {
				log.warn("voice.input_listener_failed", {
					reason: toErrorCode(error, "input_listener_failed"),
				});
			}
	};
	async function accept(
		sessionId: string,
		generation: number,
		sequence: number,
		utteranceId: string,
		wav: Uint8Array,
	): Promise<VoiceTurn> {
		touchSession(sessionId);
		if (!sessionActive(sessionId, generation))
			throw new Error("voice_session_inactive");
		if (!Number.isSafeInteger(sequence) || sequence <= 0)
			throw new Error("voice_sequence_invalid");
		if (
			wav.length < 44 ||
			wav.length > 4_000_000 ||
			new TextDecoder().decode(wav.subarray(0, 4)) !== "RIFF" ||
			new TextDecoder().decode(wav.subarray(8, 12)) !== "WAVE"
		)
			throw new Error("invalid_wav");
		const { turn, fresh } = await store.write((db) => {
			if (!sessionActive(sessionId, generation))
				throw new Error("voice_session_inactive");
			const existing = get(db, utteranceId);
			if (existing) {
				if (
					existing.sessionId !== sessionId ||
					existing.generation !== generation ||
					existing.sequence !== sequence
				)
					throw new Error("voice_utterance_conflict");
				return { turn: existing, fresh: false };
			}
			if (sequence !== lastSequence(db, sessionId, generation) + 1)
				throw new Error("voice_sequence_out_of_order");
			if (!canQueueInput(db, sessionId, generation))
				throw new Error("voice_input_busy");
			const turn: VoiceTurn = {
				utteranceId,
				sessionId,
				generation,
				sequence,
				status: "recognizing",
				text: null,
				runId: null,
				error: null,
				revision: 0,
			};
			insert(db, turn, clock());
			const snapshot = turns.snapshotInTransaction?.(db);
			for (const purpose of ["asr", "llm", "tts"] as const) {
				const request = turns.captureInTransaction?.(
					db,
					utteranceId,
					purpose,
					Date.now() + 270_000,
					snapshot,
				);
				if (
					purpose === "asr" &&
					request &&
					asr.prepareAnswerAdoptionInTransaction
				)
					asr.bindAnswerAuthorityInTransaction?.(db, request, (tx) => {
						const state = asrAuthority(tx, turn);
						return state === "running" && !sessionActive(sessionId, generation)
							? "ended"
							: state;
					});
			}
			return { turn, fresh: true };
		});
		if (fresh) {
			dispatch(turn, wav);
			told();
		}
		return turn;
	}
	return {
		accept,
		sessionActive,
		/** Told when a recording reaches the server for recognition. Returns the unsubscribe function. */
		onInput(listener: () => void) {
			inputListeners.add(listener);
			return () => {
				inputListeners.delete(listener);
			};
		},
	};
}
