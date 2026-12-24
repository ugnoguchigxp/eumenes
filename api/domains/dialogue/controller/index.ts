import { z } from "zod";
import type { Hono } from "hono";
import type { DialogueService } from "..";
import type { ConversationResourcesResponse } from "../../resources/contracts";
import {
	attachmentPreflightSchema,
	type AttachmentPreflight,
	publicSubmitSchema,
	reportReceiptSchema,
	initiativeControlSchema,
	resubmitSchema,
	screenReportSchema,
	specialistCommandKinds,
	specialistCommandSchema,
	specialistRetargetSchema,
	type RunProgress,
	type PublicSubmit,
	type Run,
} from "../contracts";
import { parseJsonBody } from "../../../infrastructure/http";
import { snapshotStream } from "../../../infrastructure/snapshot-stream";
import { SSE_HEADERS } from "../../../infrastructure/sse";
type RoutedIntake = {
	submit(
		input: PublicSubmit,
		ordinary: DialogueService["submit"],
	): Promise<Run>;
	get(id: string): Run | null;
	list(conversationId: string): Run[];
	subscribe?(id: string, listener: (p: RunProgress) => void): () => void;
	cancel?(id: string, withdrawConversationId?: string): Promise<Run | null>;
	intake?(id: string): {
		status: string;
		runId: string | null;
		conversationId: string;
		planId: string | null;
	} | null;
	preflight?(input: AttachmentPreflight): Promise<boolean>;
	resources?(conversationId: string): ConversationResourcesResponse;
};
export function registerDialogue(
	app: Hono,
	service: DialogueService,
	routed?: RoutedIntake,
	onUserInput?: () => void | (() => void),
) {
	async function duringIntake<T>(submit: () => Promise<T>) {
		const end = onUserInput?.();
		try {
			return await submit();
		} finally {
			end?.();
		}
	}
	app.get("/api/runs/:id/stream", (c) => {
		const id = c.req.param("id");
		const projected = routed?.get(id);
		if (projected)
			return c.body(
				snapshotStream<RunProgress>(
					(listener) => {
						if (routed?.subscribe) return routed.subscribe(id, listener);
						listener({ runId: id, status: projected.status, text: "" });
						return () => {};
					},
					(value) => !["queued", "running"].includes(value.status),
					c.req.raw.signal,
				),
				200,
				SSE_HEADERS,
			);
		if (!service.get(id)) return c.json({ error: "not_found" }, 404);
		return c.body(
			snapshotStream<RunProgress>(
				(listener) => service.subscribeProgress(id, listener),
				(value) => !["queued", "running"].includes(value.status),
				c.req.raw.signal,
			),
			200,
			SSE_HEADERS,
		);
	});
	app.get("/api/initiative/controls", (c) => {
		c.header("Cache-Control", "no-store");
		return c.json(
			service.readInitiativeControl({
				conversationId: c.req.query("conversationId"),
				interestId: c.req.query("interestId"),
			}),
		);
	});
	app.post("/api/initiative/controls", async (c) => {
		const input = await parseJsonBody(c, initiativeControlSchema);
		if (!input.ok) return input.response;
		return c.json(await service.setInitiativeControl(input.data));
	});
	app.get("/api/conversations/:id/reports/:messageId/:destination", (c) => {
		c.header("Cache-Control", "no-store");
		const { id, messageId, destination } = c.req.param();
		const status = service.reportStatus(id, messageId, destination);
		return c.json(status);
	});
	app.post("/api/conversations/:id/reports", async (c) => {
		const input = await parseJsonBody(c, reportReceiptSchema);
		if (!input.ok) return input.response;
		return c.json(await service.ackReport(c.req.param("id"), input.data));
	});
	app.get("/api/conversations/:id/debug-diagnostics", (c) => {
		const result = service.debugDiagnostics?.list(c.req.param("id"));
		c.header("Cache-Control", "no-store");
		return result ? c.json(result) : c.json({ error: "not_found" }, 404);
	});
	app.get("/api/conversations/:id/debug-diagnostics/:diagnosticId", (c) => {
		const result = service.debugDiagnostics?.detail(
			c.req.param("id"),
			c.req.param("diagnosticId"),
		);
		c.header("Cache-Control", "no-store");
		return result ? c.json(result) : c.json({ error: "not_found" }, 404);
	});
	app.get("/api/conversations/:id/runs", (c) => {
		const id = c.req.param("id");
		const runs = [...service.list(id), ...(routed?.list(id) ?? [])];
		return c.json(runs.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
	});
	app.get("/api/conversations/:id/resources", (c) => {
		const id = c.req.param("id");
		const saved = service.conversationResources(id);
		const projected = routed?.resources?.(id);
		c.header("Cache-Control", "no-store");
		return c.json(
			projected
				? {
						resources: [...saved.resources, ...projected.resources],
						messages: [...saved.messages, ...projected.messages],
					}
				: saved,
		);
	});
	// The screen the Web shows now: sent when it changes and every 30 seconds while shown (memory only).
	app.put("/api/conversations/:id/screen", async (c) => {
		const id = c.req.param("id");
		if (id.length > 120) return c.json({ error: "invalid_conversation" }, 400);
		const parsed = await parseJsonBody(c, screenReportSchema);
		if (!parsed.ok) return parsed.response;
		return c.json({ accepted: service.reportScreen(id, parsed.data) });
	});
	app.post("/api/conversations/:id/recent/clear", async (c) => {
		if (!(await service.clearRecent(c.req.param("id"))))
			return c.json({ error: "conversation_busy" }, 409);
		return c.json({ ok: true });
	});
	app.get("/api/projects/intake/:id", (c) => {
		c.header("Cache-Control", "no-store");
		const receipt = routed?.intake?.(c.req.param("id"));
		return receipt ? c.json(receipt) : c.json({ error: "not_found" }, 404);
	});
	app.post("/api/projects/intake/:id/cancel", async (c) => {
		const id = c.req.param("id");
		let withdraw: string | undefined;
		if (
			c.req.raw.body !== null &&
			c.req.header("Content-Type")?.includes("application/json") &&
			c.req.header("Content-Length") !== "0"
		) {
			const parsed = await parseJsonBody(
				c,
				z.strictObject({
					withdrawConversationId: publicSubmitSchema.shape.conversationId,
				}),
			);
			if (!parsed.ok) return parsed.response;
			withdraw = parsed.data.withdrawConversationId;
			if (!z.uuid().safeParse(id).success || service.hasRequest(id))
				return c.json({ error: "request_conflict" }, 409);
		}
		const result = await routed?.cancel?.(id, withdraw);
		return result ? c.json(result) : c.json({ error: "not_found" }, 404);
	});
	app.post("/api/projects/attachments/preflight", async (c) => {
		const input = await parseJsonBody(c, attachmentPreflightSchema);
		if (!input.ok) return input.response;
		return c.json({ allowed: (await routed?.preflight?.(input.data)) ?? true });
	});
	app.post("/api/runs", async (c) => {
		const parsed = await parseJsonBody(c, publicSubmitSchema);
		if (!parsed.ok) return parsed.response;
		// Yield background deliberation before intake waits for a writer, a turn or an inference slot.
		// A specialist turn still holds the work: the screen sends again when it is free.
		return c.json(
			await duringIntake(() =>
				routed
					? routed.submit(parsed.data, service.submit)
					: service.submit(parsed.data),
			),
			202,
		);
	});
	app.post(
		"/api/conversations/:conversationId/messages/:messageId/resubmit",
		async (c) => {
			const parsed = await parseJsonBody(c, resubmitSchema);
			if (!parsed.ok) return parsed.response;
			const result = await duringIntake(() =>
				service.resubmit(
					c.req.param("conversationId"),
					c.req.param("messageId"),
					parsed.data,
				),
			);
			if (result.ok) return c.json({ run: result.run });
			return c.json(
				{ error: result.code },
				result.code === "not_found"
					? 404
					: result.code === "empty_text"
						? 400
						: 409,
			);
		},
	);
	app.get("/api/conversations/:id/specialist", (c) =>
		c.json({ session: service.specialistSession(c.req.param("id")) }),
	);
	app.get("/api/specialist-sessions/:id/collaboration-state", (c) =>
		c.json({ state: service.specialistCollaborationState(c.req.param("id")) }),
	);
	for (const kind of specialistCommandKinds)
		app.post(`/api/specialist-sessions/:id/${kind}`, async (c) => {
			const parsed = await parseJsonBody(c, specialistCommandSchema);
			if (!parsed.ok) return parsed.response;
			return c.json(
				await service.specialistCommand(c.req.param("id"), kind, parsed.data),
			);
		});
	app.post("/api/specialist-sessions/:id/retarget", async (c) => {
		const parsed = await parseJsonBody(c, specialistRetargetSchema);
		if (!parsed.ok) return parsed.response;
		return c.json(
			await service.specialistRetarget(c.req.param("id"), parsed.data),
		);
	});
	app.get("/api/runs/:id", (c) => {
		const run =
			routed?.get(c.req.param("id")) ?? service.get(c.req.param("id"));
		return run ? c.json(run) : c.json({ error: "not_found" }, 404);
	});
	app.get("/api/runs/:id/context", (c) => {
		c.header("Cache-Control", "no-store");
		const result = service.contextInputs?.list(c.req.param("id"));
		return result ? c.json(result) : c.json({ error: "not_found" }, 404);
	});
	app.get("/api/runs/:id/context/:captureId", (c) => {
		c.header("Cache-Control", "no-store");
		const result = service.contextInputs?.detail(
			c.req.param("id"),
			c.req.param("captureId"),
		);
		return result ? c.json(result) : c.json({ error: "not_found" }, 404);
	});
	app.get("/api/runs/:id/error-report", async (c) => {
		const report = await service.errorReport(c.req.param("id"));
		if (report.ok) return c.json({ runId: report.runId, text: report.text });
		return report.reason === "not_found"
			? c.json({ error: "not_found" }, 404)
			: c.json({ error: "error_report_not_applicable" }, 409);
	});
	app.post("/api/runs/:id/cancel", async (c) => {
		const run =
			(await routed?.cancel?.(c.req.param("id"))) ??
			(await service.cancel(c.req.param("id")));
		return run ? c.json(run) : c.json({ error: "not_found" }, 404);
	});
}
