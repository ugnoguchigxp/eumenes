import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { DialogueService } from "../../dialogue";
import type { InferencePort } from "../../inference";
import type {
	VoiceAudioOwner,
	VoiceResponseOwner,
	VoiceTurn,
} from "../contracts";
import { get } from "../repository";
import { recordPlayed } from "./playback";
import { voiceResponseEvents } from "./response-events";
import type { Speech } from "./speech-state";

export function createVoiceTurnOutput(deps: {
	store: SqliteStore;
	dialogue: DialogueService;
	larm: InferencePort;
	audio: Map<string, Speech>;
	clock: () => string;
	owners: ReadonlyMap<string, { screenId: string; committed?: string }>;
	sessions: ReadonlyMap<string, number>;
	externalActive: () => boolean;
	closing: AbortSignal;
}) {
	const {
		store,
		dialogue,
		larm,
		audio,
		clock,
		owners,
		sessions,
		externalActive,
		closing,
	} = deps;
	function playsOn(turn: VoiceTurn, owner: VoiceResponseOwner) {
		const bound = owners.get(turn.sessionId);
		return (
			!externalActive() &&
			bound?.screenId === owner.screenId &&
			(!!turn.runId || bound.committed === turn.utteranceId) &&
			owner.sessionId === turn.sessionId &&
			owner.generation === turn.generation &&
			sessions.get(turn.sessionId) === turn.generation &&
			larm.isPlaybackScreen?.(owner.screenId) === true
		);
	}
	function permitsChunk(
		turn: VoiceTurn,
		state: Speech,
		owner?: VoiceAudioOwner,
	) {
		if (!owners.has(turn.sessionId)) return !owner;
		return (
			!!owner &&
			owner.audioGeneration === state.generation &&
			playsOn(turn, owner)
		);
	}
	return {
		responseEvents(id: string, owner: VoiceResponseOwner, signal: AbortSignal) {
			return voiceResponseEvents({
				store,
				larm,
				signal: AbortSignal.any([signal, closing]),
				current() {
					const turn = store.read((db) => get(db, id));
					return turn && playsOn(turn, owner)
						? { turn, speech: audio.get(id) }
						: null;
				},
			});
		},

		get(id: string) {
			const turn = store.read((db) => get(db, id));
			if (!turn) return null;
			const state = audio.get(id);
			return {
				...turn,
				audioGeneration: state?.generation,
				audioChunks: [...(state?.chunks.values() ?? [])].map((c) => ({
					index: c.index,
					text: c.text,
					...(c.delivery ? { delivery: c.delivery } : {}),
				})),
				audioComplete: state?.finished ?? turn.status === "played",
				audioSkipped: state?.skipped ?? 0,
			};
		},
		takeAudio(id: string, index = 0, owner?: VoiceAudioOwner) {
			const turn = store.read((db) => get(db, id));
			const state = audio.get(id);
			if (
				!turn ||
				!["responding", "synthesizing", "ready"].includes(turn.status) ||
				!turn.runId ||
				!state ||
				!permitsChunk(turn, state, owner)
			)
				return null;
			const chunk = state.chunks.get(index);
			const refs = store.read((db) => ({
				asr: larm.requestFor?.(db, id, "asr"),
				llm: larm.requestFor?.(db, turn.runId!, "llm"),
			}));
			if (
				(refs.asr && !larm.validRequest?.(refs.asr)) ||
				(refs.llm &&
					!(larm.liveRequest?.(refs.llm) ?? larm.validRequest?.(refs.llm))) ||
				(chunk?.requestId && !larm.validRequest?.(chunk.requestId))
			)
				return null;
			return chunk?.wav ?? null;
		},
		async played(
			id: string,
			index = 0,
			audible = true,
			owner?: VoiceAudioOwner,
		) {
			await recordPlayed(
				store,
				dialogue,
				audio,
				id,
				index,
				clock,
				audible,
				(turn, state) => permitsChunk(turn, state, owner),
			);
			return this.get(id);
		},
	};
}
