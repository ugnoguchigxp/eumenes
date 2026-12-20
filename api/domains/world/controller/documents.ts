import { readBounded } from "../../../infrastructure/bounded-read";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { parseJsonBody } from "../../../infrastructure/http";
import { worldMaintenanceInput } from "../service/maintenance";
import type { WorldDocuments } from "../service/documents";
import type { WorldDocumentScope } from "../contracts/documents";
import { z } from "zod";
import {
	consolidationIdentity,
	consolidationMode,
} from "../contracts/consolidation";

const bindConsolidation = z.strictObject({
	claim: z.strictObject({
		id: z.string().min(1).max(240),
		revision: z.number().int().positive(),
	}),
	identity: consolidationIdentity,
	anchor: z.strictObject({
		id: z.string().min(1).max(240),
		revision: z.string().min(1).max(100),
		digest: z.string().regex(/^[0-9a-f]{64}$/),
	}),
});

/** Authenticated owner API for importing documents; principal/Scope are bound by the host, never accepted from JSON. */
export function registerWorldDocuments(
	app: Hono,
	documents: WorldDocuments,
	scope: () => WorldDocumentScope,
) {
	app.use(
		"/api/world/maintenance/*",
		bodyLimit({
			maxSize: 1048576,
			onError: (c) => c.json({ error: "payload_too_large" }, 413),
		}),
	);
	app.get("/api/world/maintenance", (c) =>
		c.json(documents.maintenance.list(scope())),
	);
	app.get("/api/world/consolidation", (c) => {
		c.header("Cache-Control", "no-store");
		const { mode, items } = documents.consolidationStatus(scope());
		return c.json({
			mode,
			items: items.map(({ pair, left, right, representative, applied }) => ({
				id: pair.id,
				kind: pair.kind,
				left: left.id,
				right: right.id,
				representative: representative.id,
				applied,
			})),
		});
	});
	app.post("/api/world/consolidation/mode", async (c) => {
		const input = await parseJsonBody(
			c,
			z.strictObject({ mode: consolidationMode }),
			{ code: "invalid_consolidation_mode" },
		);
		return input.ok
			? c.json(await documents.setConsolidationMode(scope(), input.data.mode))
			: input.response;
	});
	app.post("/api/world/consolidation/identity", async (c) => {
		const input = await parseJsonBody(c, bindConsolidation, {
			code: "invalid_consolidation_identity",
		});
		if (!input.ok) return input.response;
		const { claim, identity, anchor } = input.data;
		return (await documents.bindConsolidationIdentity(
			scope(),
			claim,
			identity,
			{
				...anchor,
				namespace: "conversation",
				kind: "message",
				representation: "text",
			},
		))
			? c.json({ status: "bound" })
			: c.json({ error: "consolidation_conflict" }, 409);
	});
	app.get("/api/world/review-subjects", (c) =>
		c.json({
			items: documents.listReviewSubjects(
				scope(),
				c.req.query("search")?.trim().slice(0, 240),
			),
		}),
	);
	for (const action of ["preview", "apply"] as const)
		app.post(`/api/world/maintenance/${action}`, async (c) => {
			const parsed = await parseJsonBody(c, worldMaintenanceInput, {
				code: "invalid_maintenance_input",
			});
			if (!parsed.ok) return parsed.response;
			try {
				return c.json(
					await documents.maintenance[action](scope(), parsed.data),
				);
			} catch (error) {
				if (
					error instanceof Error &&
					["maintenance_conflict", "maintenance_incomplete"].includes(
						error.message,
					)
				)
					return c.json({ error: error.message }, 409);
				throw error;
			}
		});
	app.post("/api/world/documents", async (c) => {
		try {
			const bytes = await readBounded(c.req.raw.body, {
				limit: 1572864,
				tooLarge: "payload_too_large",
				missing: "invalid_input",
			});
			return c.json(
				await documents.import(
					scope(),
					JSON.parse(new TextDecoder().decode(bytes)),
				),
			);
		} catch (error) {
			const code = error instanceof Error ? error.message : "invalid_input";
			if (
				["invalid_input", "document_digest_mismatch"].includes(code) ||
				error instanceof SyntaxError ||
				(error instanceof Error && error.name === "ZodError")
			)
				return c.json({ error: "invalid_input" }, 400);
			throw error;
		}
	});
}
