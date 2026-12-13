import type { Hono } from "hono";
import { z } from "zod";
import { parseQuery } from "../../../infrastructure/http";
import type { InferenceQueries } from "../service/management";
import type { ConnectionModelsService } from "../service/connection-models";
import { registerScreenPresence } from "./screen-presence";
const modelsQuery = z.object({ refresh: z.literal("1").optional() });
const voicesQuery = z.object({ language: z.enum(["ja", "en"]).optional() });
/** Credential and route failures of a model-list read; anything else is an upstream failure. */
const modelListStatus = (code: string) =>
	code === "cloud_credential_unavailable" ? 409 : 502;
export function registerInference(
	app: Hono,
	service: InferenceQueries,
	models?: ConnectionModelsService,
) {
	registerScreenPresence(app, service);
	app.get("/api/inference/image-input", async (c) =>
		c.json(
			await service.imageInput(
				AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(30_000)]),
			),
		),
	);
	if (models) registerConnectionModels(app, models);
	app.get("/api/inference/larm", (c) => c.json(service.inspect()));
	app.get("/api/inference/larm/profiles", async (c) =>
		c.json(
			await service.larmProfiles(
				AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(15_000)]),
			),
		),
	);
	app.get("/api/inference/voices", async (c) => {
		const query = parseQuery(c, voicesQuery, { code: "invalid_language" });
		if (!query.ok) return query.response;
		return c.json(
			await service.voices(
				AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(15_000)]),
				query.data.language,
			),
		);
	});
	app.get("/api/inference/last-accepted", (c) =>
		c.json(service.lastAccepted()),
	);
}

export function registerConnectionModels(
	app: Hono,
	models: ConnectionModelsService,
) {
	app.get("/api/inference/connections/:id/models", async (c) => {
		const query = parseQuery(c, modelsQuery, { code: "invalid_request" });
		if (!query.ok) return query.response;
		try {
			const result = await models.list(
				c.req.param("id"),
				AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(30_000)]),
				query.data.refresh === "1",
			);
			return result ? c.json(result) : c.json({ error: "not_found" }, 404);
		} catch (error) {
			const code =
				error instanceof Error && /^[a-z][a-z0-9_]{0,100}$/.test(error.message)
					? error.message
					: "cloud_agent_failed";
			return c.json({ error: code }, modelListStatus(code));
		}
	});
}
