import type { Hono } from "hono";
import type { VoiceDialogueService } from "..";
import { parseJsonBody } from "../../../infrastructure/http";
import { sseStream, sseFrame, SSE_HEADERS } from "../../../infrastructure/sse";
import {
	speechPcmAccept,
	runSpeechInputSchema,
	runSpeechPlayedSchema,
} from "../contracts";

export function registerRunSpeech(app: Hono, service: VoiceDialogueService) {
	app.post("/api/voice/runs/:id/speech", async (c) => {
		const parsed = await parseJsonBody(c, runSpeechInputSchema);
		if (!parsed.ok) return parsed.response;
		const pcm = c.req.header("accept") === speechPcmAccept;
		const session = service.openRunSpeech(
			c.req.param("id"),
			parsed.data.screenId,
			c.req.raw.signal,
			pcm,
		);
		return c.body(
			sseStream({
				signal: c.req.raw.signal,
				highWaterMark: pcm ? 256 : 8,
				lagging: "disconnect",
				open: (sink) =>
					session.connect(
						(event) => sink.send(sseFrame({ data: JSON.stringify(event) })),
						() => sink.end(),
						(value) =>
							sink.send(
								sseFrame({ event: "pcm", data: JSON.stringify(value) }),
							),
					),
			}),
			200,
			SSE_HEADERS,
		);
	});
	app.post("/api/voice/runs/:id/speech/:sessionId/played", async (c) => {
		const parsed = await parseJsonBody(c, runSpeechPlayedSchema);
		if (!parsed.ok) return parsed.response;
		await service.runSpeechPlayed(
			c.req.param("id"),
			c.req.param("sessionId"),
			parsed.data,
		);
		return c.json({ ok: true });
	});
}
