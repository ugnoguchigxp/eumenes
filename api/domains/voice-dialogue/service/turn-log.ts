import { getLogger, type LogFields } from "../../../infrastructure/logger";
import type { ChunkGap, InputTiming, VoiceTurn } from "../contracts";

const log = getLogger("voice-dialogue");
export const speechDetails = ["inference", "larm"] as const;

/** Only accepted reports count. An older client can acknowledge playback without timing it. */
export function createSpeechLog() {
	let synthesis = 0,
		synthesized = 0,
		played = 0,
		timed = 0,
		playback = 0;
	let gapMs: number | undefined;
	return {
		synthesized(started: number) {
			synthesis += performance.now() - started;
			synthesized++;
		},
		played(audible: boolean, timing?: Partial<ChunkGap>) {
			if (!audible) return;
			played++;
			if (timing?.playbackMs !== undefined) {
				timed++;
				playback += timing.playbackMs;
			}
			if (timing?.gapMs !== undefined)
				gapMs = Math.max(gapMs ?? 0, timing.gapMs);
		},
		fields(): LogFields {
			return {
				count: synthesized,
				playedCount: played,
				ttsMs: synthesized ? Math.round(synthesis) : undefined,
				playbackMs: timed && timed === played ? playback : undefined,
				gapMs,
			};
		},
	};
}

interface Pending {
	fields: LogFields;
	speech: ReturnType<typeof createSpeechLog>;
	recordedAt?: number;
	committedAt?: number;
	previousAudioMs: number;
}

/** One entry per live turn, never per frame. Consume it only after a terminal write commits. */
export function createTurnLog() {
	const pending = new Map<string, Pending>();
	function finish(id: string, status: VoiceTurn["status"], reason?: string) {
		const item = pending.get(id);
		if (
			!item ||
			!["played", "completed", "cancelled", "interrupted", "failed"].includes(
				status,
			)
		)
			return;
		pending.delete(id);
		if (reason === "disconnected")
			log.warn("voice.playback_disconnected", { ...item.fields, reason });
		if (reason === "speech_timeout")
			log.warn("voice.speech_interrupted", { ...item.fields, reason });
		if (reason === "playback_failed")
			log.error("voice.playback_failed", { ...item.fields, reason });
		log.info("voice.turn_summary", {
			...item.fields,
			...item.speech.fields(),
			status,
			reason: reason ?? item.fields.reason,
		});
	}
	return {
		begin(
			{ utteranceId, generation, sessionId }: VoiceTurn,
			mode: "wav" | "stream",
			audioMs?: number,
		) {
			pending.set(utteranceId, {
				fields: {
					utteranceId,
					sessionId,
					generation,
					mode,
					audioMs,
				},
				speech: createSpeechLog(),
				recordedAt: mode === "wav" ? performance.now() : undefined,
				previousAudioMs: 0,
			});
		},
		recorded(id: string, samples: number) {
			const item = pending.get(id);
			if (!item) return;
			item.recordedAt = performance.now();
			item.fields.audioMs = Math.round(samples / 16);
		},
		prepared(id: string, previousId?: string) {
			const item = pending.get(id);
			if (!item) return;
			if (item.recordedAt !== undefined)
				item.fields.asrMs = Math.round(performance.now() - item.recordedAt);
			if (previousId) {
				const previous = pending.get(previousId);
				pending.delete(previousId);
				item.previousAudioMs = previous?.fields.audioMs ?? 0;
				if (item.fields.audioMs !== undefined)
					item.fields.audioMs += item.previousAudioMs;
			}
		},
		committed(id: string, timing?: InputTiming) {
			const item = pending.get(id);
			if (!item) return;
			item.committedAt = performance.now();
			if (timing) item.fields.audioMs = item.previousAudioMs + timing.audioMs;
		},
		linked(id: string, runId: string, jobId?: string | null) {
			const item = pending.get(id);
			if (!item) return;
			item.fields.runId = runId;
			item.fields.jobId = jobId ?? undefined;
		},
		answered(id: string, reason?: string) {
			const item = pending.get(id);
			if (item?.committedAt === undefined) return;
			item.fields.llmMs = Math.round(performance.now() - item.committedAt);
			item.fields.reason = reason;
		},
		speech: (id: string) => pending.get(id)?.speech,
		finish,
		close() {
			for (const id of pending.keys()) finish(id, "interrupted", "shutdown");
		},
	};
}
export type TurnLog = ReturnType<typeof createTurnLog>;
