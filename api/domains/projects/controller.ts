import type { Hono } from "hono";
import { z } from "zod";
import { parseJsonBody, parseQuery } from "../../infrastructure/http";
import { sseFrame, sseStream, SSE_HEADERS } from "../../infrastructure/sse";
import type { Projects } from ".";
import {
	conversationId,
	folderRegistration,
	intakeInput,
	projectScreenInput,
} from "./contracts";

const querySchema = z.object({ q: z.string().trim().max(120).optional() });
const outputQuery = z.object({
	epoch: z.uuid().optional(),
	sequence: z
		.string()
		.regex(/^\d{1,15}$/)
		.transform(Number)
		.optional(),
});
const moveInput = z.strictObject({
	conversationId,
	generation: z.number().int().nonnegative(),
});
const linkInput = z.strictObject({ makeDefault: z.boolean() });

/** The application resolves the authenticated local principal, never a caller-supplied owner. */
export function registerProjects(app: Hono, projects: Projects, owner: string) {
	app.use("/api/projects/*", async (c, next) => {
		c.header("Cache-Control", "no-store");
		await next();
	});
	app.get("/api/projects", (c) => {
		c.header("Cache-Control", "no-store");
		const input = parseQuery(c, querySchema);
		if (!input.ok) return input.response;
		return c.json(projects.workspace(owner, input.data.q));
	});
	app.get("/api/projects/change-control", (c) =>
		c.json({ stopped: projects.changes.stopped() }),
	);
	app.put("/api/projects/change-control", async (c) => {
		const parsed = await parseJsonBody(
			c,
			z.strictObject({ stopped: z.boolean() }),
		);
		if (!parsed.ok) return parsed.response;
		await projects.changes.set(parsed.data.stopped);
		return c.json({ stopped: projects.changes.stopped() });
	});
	app.get("/api/projects/consultations/:conversationId", (c) =>
		c.json(
			projects.consultations.threads(owner, c.req.param("conversationId")),
		),
	);
	app.post(
		"/api/projects/consultations/:conversationId/:id/discard",
		async (c) => {
			const parsed = await parseJsonBody(
				c,
				z.strictObject({ revision: z.int().positive() }),
			);
			if (!parsed.ok) return parsed.response;
			await projects.consultations.discard(
				owner,
				c.req.param("conversationId"),
				c.req.param("id"),
				parsed.data.revision,
			);
			return c.json({ ok: true });
		},
	);
	app.post("/api/projects/screen", async (c) => {
		const input = await parseJsonBody(c, projectScreenInput);
		if (!input.ok) return input.response;
		return c.json(projects.screens.issue(owner, input.data));
	});
	app.post("/api/projects/folders", async (c) => {
		const input = await parseJsonBody(c, folderRegistration);
		if (!input.ok) return input.response;
		return c.json(await projects.folders.register(owner, input.data), 201);
	});
	app.post("/api/projects/folders/browse", async (c) =>
		c.json(await projects.folders.browse(c.req.raw.signal)),
	);
	app.delete("/api/projects/folders/:folderId", async (c) => {
		await projects.folders.retire(
			owner,
			c.req.param("folderId"),
			new Date().toISOString(),
		);
		return c.body(null, 204);
	});
	app.put("/api/projects/:id/folders/:folderId", async (c) => {
		const input = await parseJsonBody(c, linkInput);
		if (!input.ok) return input.response;
		const { id, folderId } = c.req.param();
		await projects.folders.set(owner, id, folderId, input.data.makeDefault);
		return c.body(null, 204);
	});
	app.delete("/api/projects/:id/folders/:folderId", async (c) => {
		const { id, folderId } = c.req.param();
		await projects.folders.unlink(owner, id, folderId);
		return c.body(null, 204);
	});
	app.get("/api/projects/:id", (c) =>
		c.json(projects.detail(owner, c.req.param("id"))),
	);
	app.get("/api/projects/conversation/:id", (c) =>
		c.json(projects.conversation(owner, c.req.param("id"))),
	);
	app.get("/api/projects/:id/executions/:executionId/events", (c) => {
		const input = parseQuery(c, outputQuery, { code: "invalid_project_input" });
		if (!input.ok) return input.response;
		const { epoch, sequence } = input.data;
		const { id, executionId } = c.req.param();
		if (!projects.canReadOutput(owner, id, executionId))
			return c.json({ error: "project_not_found" }, 404);
		return c.body(
			sseStream({
				signal: c.req.raw.signal,
				highWaterMark: 8,
				lagging: "disconnect",
				open: (sink) =>
					projects.subscribeOutput(
						owner,
						id,
						executionId,
						epoch === undefined ? null : { epoch, sequence: sequence ?? 0 },
						(value) => {
							const frame = sseFrame({ data: JSON.stringify(value) });
							if (value.type === "ended") sink.end(frame);
							else sink.send(frame);
						},
					),
			}),
			200,
			SSE_HEADERS,
		);
	});
	app.post("/api/projects/intake", async (c) => {
		const parsed = await parseJsonBody(c, intakeInput, {
			code: "invalid_project_input",
		});
		if (!parsed.ok) return parsed.response;
		const input = parsed.data;
		await projects.stage(owner, input);
		const message = await projects.settleProject(owner, input.requestId, {
			folderId: input.folderId,
		});
		return c.json(message, 201);
	});
	app.post("/api/projects/:id/requests/:requestId/plan", async (c) =>
		c.json(
			await projects.plan(
				owner,
				c.req.param("id"),
				c.req.param("requestId"),
				AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(120_000)]),
			),
		),
	);
	app.post("/api/projects/:id/requests/:requestId/contact", async (c) => {
		const parsed = await parseJsonBody(c, moveInput, {
			code: "invalid_project_input",
		});
		if (!parsed.ok) return parsed.response;
		return c.json(
			await projects.moveContact(
				owner,
				c.req.param("id"),
				c.req.param("requestId"),
				parsed.data.conversationId,
				parsed.data.generation,
			),
		);
	});
	app.delete("/api/projects/:id", async (c) => {
		await projects.forget(owner, c.req.param("id"));
		return c.body(null, 204);
	});
	app.post("/api/projects/:id/requests/:requestId/withdraw", async (c) => {
		await projects.withdraw(owner, c.req.param("id"), c.req.param("requestId"));
		return c.body(null, 204);
	});
	app.delete("/api/projects/:id/sources/:sourceId", async (c) => {
		await projects.forgetSource(
			owner,
			c.req.param("id"),
			c.req.param("sourceId"),
		);
		return c.body(null, 204);
	});
}
