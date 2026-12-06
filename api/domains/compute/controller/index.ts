import type { Context, Hono } from "hono";
import { z } from "zod";
import type { ComputeHistory } from "../service";
import { errorStatus } from "../contracts";

/** A code with a status of its own reaches the application's error handler; anything else is unavailable. */
function failed(c: Context, e: unknown) {
	if (e instanceof z.ZodError || e instanceof SyntaxError)
		return c.json({ error: "invalid_request" }, 400);
	if (e instanceof Error && Object.hasOwn(errorStatus, e.message)) throw e;
	return c.json({ error: "compute_service_unavailable" }, 503);
}
/** Authentication and Origin checks are the application's existing middleware. */
export function registerCompute(
	app: Hono,
	service: ComputeHistory,
	owner: string,
) {
	app.get("/api/compute/jobs", (c) =>
		c.json({ jobs: service.list(owner) }, 200, { "Cache-Control": "no-store" }),
	);
	app.get("/api/compute/jobs/:id", (c) => {
		try {
			return c.json(
				service.get(owner, z.uuid().parse(c.req.param("id"))),
				200,
				{ "Cache-Control": "no-store" },
			);
		} catch (e) {
			return failed(c, e);
		}
	});
	app.get("/api/compute/jobs/:id/artifacts/:artifactId", (c) => {
		try {
			const a = service.artifact(
				owner,
				z.uuid().parse(c.req.param("id")),
				z.uuid().parse(c.req.param("artifactId")),
			);
			return new Response(new Uint8Array(a.content), {
				headers: {
					"Content-Type": a.mime,
					"Content-Length": String(a.content.byteLength),
					"Cache-Control": "no-store",
					"X-Content-Type-Options": "nosniff",
					"Content-Security-Policy": "sandbox; default-src 'none'",
					"Content-Disposition": `${a.mime === "image/png" ? "inline" : "attachment"}; filename="artifact"; filename*=UTF-8''${encodeURIComponent(a.name).replace(/'/g, "%27")}`,
				},
			});
		} catch (e) {
			return failed(c, e);
		}
	});
}
