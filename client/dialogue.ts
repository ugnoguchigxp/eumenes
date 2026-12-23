import { z } from "zod";
import {
	projectOutcomeFields,
	contextCaptureSchema,
	debugDiagnosticDetailSchema,
	debugDiagnosticsSchema,
	errorReportSchema,
	runContextSchema,
	runSchema,
	specialistSessionResponseSchema,
	type Resubmit,
	type AttachmentPreflight,
	type ScreenReport,
	reportStatusSchema,
	type ReportReceipt,
	initiativeStateSchema,
	initiativeOutcomeSchema,
	type InitiativeOperation,
	type SpecialistCommand,
	type SpecialistCommandKind,
	type SpecialistRetarget,
} from "../api/domains/dialogue/contracts";
import { projectPreparationProgress } from "../api/domains/projects/contracts";
import { dialogueRunClient } from "./dialogue-run";
import { callJson, json, type Transport } from "./transport";
import { watchRun } from "./run-stream";
export function dialogueClient(transport: Transport) {
	const { submit, run, cancel } = dialogueRunClient(transport);
	return {
		identity: transport.identity,
		cancelProjectIntake: (id: string, withdrawConversationId?: string) =>
			callJson(
				transport,
				runSchema,
				`/api/projects/intake/${encodeURIComponent(id)}/cancel`,
				withdrawConversationId
					? json({ withdrawConversationId })
					: { method: "POST" },
			),
		projectIntake: (id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				z.object({
					...projectOutcomeFields,
					runId: z.string().nullable(),
					conversationId: z.string(),
					status: z.string(),
					planId: z.uuid().nullable(),
					progress: projectPreparationProgress.optional(),
					progressText: z.string().optional(),
				}),
				`/api/projects/intake/${encodeURIComponent(id)}`,
				{ signal },
			),
		preflightAttachment: (input: AttachmentPreflight, signal?: AbortSignal) =>
			callJson(
				transport,
				z.object({ allowed: z.boolean() }),
				"/api/projects/attachments/preflight",
				{ ...json(input), signal },
			),
		debugDiagnostics: (id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				debugDiagnosticsSchema,
				`/api/conversations/${encodeURIComponent(id)}/debug-diagnostics`,
				{ signal },
			),
		debugDiagnosticDetail: (
			id: string,
			diagnosticId: string,
			signal?: AbortSignal,
		) =>
			callJson(
				transport,
				debugDiagnosticDetailSchema,
				`/api/conversations/${encodeURIComponent(id)}/debug-diagnostics/${encodeURIComponent(diagnosticId)}`,
				{ signal },
			),
		watchRun: (
			id: string,
			signal: AbortSignal,
			onProgress: Parameters<typeof watchRun>[3],
		) => watchRun(transport, id, signal, onProgress),
		runs: async (id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				runSchema.array(),
				`/api/conversations/${encodeURIComponent(id)}/runs`,
				{ signal },
			),
		submit,
		run,
		runContext: (id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				runContextSchema,
				`/api/runs/${encodeURIComponent(id)}/context`,
				{ signal },
			),
		contextCapture: (runId: string, id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				contextCaptureSchema,
				`/api/runs/${encodeURIComponent(runId)}/context/${encodeURIComponent(id)}`,
				{ signal },
			),
		/** The diagnostic text of a failed run; 404 when it is unknown, 409 when the run did not fail. */
		runErrorReport: async (id: string, signal?: AbortSignal) =>
			callJson(
				transport,
				errorReportSchema,
				`/api/runs/${encodeURIComponent(id)}/error-report`,
				{ signal },
			),
		/** The conversation's live specialist session, or null. */
		specialistSession: async (conversationId: string, signal?: AbortSignal) =>
			callJson(
				transport,
				specialistSessionResponseSchema,
				`/api/conversations/${encodeURIComponent(conversationId)}/specialist`,
				{ signal },
			),
		/** return / resume / discard / close; a repeated requestId returns the first result. */
		specialistCommand: async (
			sessionId: string,
			kind: SpecialistCommandKind,
			body: SpecialistCommand,
		) =>
			callJson(
				transport,
				specialistSessionResponseSchema,
				`/api/specialist-sessions/${encodeURIComponent(sessionId)}/${kind}`,
				json(body),
			),
		/** Go on with another saved item; a repeated requestId returns the first result. */
		specialistRetarget: async (sessionId: string, body: SpecialistRetarget) =>
			callJson(
				transport,
				specialistSessionResponseSchema,
				`/api/specialist-sessions/${encodeURIComponent(sessionId)}/retarget`,
				json(body),
			),
		/** Stop the latest utterance, correct it and answer it again; refused with 409 once it was acted on. */
		resubmit: async (
			conversationId: string,
			messageId: string,
			input: Resubmit,
		) =>
			(
				await callJson(
					transport,
					z.object({ run: runSchema }),
					`/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/resubmit`,
					json(input),
				)
			).run,
		cancel,
		/** The conversation's next input starts with no earlier words; nothing is deleted. 409 while a run is active. */
		clearRecent: async (conversationId: string) =>
			callJson(
				transport,
				z.object({ ok: z.literal(true) }),
				`/api/conversations/${encodeURIComponent(conversationId)}/recent/clear`,
				json({}),
			),
		/** Tells the backend the screen the Web shows now (or that it closed it); kept in memory only. */
		readInitiativeControl: (
			context: { conversationId?: string; interestId?: string } = {},
		) =>
			callJson(
				transport,
				initiativeStateSchema,
				"/api/initiative/controls?" + new URLSearchParams(context),
			),
		setInitiativeControl: (op: InitiativeOperation) =>
			callJson(
				transport,
				initiativeOutcomeSchema,
				"/api/initiative/controls",
				json(op),
			),
		reportStatus: (
			conversationId: string,
			messageId: string,
			destination: string,
		) =>
			callJson(
				transport,
				reportStatusSchema.nullable(),
				`/api/conversations/${encodeURIComponent(conversationId)}/reports/${encodeURIComponent(messageId)}/${encodeURIComponent(destination)}`,
			),
		ackReport: (conversationId: string, input: ReportReceipt) =>
			callJson(
				transport,
				reportStatusSchema.nullable(),
				`/api/conversations/${encodeURIComponent(conversationId)}/reports`,
				json(input),
			),
		reportScreen: async (
			conversationId: string,
			report: ScreenReport,
			signal?: AbortSignal,
		) =>
			callJson(
				transport,
				z.object({ accepted: z.boolean() }),
				`/api/conversations/${encodeURIComponent(conversationId)}/screen`,
				{ ...json(report, "PUT"), ...(signal ? { signal } : {}) },
			),
	};
}
export type DialogueClient = ReturnType<typeof dialogueClient>;
