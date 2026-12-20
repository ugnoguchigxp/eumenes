import { type TurnLog } from "./turn-log";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import {
	streamsAsr,
	type AsrInference,
	type AsrStream,
	type VoiceTurnInference,
} from "../../inference";
import { createPcmCapture, type PcmCapture } from "./capture";
import { inputEvents } from "./input-events";
import type { Capture, VoiceTurn } from "../contracts";
import { asrAuthority, get, insert, lastSequence } from "../repository";
import { canQueueInput } from "../repository/input";
import { toErrorCode } from "../../../infrastructure/error-code";
import { getLogger } from "../../../infrastructure/logger";
const log = getLogger("voice-dialogue");
// Canonical PCM WAV from the Web encoder. Other RIFF layouts remain valid uploads.
function recordedMs(wav: Uint8Array) {
	const header = new DataView(wav.buffer, wav.byteOffset, 44);
	const bytesPerSecond = header.getUint32(28, true);
	if (
		!bytesPerSecond ||
		header.getUint16(20, true) !== 1 ||
		header.getUint32(36) !== 0x64617461 ||
		header.getUint32(40, true) !== wav.length - 44
	)
		return;
	return Math.round(((wav.length - 44) * 1000) / bytesPerSecond);
}

export function createVoiceIntake({
	summary,
	store,
	asr,
	turns,
	sessions,
	touchSession,
	owners,
	controllers,
	externalActive,
	dispatch,
	readTurn,
	clock,
}: {
	summary: TurnLog;
	store: SqliteStore;
	asr: Pick<
		AsrInference,
		| "executeAsrStream"
		| "bindAnswerAuthorityInTransaction"
		| "prepareAnswerAdoptionInTransaction"
	>;
	turns: Pick<
		VoiceTurnInference,
		"captureInTransaction" | "snapshotInTransaction"
	>;
	sessions: Map<string, number>;
	touchSession: (id: string) => void;
	clock: () => string;
	owners: ReadonlyMap<string, { screenId: string }>;
	controllers: Map<string, AbortController>;
	externalActive: () => boolean;
	dispatch: (
		turn: VoiceTurn,
		audio: Uint8Array | AsrStream,
		controller: AbortController,
	) => void;
	readTurn: (id: string) => VoiceTurn | null;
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
	const captures = new Map<string, PcmCapture>();
	const speechStarts = new Set<() => void>();
	function checkOwner(
		sessionId: string,
		generation: number,
		screenId?: string,
	) {
		if (!sessionActive(sessionId, generation))
			throw new Error("voice_session_inactive");
		if (owners.get(sessionId)?.screenId !== screenId)
			throw new Error("not_playback_screen");
		if (externalActive()) throw new Error("live_legacy_voice_disabled");
	}
	async function admit(
		sessionId: string,
		generation: number,
		sequence: number,
		utteranceId: string,
		wav?: Uint8Array,
		screenId?: string,
	): Promise<VoiceTurn | null> {
		touchSession(sessionId);
		if (!sessionActive(sessionId, generation))
			throw new Error("voice_session_inactive");
		if (!Number.isSafeInteger(sequence) || sequence <= 0)
			throw new Error("voice_sequence_invalid");
		if (
			wav &&
			(wav.length < 44 ||
				wav.length > 4_000_000 ||
				new TextDecoder().decode(wav.subarray(0, 4)) !== "RIFF" ||
				new TextDecoder().decode(wav.subarray(8, 12)) !== "WAVE")
		)
			throw new Error("invalid_wav");
		const admission = await store.write((db) => {
			if (!wav) checkOwner(sessionId, generation, screenId);
			if (!sessionActive(sessionId, generation))
				throw new Error("voice_session_inactive");
			const existing = get(db, utteranceId);
			if (existing) {
				if (
					(!wav && !captures.has(utteranceId)) ||
					existing.sessionId !== sessionId ||
					existing.generation !== generation ||
					existing.sequence !== sequence
				)
					throw new Error("voice_utterance_conflict");
				return { turn: existing, fresh: false };
			}
			const snapshot = turns.snapshotInTransaction?.(db);
			if (!wav && (!snapshot || !asr.executeAsrStream || !streamsAsr(snapshot)))
				return null;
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
		if (!admission) return null;
		const { turn, fresh } = admission;
		if (fresh) {
			summary.begin(turn, wav ? "wav" : "stream", wav && recordedMs(wav));
			const controller = new AbortController();
			controllers.set(utteranceId, controller);
			if (wav) {
				dispatch(turn, wav, controller);
				told();
			} else {
				const capture = createPcmCapture(
					turn,
					screenId,
					controller.signal,
					() =>
						sessionActive(sessionId, generation) &&
						!externalActive() &&
						owners.get(sessionId)?.screenId === screenId,
				);
				captures.set(utteranceId, capture);
				controller.signal.addEventListener(
					"abort",
					() => captures.delete(utteranceId),
					{ once: true },
				);
				dispatch(turn, capture.source, controller);
			}
		}
		return turn;
	}
	return {
		onSpeechStart(listener: () => void) {
			speechStarts.add(listener);
			return () => {
				speechStarts.delete(listener);
			};
		},
		speechStarted(sessionId: string, generation: number, screenId?: string) {
			checkOwner(sessionId, generation, screenId);
			for (const listener of speechStarts) listener();
		},
		async accept(
			sessionId: string,
			generation: number,
			sequence: number,
			id: string,
			wav: Uint8Array,
		) {
			return (await admit(sessionId, generation, sequence, id, wav))!;
		},
		openCapture(input: Capture) {
			return admit(
				input.sessionId,
				input.generation,
				input.sequence,
				input.utteranceId,
				undefined,
				input.screenId,
			);
		},
		appendCapture(input: Capture, offset: number, bytes: Uint8Array | null) {
			checkOwner(input.sessionId, input.generation, input.screenId);
			const capture = captures.get(input.utteranceId);
			if (!capture) throw new Error("voice_input_stale");
			capture.append(input, offset, bytes);
			if (!bytes) summary.recorded(input.utteranceId, offset);
			// Opening a capture reserves a turn. Only accepted audio establishes presence.
			if (offset === 0 && bytes) told();
		},
		inputEvents: (id: string, signal: AbortSignal) =>
			inputEvents(store, () => readTurn(id), signal, captures.get(id)),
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
