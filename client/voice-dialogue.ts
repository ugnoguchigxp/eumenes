import { watchVoiceInput } from "./voice-input";
import { watchVoiceResponse } from "./voice-response";
import {
	replaySentencesSchema,
	voiceSessionStatusSchema,
	voiceTurnSchema,
	type Capture,
	type InputTiming,
	type ChunkGap,
	type RunSpeechPlayed,
	type VoiceResponseOwner,
	type VoiceAudioOwner,
} from "../api/domains/voice-dialogue/contracts";
import type { RunViewing } from "../api/domains/dialogue/contracts";
import { watchRunSpeech } from "./run-speech";
import {
	avatarMotionSchema,
	deliveryEmotionSchema,
	speechToneSchema,
} from "../api/domains/delivery/contracts";
import { z } from "zod";
import {
	ApiError,
	callJson,
	json,
	withQuery,
	type Transport,
} from "./transport";

const voiceSessionSchema = z.object({
	sessionId: z.string(),
	generation: z.number().int(),
});
const voiceStoppedSchema = z.object({ stopped: z.literal(true) });
const speechClaimedSchema = z.object({ claimed: z.literal(true) });
export function voiceDialogueClient(transport: Transport) {
	return {
		identity: transport.identity,
		watchRunSpeech: (
			runId: string,
			screenId: string,
			signal: AbortSignal,
			receive: Parameters<typeof watchRunSpeech>[4],
			pcm?: Parameters<typeof watchRunSpeech>[5],
		) => watchRunSpeech(transport, runId, screenId, signal, receive, pcm),
		runSpeechPlayed: (
			runId: string,
			sessionId: string,
			input: RunSpeechPlayed,
			signal?: AbortSignal,
		) =>
			callJson(
				transport,
				z.object({ ok: z.literal(true) }),
				`/api/voice/runs/${encodeURIComponent(runId)}/speech/${encodeURIComponent(sessionId)}/played`,
				{ ...json(input), signal },
			),
		voiceStart: (sessionId: string, generation: number, screenId?: string) =>
			callJson(
				transport,
				voiceSessionSchema,
				"/api/voice/sessions",
				json({ sessionId, generation, screenId }),
			),
		voiceStop: (sessionId: string, generation: number) =>
			callJson(
				transport,
				voiceStoppedSchema,
				"/api/voice/sessions/stop",
				json({ sessionId, generation }),
			),
		voiceSpeechStarted: async (
			sessionId: string,
			generation: number,
			screenId?: string,
		) => {
			await transport.call(
				"/api/voice/sessions/speech-started",
				json({ sessionId, generation, screenId }),
			);
		},
		voiceSessionActive: async (
			sessionId: string,
			generation: number,
			signal: AbortSignal,
		) =>
			(
				await callJson(
					transport,
					voiceSessionStatusSchema,
					withQuery(`/api/voice/sessions/${encodeURIComponent(sessionId)}`, {
						generation,
					}),
					{ signal },
				)
			).active,
		voiceOpenCapture: async (input: Capture, signal: AbortSignal) =>
			(
				await callJson(
					transport,
					z.object({ turn: voiceTurnSchema.nullable() }),
					"/api/voice/captures",
					{ ...json(input), signal },
				)
			).turn,
		voiceAppendCapture: async (
			input: Capture,
			offset: number,
			pcm: Uint8Array | null,
			signal: AbortSignal,
		) => {
			await transport.call(
				withQuery(
					pcm ? "/api/voice/captures/audio" : "/api/voice/captures/end",
					{ ...input, offset },
				),
				{
					method: "POST",
					signal,
					...(pcm
						? {
								headers: { "Content-Type": "application/octet-stream" },
								body: new Uint8Array(pcm),
							}
						: {}),
				},
			);
		},
		voiceSend: async (
			sessionId: string,
			generation: number,
			sequence: number,
			utteranceId: string,
			wav: Uint8Array,
		) => {
			return callJson(transport, voiceTurnSchema, "/api/voice/turns", {
				method: "POST",
				headers: {
					"Content-Type": "audio/wav",
					"X-Session-Id": sessionId,
					"X-Generation": String(generation),
					"X-Sequence": String(sequence),
					"X-Utterance-Id": utteranceId,
				},
				body: new Uint8Array(wav),
			});
		},
		watchVoiceInput: (
			id: string,
			signal: AbortSignal,
			receive: Parameters<typeof watchVoiceInput>[3],
		) => watchVoiceInput(transport, id, signal, receive),
		watchVoiceResponse: (
			id: string,
			owner: VoiceResponseOwner,
			signal: AbortSignal,
			receive: Parameters<typeof watchVoiceResponse>[4],
			pcm?: Parameters<typeof watchVoiceResponse>[5],
		) => watchVoiceResponse(transport, id, owner, signal, receive, pcm),
		voiceCommit: async (
			id: string,
			revision: number,
			viewing?: RunViewing,
			timing?: InputTiming,
			screenId?: string,
			pcm?: true,
			attachmentIds?: string[],
		) =>
			callJson(
				transport,
				voiceTurnSchema,
				`/api/voice/turns/${encodeURIComponent(id)}/commit`,
				json({
					revision,
					attachmentIds,
					screenId,
					pcm,
					...(viewing ? { viewing } : {}),
					...(timing ? { timing } : {}),
				}),
			),
		voiceTurn: async (id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				voiceTurnSchema,
				`/api/voice/turns/${encodeURIComponent(id)}`,
				{ signal },
			),
		voiceAudio: async (
			id: string,
			index?: number,
			signal?: AbortSignal,
			owner?: VoiceAudioOwner,
		) =>
			new Uint8Array(
				await (
					await transport.call(
						withQuery(`/api/voice/turns/${encodeURIComponent(id)}/audio`, {
							index,
							...owner,
						}),
						{ signal },
					)
				).arrayBuffer(),
			),
		voicePlayed: async (
			id: string,
			index?: number,
			gap?: Partial<ChunkGap> & { audible?: boolean },
			signal?: AbortSignal,
			owner?: VoiceAudioOwner,
		) =>
			callJson(
				transport,
				voiceTurnSchema,
				withQuery(`/api/voice/turns/${encodeURIComponent(id)}/played`, {
					index,
					...owner,
				}),
				{ ...json(gap ?? {}), signal },
			),
		replaySentences: async (text: string): Promise<string[]> =>
			(
				await callJson(
					transport,
					replaySentencesSchema,
					"/api/voice/replay/sentences",
					json({ text }),
				)
			).sentences,
		replayAudio: async (text: string, signal?: AbortSignal) =>
			new Uint8Array(
				await (
					await transport.call("/api/voice/replay/audio", {
						...json({ text }),
						signal,
					})
				).arrayBuffer(),
			),
		replaySpeech: async (
			text: string,
			signal?: AbortSignal,
			runId?: string,
			messageId?: string,
		) => {
			const response = await transport.call("/api/voice/replay/audio", {
				...json({
					text,
					...(runId ? { runId } : {}),
					...(messageId ? { messageId } : {}),
				}),
				signal,
			});
			const motion = avatarMotionSchema.safeParse(
				response.headers.get("X-Avatar-Motion"),
			);
			const emotion = deliveryEmotionSchema.safeParse(
				response.headers.get("X-Avatar-Emotion"),
			);
			const tone = speechToneSchema.safeParse(
				response.headers.get("X-Speech-Tone"),
			);
			return {
				wav: new Uint8Array(await response.arrayBuffer()),
				motion: motion.success ? motion.data : ("neutral" as const),
				...(emotion.success ? { emotion: emotion.data } : {}),
				...(tone.success ? { tone: tone.data } : {}),
			};
		},
		voiceSample: async (
			voice: {
				voice?: string;
				style?: string | null;
				speed?: number;
				pitchScale?: number;
				intonationScale?: number;
			},
			signal?: AbortSignal,
		) =>
			new Uint8Array(
				await (
					await transport.call("/api/voice/sample", {
						...json(voice),
						signal,
					})
				).arrayBuffer(),
			),
		/**
		 * Claims an automatic speech or notice for this screen before it is played. False when another
		 * screen plays sound, has claimed it already, or it is not Eumenes' speaker's to say.
		 */
		claimSpeech: async (screenId: string, sourceKey: string) => {
			try {
				await callJson(
					transport,
					speechClaimedSchema,
					"/api/voice/speech-claims",
					json({ screenId, sourceKey }),
				);
				return true;
			} catch (error) {
				if (error instanceof ApiError && error.status === 409) return false;
				throw error;
			}
		},
		voiceCancel: async (
			id: string,
			reason?: "interrupted" | "playback_failed",
		) =>
			callJson(
				transport,
				voiceTurnSchema,
				withQuery(`/api/voice/turns/${encodeURIComponent(id)}/cancel`, {
					reason,
				}),
				json({}),
			),
	};
}
export type VoiceDialogueClient = ReturnType<typeof voiceDialogueClient>;
