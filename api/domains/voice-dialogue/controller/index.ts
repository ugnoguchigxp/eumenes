import { SSE_HEADERS } from "../../../infrastructure/sse";
import { readBounded } from "../../../infrastructure/bounded-read";
import type { Hono, Context } from "hono";
import type { VoiceDialogueService } from "..";
import { z } from "zod";
import {
	parseJsonBody,
	parseQuery,
	queryInt,
} from "../../../infrastructure/http";
import { toErrorCode } from "../../../infrastructure/error-code";
import { getLogger } from "../../../infrastructure/logger";
import { acceptedEmotion } from "../../delivery/contracts";
import { registerCapture } from "./capture";
import { registerRunSpeech } from "./run-speech";
import {
	replayInputSchema,
	sampleInputSchema,
	voiceStartSchema,
	chunkPlayedSchema,
	inputCommitSchema,
	speechClaimSchema,
	voiceResponseOwnerSchema,
	speechPcmAccept,
} from "../contracts";

const log = getLogger("voice");
const MAX_AUDIO_BYTES = 4_000_000;
const sessionStatusQuery = z.object({
	generation: z
		.string()
		.regex(/^\d{1,16}$/)
		.transform(Number)
		.pipe(voiceStartSchema.shape.generation),
});
const responseOwnerQuery = voiceResponseOwnerSchema.extend({
	generation: queryInt,
});
const chunkQuery = z
	.object({
		index: queryInt.default(0),
		screenId: z.uuid().optional(),
		sessionId: z.uuid().optional(),
		generation: queryInt.optional(),
		audioGeneration: queryInt.optional(),
	})
	.transform(({ index, ...fields }, ctx) => {
		if (Object.values(fields).every((field) => field === undefined))
			return { index };
		const owner = voiceResponseOwnerSchema
			.extend({ audioGeneration: z.number().int().nonnegative() })
			.safeParse(fields);
		if (owner.success) return { index, owner: owner.data };
		ctx.addIssue({ code: "custom", message: "invalid_voice_ids" });
		return z.NEVER;
	});
async function readAudio(body: ReadableStream<Uint8Array> | null) {
	const wav = await readBounded(body, {
		limit: MAX_AUDIO_BYTES,
		tooLarge: "audio_too_large",
		missing: "audio_empty",
	});
	if (wav.length < 44) throw new Error("audio_empty");
	if (
		String.fromCharCode(...wav.subarray(0, 4)) !== "RIFF" ||
		String.fromCharCode(...wav.subarray(8, 12)) !== "WAVE"
	)
		throw new Error("audio_invalid_wav");
	return wav;
}
export function registerVoiceDialogue(
	app: Hono,
	service: VoiceDialogueService,
) {
	app.use("/api/voice/*", async (c, next) => {
		if (
			!service.available() &&
			c.req.method === "POST" &&
			!c.req.path.endsWith("/stop") &&
			!c.req.path.endsWith("/cancel")
		)
			return c.json({ error: "live_legacy_voice_disabled" }, 409);
		await next();
	});
	registerRunSpeech(app, service);
	registerCapture(app, service);
	app.post("/api/voice/sessions", async (c) => {
		const parsed = await parseJsonBody(c, voiceStartSchema);
		if (!parsed.ok) return parsed.response;
		return c.json(
			service.start(
				parsed.data.sessionId,
				parsed.data.generation,
				parsed.data.screenId,
			),
			201,
		);
	});
	app.post("/api/voice/sessions/stop", async (c) => {
		const parsed = await parseJsonBody(c, voiceStartSchema);
		if (!parsed.ok) return parsed.response;
		await service.stop(parsed.data.sessionId, parsed.data.generation);
		return c.json({ stopped: true });
	});
	app.post("/api/voice/sessions/speech-started", async (c) => {
		const parsed = await parseJsonBody(c, voiceStartSchema);
		if (!parsed.ok) return parsed.response;
		const { sessionId, generation, screenId } = parsed.data;
		service.speechStarted(sessionId, generation, screenId);
		return c.body(null, 204);
	});
	app.get("/api/voice/sessions/:id", (c) => {
		const id = voiceStartSchema.shape.sessionId.safeParse(c.req.param("id"));
		if (!id.success) return c.json({ error: "invalid_voice_ids" }, 400);
		const query = parseQuery(c, sessionStatusQuery, {
			code: "invalid_voice_ids",
		});
		if (!query.ok) return query.response;
		c.header("Cache-Control", "no-store");
		return c.json({
			active: service.sessionActive(id.data, query.data.generation),
		});
	});
	const receive = async (c: Context) => {
		const sessionId = c.req.header("x-session-id") ?? "";
		const generation = Number(c.req.header("x-generation"));
		const sequence = Number(c.req.header("x-sequence"));
		const utteranceId = c.req.header("x-utterance-id") ?? "";
		if (
			!voiceStartSchema.safeParse({ sessionId, generation }).success ||
			!Number.isSafeInteger(sequence) ||
			sequence <= 0 ||
			!voiceStartSchema.shape.sessionId.safeParse(utteranceId).success
		)
			return c.json({ error: "invalid_voice_ids" }, 400);
		if (c.req.header("content-type") !== "audio/wav")
			return c.json({ error: "audio_content_type_invalid" }, 415);
		const length = Number(c.req.header("content-length") ?? 0);
		if (length > MAX_AUDIO_BYTES)
			return c.json({ error: "audio_too_large" }, 413);
		let wav: Uint8Array;
		try {
			wav = await readAudio(c.req.raw.body);
		} catch (error) {
			const code =
				error instanceof Error &&
				["audio_empty", "audio_too_large", "audio_invalid_wav"].includes(
					error.message,
				)
					? error.message
					: "audio_incomplete";
			return c.json({ error: code }, code === "audio_too_large" ? 413 : 400);
		}
		return c.json(
			await service.accept(sessionId, generation, sequence, utteranceId, wav),
			202,
		);
	};
	app.post("/api/voice/turns/:id/commit", async (c) => {
		const parsed = await parseJsonBody(c, inputCommitSchema);
		if (!parsed.ok) return parsed.response;
		// The browser's side of speech end → transcript on screen; the server's side is in the ASR logs.
		if (parsed.data.timing)
			log.debug("voice.input_timing", {
				utteranceId: c.req.param("id"),
				...parsed.data.timing,
			});
		return c.json(
			await service.commit(
				c.req.param("id"),
				parsed.data.revision,
				parsed.data.viewing,
				parsed.data.screenId,
				parsed.data.pcm,
				parsed.data.timing,
				parsed.data.attachmentIds,
			),
			202,
		);
	});
	app.post("/api/voice/speech-claims", async (c) => {
		const parsed = await parseJsonBody(c, speechClaimSchema);
		if (!parsed.ok) return parsed.response;
		service.claimSpeech(parsed.data.screenId, parsed.data.sourceKey);
		return c.json({ claimed: true });
	});
	app.post("/api/voice/replay/sentences", async (c) => {
		const parsed = await parseJsonBody(c, replayInputSchema);
		if (!parsed.ok) return parsed.response;
		return c.json({ sentences: service.replaySentences(parsed.data.text) });
	});
	app.post("/api/voice/replay/audio", async (c) => {
		const parsed = await parseJsonBody(c, replayInputSchema);
		if (!parsed.ok) return parsed.response;
		if (parsed.data.text.length > 400)
			return c.json({ error: "invalid_input" }, 400);
		try {
			const speech = await service.replaySpeech(
				parsed.data.text,
				AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(60_000)]),
				parsed.data.runId,
				parsed.data.messageId,
			);
			const avatar = speech.avatarDelivery;
			const emotion = avatar ? acceptedEmotion(avatar) : null;
			return c.body(new Uint8Array(speech.wav), 200, {
				"Content-Type": "audio/wav",
				"Cache-Control": "no-store",
				...(avatar ? { "X-Avatar-Motion": avatar.motion } : {}),
				...(emotion ? { "X-Avatar-Emotion": emotion } : {}),
				// The tone this clause was actually spoken in, for the screen's presentation.
				...(speech.delivery ? { "X-Speech-Tone": speech.delivery.tone } : {}),
			});
		} catch (error) {
			// The screen dropped the clause (stopped, interrupted, or moved on): a cancellation, not a TTS failure.
			if (c.req.raw.signal.aborted) {
				log.info("voice.replay_cancelled", {
					route: "/api/voice/replay/audio",
					reason: "cancelled",
				});
				// Nobody reads the answer; 499 is the usual "client closed request".
				return new Response(null, { status: 499 });
			}
			// Only machine-readable codes (e.g. larm_inference_401) reach the client.
			const code = toErrorCode(error, "replay_failed");
			log.error(
				"voice.replay_failed",
				{ route: "/api/voice/replay/audio", reason: code },
				error,
			);
			return c.json({ error: code.length <= 64 ? code : "replay_failed" }, 502);
		}
	});
	app.post("/api/voice/sample", async (c) => {
		const parsed = await parseJsonBody(c, sampleInputSchema);
		if (!parsed.ok) return parsed.response;
		try {
			const wav = await service.sampleAudio(
				parsed.data,
				AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(60_000)]),
			);
			return c.body(new Uint8Array(wav), 200, {
				"Content-Type": "audio/wav",
				"Cache-Control": "no-store",
			});
		} catch (error) {
			// Settings stopped the sample before it was ready: a cancellation, not a TTS failure.
			if (c.req.raw.signal.aborted) {
				log.info("voice.sample_cancelled", {
					route: "/api/voice/sample",
					reason: "cancelled",
				});
				return new Response(null, { status: 499 });
			}
			const code = toErrorCode(error, "sample_failed");
			log.error(
				"voice.sample_failed",
				{ route: "/api/voice/sample", reason: code },
				error,
			);
			return c.json({ error: code.length <= 64 ? code : "sample_failed" }, 502);
		}
	});
	app.post("/api/voice/turns", receive);
	app.get("/api/voice/turns/:id/input-events", (c) =>
		c.body(
			service.inputEvents(c.req.param("id"), c.req.raw.signal),
			200,
			SSE_HEADERS,
		),
	);
	app.get("/api/voice/turns/:id/response-events", (c) => {
		const query = parseQuery(c, responseOwnerQuery, {
			code: "invalid_voice_ids",
		});
		if (!query.ok) return query.response;
		return c.body(
			service.responseEvents(
				c.req.param("id"),
				query.data,
				c.req.raw.signal,
				c.req.header("accept") === speechPcmAccept,
			),
			200,
			SSE_HEADERS,
		);
	});
	app.get("/api/voice/turns/:id", (c) => {
		const turn = service.get(c.req.param("id"));
		return turn ? c.json(turn) : c.json({ error: "not_found" }, 404);
	});
	app.get("/api/voice/turns/:id/audio", (c) => {
		const query = parseQuery(c, chunkQuery, { code: "invalid_audio_index" });
		if (!query.ok) return query.response;
		const wav = service.takeAudio(
			c.req.param("id"),
			query.data.index,
			query.data.owner,
		);
		return wav
			? c.body(new Uint8Array(wav), 200, {
					"Content-Type": "audio/wav",
					"Cache-Control": "no-store",
				})
			: c.json({ error: "audio_unavailable" }, 404);
	});
	app.post("/api/voice/turns/:id/played", async (c) => {
		const query = parseQuery(c, chunkQuery, { code: "invalid_audio_index" });
		if (!query.ok) return query.response;
		const index = query.data.index;
		const parsed = await parseJsonBody(c, chunkPlayedSchema);
		if (!parsed.ok) return parsed.response;
		if (parsed.data.gapMs !== undefined)
			log.debug("voice.chunk_gap", {
				utteranceId: c.req.param("id"),
				chunkIndex: index,
				...parsed.data,
			});
		const turn = await service.played(
			c.req.param("id"),
			index,
			parsed.data.audible,
			query.data.owner,
			parsed.data,
		);
		return turn ? c.json(turn) : c.json({ error: "not_found" }, 404);
	});
	app.post("/api/voice/turns/:id/cancel", async (c) => {
		const reason = c.req.query("reason");
		const turn = await service.cancel(
			c.req.param("id"),
			reason === "interrupted" || reason === "playback_failed"
				? reason
				: undefined,
		);
		return turn ? c.json(turn) : c.json({ error: "not_found" }, 404);
	});
}
