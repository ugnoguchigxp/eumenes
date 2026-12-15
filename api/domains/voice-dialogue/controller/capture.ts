import type { Hono } from "hono";
import type { VoiceDialogueService } from "..";
import { readBounded } from "../../../infrastructure/bounded-read";
import {
	parseJsonBody,
	parseQuery,
	queryInt,
} from "../../../infrastructure/http";
import { captureSchema } from "../contracts";

const blockQuery = captureSchema.extend({
	generation: queryInt.pipe(captureSchema.shape.generation),
	sequence: queryInt.pipe(captureSchema.shape.sequence),
	offset: queryInt,
});

export function registerCapture(app: Hono, service: VoiceDialogueService) {
	app.post("/api/voice/captures", async (c) => {
		const parsed = await parseJsonBody(c, captureSchema);
		if (!parsed.ok) return parsed.response;
		return c.json({ turn: await service.openCapture(parsed.data) }, 200);
	});
	app.post("/api/voice/captures/audio", async (c) => {
		const query = parseQuery(c, blockQuery);
		if (!query.ok) return query.response;
		if (c.req.header("content-type") !== "application/octet-stream")
			return c.json({ error: "audio_content_type_invalid" }, 415);
		let bytes: Uint8Array;
		try {
			bytes = await readBounded(c.req.raw.body, {
				limit: 65536,
				tooLarge: "audio_too_large",
				missing: "audio_empty",
				signal: c.req.raw.signal,
			});
		} catch (error) {
			if (error instanceof Error && error.message === "audio_too_large")
				return c.json({ error: "audio_too_large" }, 413);
			return c.json({ error: "audio_incomplete" }, 400);
		}
		service.appendCapture(query.data, query.data.offset, bytes);
		return c.body(null, 204);
	});
	app.post("/api/voice/captures/end", (c) => {
		const query = parseQuery(c, blockQuery);
		if (!query.ok) return query.response;
		service.appendCapture(query.data, query.data.offset, null);
		return c.body(null, 204);
	});
}
