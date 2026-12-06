import type { Hono } from "hono";
import { z } from "zod";
import { parseQuery } from "../../../infrastructure/http";
import type { ImageVectorizationService } from "../service";

const scopeQuery = z.object({
	conversationId: z.string().min(1).max(160).default("main"),
});
const workspaceQuery = scopeQuery.extend({ focus: z.uuid().optional() });
export function registerImageVectorization(
	app: Hono,
	service: Pick<ImageVectorizationService<unknown>, "workspace" | "content">,
) {
	app.get("/api/image-vectorizations", async (c) => {
		const query = parseQuery(c, workspaceQuery);
		if (!query.ok) return query.response;
		const { conversationId, focus } = query.data;
		return c.json(await service.workspace(conversationId, focus), 200, {
			"Cache-Control": "no-store",
		});
	});
	app.get("/api/image-vectorizations/:id/:file", (c) => {
		const id = z.uuid().safeParse(c.req.param("id"));
		const file = z.enum(["source", "svg"]).safeParse(c.req.param("file"));
		if (!id.success || !file.success)
			return c.json({ error: "vectorization_not_found" }, 404);
		const query = parseQuery(c, scopeQuery);
		if (!query.ok) return query.response;
		const { conversationId } = query.data;
		const source = file.data === "source";
		const value = service.content(conversationId, id.data, source);
		return new Response(new Uint8Array(value.bytes), {
			headers: {
				"Content-Type": source ? value.mime : "image/svg+xml; charset=utf-8",
				"Content-Disposition": `${source ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(value.name).replace(/'/g, "%27")}`,
				"Content-Security-Policy": "sandbox; default-src 'none'",
				"X-Content-Type-Options": "nosniff",
				"Cache-Control": "no-store",
			},
		});
	});
}
