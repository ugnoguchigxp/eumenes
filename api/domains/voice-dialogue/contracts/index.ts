import { z } from "zod";
import type { HttpErrorStatus } from "../../../infrastructure/http";
import { speechDeliverySchema } from "../../delivery";
import { runViewingSchema, submitSchema } from "../../dialogue/contracts";
export * from "./run-speech";
export * from "./pcm";
export const voiceStartSchema = z.object({
	sessionId: z.uuid(),
	generation: z.number().int().positive(),
	screenId: z.uuid().optional(),
});
export const captureSchema = voiceStartSchema.extend({
	utteranceId: z.uuid(),
	sequence: z.number().int().positive(),
});
export type Capture = z.infer<typeof captureSchema>;
export const voiceSessionStatusSchema = z.object({ active: z.boolean() });
export const sampleInputSchema = z
	.object({
		voice: z.string().trim().max(200).optional(),
		style: z.preprocess(
			(value) => (value === null ? undefined : value),
			z.string().trim().min(1).max(200).optional(),
		),
		speed: z.number().min(0.5).max(2).optional(),
		pitchScale: z.number().min(-0.15).max(0.15).optional(),
		intonationScale: z.number().min(0).max(2).optional(),
	})
	.strict();
export const replayInputSchema = z.object({
	runId: z.string().min(1).max(120).optional(),
	/** A runless message (agency utterance): its stored host delivery is used for the clause. */
	messageId: z.string().min(1).max(512).optional(),
	text: z.string().trim().min(1).max(65536),
});
export const voiceTurnSchema = z.object({
	utteranceId: z.uuid(),
	sessionId: z.uuid(),
	generation: z.number().int().positive(),
	sequence: z.number().int().positive(),
	status: z.enum([
		"recognizing",
		"input_ready",
		"merged",
		"responding",
		"synthesizing",
		"ready",
		"played",
		"completed",
		"failed",
		"cancelled",
		"interrupted",
	]),
	text: z.string().nullable(),
	runId: z.string().nullable(),
	error: z.string().nullable(),
	revision: z.number().int(),
	/** Number of the volatile snapshot only. Never authorizes a commit. */
	asrRevision: z.number().int().nonnegative().optional(),
	/** Changes when the same turn replaces its queued speech. */
	audioGeneration: z.number().int().nonnegative().optional(),
	audioChunks: z
		.array(
			z.object({
				index: z.number().int().nonnegative(),
				text: z.string(),
				delivery: speechDeliverySchema.optional(),
			}),
		)
		.optional(),
	audioComplete: z.boolean().optional(),
	/** Clauses that could not be spoken and were skipped. */
	audioSkipped: z.number().int().nonnegative().optional(),
});
export type VoiceTurn = z.infer<typeof voiceTurnSchema>;

export const voiceResponseOwnerSchema = z.object({
	screenId: z.uuid(),
	sessionId: z.uuid(),
	generation: z.number().int().positive(),
});
export type VoiceResponseOwner = z.infer<typeof voiceResponseOwnerSchema>;
export type VoiceAudioOwner = VoiceResponseOwner & { audioGeneration: number };
export const voiceResponseEventSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("revoked") }),
	z.object({
		type: z.literal("snapshot"),
		utteranceId: z.uuid(),
		generation: z.number().int().positive(),
		revision: z.number().int().nonnegative(),
		audioGeneration: z.number().int().nonnegative().optional(),
		indices: z.array(z.number().int().nonnegative()),
		terminal: z.boolean(),
	}),
]);
export type VoiceResponseEvent = z.infer<typeof voiceResponseEventSchema>;

export const replaySentencesSchema = z.object({
	sentences: z.array(z.string()),
});

/** HTTP status of each error code this domain throws; merged by `api/application/error-status.ts`. */
export const errorStatus = {
	voice_pcm_invalid: 400,
	voice_pcm_out_of_order: 409,
	voice_sequence_out_of_order: 409,
	voice_utterance_conflict: 409,
	voice_sequence_invalid: 400,
	voice_turn_inactive: 409,
	voice_input_stale: 409,
	voice_input_not_ready: 409,
	voice_input_busy: 409,
	voice_audio_capacity: 503,
	not_playback_screen: 409,
	speech_already_claimed: 409,
	speech_owned_by_voice_turn: 409,
	speech_not_speaker: 409,
	speech_session_stale: 409,
} as const satisfies Record<string, HttpErrorStatus>;
/**
 * What an automatic speech or notice claims before it is played (spec tts-single-lane §4.3):
 * `run:<runId>:answer`, `run:<runId>:announcement:<revision>`, `message:<agency message id>`,
 * `notice:<source>:<id>`. The first claim wins; every other screen stays silent.
 */
export const speechClaimSchema = z
	.object({
		screenId: z.uuid(),
		sourceKey: z
			.string()
			.max(240)
			.regex(
				/^(run:[^:\s]{1,120}:(answer|announcement:\d{1,9})|message:agency:\S{1,200}|notice:[a-z-]{1,40}:\S{1,160})$/,
			),
	})
	.strict();

const ms = z.number().int().nonnegative().max(600_000);
/** Where the input's time went in the browser before its transcript was shown (ms, numbers only). */
export const inputTimingSchema = z
	.object({
		audioMs: ms,
		preRollMs: ms,
		trailMs: ms,
		endToSegmentMs: ms,
		encodeMs: ms,
		uploadMs: ms,
		uploadToShownMs: ms,
	})
	.strict();
export type InputTiming = z.infer<typeof inputTimingSchema>;
/**
 * Sent with a chunk's played report: the silence before it started after the previous chunk ended,
 * and how late its audio arrived relative to that end (ms, numbers only).
 */
export const chunkPlayedSchema = z
	.object({ gapMs: ms, fetchLateMs: ms, playbackMs: ms, audible: z.boolean() })
	.partial()
	.strict();
export type ChunkGap = {
	gapMs: number;
	fetchLateMs: number;
	playbackMs?: number;
};
export const inputCommitSchema = z
	.object({
		attachmentIds: submitSchema.shape.attachmentIds,
		pcm: z.literal(true).optional(),
		revision: z.number().int().nonnegative(),
		screenId: z.uuid().optional(),
		/** The saved item on screen when the user spoke; re-checked by the host like a typed message's. */
		viewing: runViewingSchema.optional(),
		timing: inputTimingSchema.optional(),
	})
	.strict();
