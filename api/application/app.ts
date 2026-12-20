import { getLogger, withLogContext } from "../infrastructure/logger";
import { limitConcurrency } from "../infrastructure/concurrency";
import { Hono, type Context } from "hono";
import { statusForError } from "./error-status";
import { createHash, timingSafeEqual } from "node:crypto";
import type { AppModule } from "./app-modules";
const digest = (value: string) => createHash("sha256").update(value).digest();
const safeEqual = (a: string, b: string) =>
	timingSafeEqual(digest(a), digest(b));
const maxJsonBytes = 1024 * 1024;
/** Writes sent per keystroke, pane resize or voice stream; logged like reads so they do not flood the log. */
const quietWriteRoutes = new Set([
	"/api/agency/conversations/:id/attention",
	"/api/inference/screen/:id",
	"/api/terminals/:id/input",
	"/api/terminals/:id/resize",
	"/api/live/sessions/:id/audio",
	"/api/voice/sessions",
	"/api/voice/sessions/stop",
	"/api/voice/sessions/speech-started",
	"/api/voice/captures",
	"/api/voice/captures/audio",
	"/api/voice/captures/end",
	"/api/voice/turns",
	"/api/voice/turns/:id/commit",
	"/api/voice/turns/:id/cancel",
	"/api/voice/turns/:id/played",
	"/api/voice/runs/:id/speech",
	"/api/voice/runs/:id/speech/:sessionId/played",
	"/api/voice/speech-claims",
	"/api/voice/replay/audio",
	"/api/voice/replay/sentences",
]);
/**
 * Routes that read their body through their own bounded streaming reader
 * (`readBounded`, with route-specific caps). The global Content-Length cap must not pre-empt them.
 * Exact path match only; never a prefix.
 */
const streamBoundedRoutes = new Set([
	"/api/markdown/inputs",
	"/api/object-recognition",
	"/api/ocr",
	"/api/voice/turns",
	"/api/service-tests/uploads",
	"/api/images/imports",
]);

export type AppOptions = {
	token: string;
	origin: string;
	/** Route groups, mounted in order after the shared middleware. */
	modules: readonly AppModule[];
};

const log = getLogger("http");
/** The one answer to a thrown error: its code with the status the error table gives it, 500 without details. */
export function answerError(error: Error, c: Context) {
	const message = error instanceof Error ? error.message : "internal_error";
	const status = statusForError(message);
	// Internal failures never leak details to the client.
	if (status === 500) {
		log.error("http.failed", { reason: "internal_error", status }, error);
		return c.json({ error: "internal_error" }, 500);
	}
	log.warn("http.rejected", { reason: message, status });
	return c.json({ error: message }, status);
}
/** The headers every API answer carries; the starting answer has no route to add them through. */
const securityHeaders = {
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "no-referrer",
	"X-Frame-Options": "DENY",
	"Content-Security-Policy":
		"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

/**
 * What the server answers while its services start (spec server-listen-first-startup 2026-11-07 §4): an authorized
 * `GET /api/status` says it is starting, everything else is 503 `server_starting`. It processes no request, reads
 * nothing and logs nothing; `createApp` replaces it once recovery and start are done.
 */
export function createStartingFetch(token: string, origin: string) {
	const expected = `Bearer ${token}`;
	return (request: Request): Response => {
		const requestOrigin = request.headers.get("origin");
		if (
			request.method === "GET" &&
			new URL(request.url).pathname === "/api/status" &&
			// The real API refuses a foreign origin; the starting answer gives it nothing either.
			(requestOrigin === null || requestOrigin === origin) &&
			safeEqual(request.headers.get("authorization") ?? "", expected)
		)
			return Response.json(
				{ service: "eumenes", phase: "starting" },
				{ headers: { ...securityHeaders, "Cache-Control": "no-store" } },
			);
		return Response.json(
			{ error: "server_starting" },
			{
				status: 503,
				headers: {
					...securityHeaders,
					"Cache-Control": "no-store",
					"Retry-After": "1",
				},
			},
		);
	};
}

export function createApp(options: AppOptions) {
	const app = new Hono();
	app.use("*", async (c, next) => {
		await next();
		for (const [name, value] of Object.entries(securityHeaders)) {
			// A route may supply an additional restriction, such as sandbox for downloadable documents.
			c.header(name, value, { append: name === "Content-Security-Policy" });
		}
	});
	app.use("/api/*", async (c, next) => {
		const requestId = crypto.randomUUID();
		const started = performance.now();
		c.header("X-Request-Id", requestId);
		return withLogContext({ httpRequestId: requestId }, async () => {
			log.debug("http.started", { method: c.req.method });
			await next();
			const fields = {
				method: c.req.method,
				route: c.req.routePath,
				status: c.res.status,
				durationMs: Math.round(performance.now() - started),
			};
			if (c.res.status >= 500) log.error("http.completed", fields);
			else if (c.res.status >= 400) log.warn("http.completed", fields);
			else if (c.req.method === "GET" || quietWriteRoutes.has(c.req.routePath))
				log.debug("http.completed", fields);
			else log.info("http.completed", fields);
		});
	});
	app.use("/api/*", async (c, next) => {
		const origin = c.req.header("origin");
		if (origin && origin !== options.origin)
			return c.json({ error: "origin_forbidden" }, 403);
		if (origin) {
			c.header("Access-Control-Allow-Origin", origin);
			c.header("Vary", "Origin");
			c.header("Access-Control-Expose-Headers", "X-Request-Id");
			c.header(
				"Access-Control-Allow-Headers",
				"Authorization, Content-Type, Idempotency-Key, Last-Event-ID, X-Session-Id, X-Generation, X-Sequence, X-Utterance-Id",
			);
			c.header(
				"Access-Control-Allow-Methods",
				"GET, POST, PUT, PATCH, DELETE, OPTIONS",
			);
		}
		if (c.req.method === "OPTIONS") return c.body(null, 204);
		if (
			!safeEqual(c.req.header("authorization") ?? "", `Bearer ${options.token}`)
		)
			return c.json({ error: "unauthorized" }, 401);
		if (
			c.req.header("content-length") !== undefined &&
			c.req.header("transfer-encoding") !== undefined
		)
			return c.json({ error: "invalid_framing" }, 400);
		if (
			c.req.method !== "GET" &&
			c.req.method !== "HEAD" &&
			!streamBoundedRoutes.has(c.req.path) &&
			!(
				c.req.method === "POST" &&
				// Uploads read their own bounded body (an image attachment, a shared file).
				/^\/api\/conversations\/[^/]+\/(attachments|scratch)$/.test(c.req.path)
			) &&
			!(
				c.req.method === "PUT" &&
				/^\/api\/excalidraw\/sessions\/[a-f0-9-]{36}\/document$/.test(
					c.req.path,
				)
			)
		) {
			const length = c.req.header("content-length");
			if (length === undefined) {
				if (c.req.header("transfer-encoding"))
					return c.json({ error: "length_required" }, 411);
			} else if (!(Number(length) <= maxJsonBytes))
				return c.json({ error: "payload_too_large" }, 413);
		}
		await next();
	});
	// Cost guards for endpoints that fan out to providers; never for long-lived streams.
	app.on("POST", "/api/service-tests/uploads", limitConcurrency(2));
	app.on(
		"POST",
		["/api/voice/replay/audio", "/api/voice/sample"],
		limitConcurrency(2),
	);
	for (const module of options.modules) module.mount(app);
	app.onError(answerError);
	return app;
}
