import type { Context, Hono } from "hono";
import { z } from "zod";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import {
	exportMime,
	formaExportFormats,
	formaPreviewViews,
	type FormaExportFormat,
} from "../contracts";
import type { Parametric3dService } from "../service";

const formatParam = z.enum([...formaExportFormats, "png"]);
const viewParam = z.enum(formaPreviewViews);

function failure(c: Context, e: unknown) {
	const code = e instanceof Error ? e.message : "";
	if (code.startsWith("forma_export_failed"))
		return c.json({ error: "forma_export_failed" }, 502);
	if (code === "forma_export_too_large") return c.json({ error: code }, 413);
	if (code === "forma_unavailable") return c.json({ error: code }, 503);
	return c.json({ error: "parametric3d_failed" }, 502);
}
const id = (c: Context) => z.string().uuid().safeParse(c.req.param("id"));
const versionParam = z.coerce.number().int().min(1).max(1_000_000_000);

/**
 * Authenticated content delivery for the screen: the saved script is exported
 * on demand by the Forma CLI, so no mesh file is ever stored.
 */
export function registerParametric3d(
	app: Hono,
	deps: { store: SqliteStore; service: Parametric3dService },
) {
	const content = (kind: "projects" | "works") => async (c: Context) => {
		const parsed = id(c);
		const format = formatParam.safeParse(c.req.query("format") ?? "glb");
		const view = viewParam.safeParse(c.req.query("view") ?? "quad");
		const rawVersion = c.req.query("version");
		// A saved version of a project; omitted: the latest save.
		const version =
			rawVersion === undefined ? undefined : versionParam.safeParse(rawVersion);
		if (
			!parsed.success ||
			!format.success ||
			!view.success ||
			(version && (!version.success || kind !== "projects"))
		)
			return c.json({ error: "invalid_parametric3d_request" }, 400);
		const script = deps.store.read((db) =>
			kind === "works"
				? deps.service.workInTransaction(db, parsed.data)?.script
				: version?.success
					? deps.service.versionInTransaction(db, parsed.data, version.data)
							?.script
					: deps.service.projectInTransaction(db, parsed.data)?.script,
		);
		if (!script) return c.json({ error: "parametric3d_not_found" }, 404);
		try {
			const bytes =
				format.data === "png"
					? await deps.service.executor.preview(script, view.data)
					: await deps.service.executor.export(
							script,
							format.data as FormaExportFormat,
						);
			return new Response(new Uint8Array(bytes), {
				headers: {
					"Content-Type": exportMime[format.data],
					"Cache-Control": "no-store",
					"Content-Disposition": `attachment; filename="model.${format.data}"`,
				},
			});
		} catch (e) {
			return failure(c, e);
		}
	};
	app.get("/api/parametric3d/projects/:id/content", content("projects"));
	app.get("/api/parametric3d/works/:id/content", content("works"));
}
