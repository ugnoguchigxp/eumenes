import { z } from "zod";
import {
	claudeCodeHandoff,
	claudeCodeRequest,
} from "../../domains/capabilities/contracts";
import type { TerminalsService } from "../../domains/terminals";
import type { RequestState } from "../../domains/terminals/contracts";
import type { AdapterResult, DomainAdapter } from "../../domains/tool-runtime";
import { sha256Hex } from "../../infrastructure/digest";

export const TERMINALS_ADAPTER_REF = "adapter:terminals@1";
const SESSIONS = "query:terminals.sessions@1";
const REQUEST = "claude-code.request";
const HANDOFF = "claude-code.handoff";
const RECEIPT = "domain:claude-code.receipt@1";
/** The project a conversation's direct request works in (the registry holds one for now). */
const DEFAULT_PROJECT = "eumenes";

/**
 * What was handed over, fixed when the request was saved: the receipt's digest is recorded with
 * the operation, so it carries nothing that changes while the work goes on (that is the request
 * row's state, read from the table).
 */
const claudeCodeReceipt = z.strictObject({
	attemptId: z.string(),
	task: z.string(),
	target: z.enum(["current", "new"]),
});
type ClaudeCodeReceipt = z.infer<typeof claudeCodeReceipt>;
export const terminalsDomainSchemas = { [RECEIPT]: claudeCodeReceipt };

/**
 * Registers the session list and the conversation's Claude Code request. PTY input, output and
 * restarts from the screen use the authenticated terminal API.
 */
export const describeTerminalsAdapter = () => ({
	owner: "terminals",
	operations: new Map([
		[
			REQUEST,
			{ inputSchemaRef: "builtin:claudeCodeRequest", effect: "write" as const },
		],
		[
			HANDOFF,
			{ inputSchemaRef: "builtin:claudeCodeHandoff", effect: "write" as const },
		],
	]),
	queries: new Set([SESSIONS]),
	inputAdapters: new Map(),
	projections: new Set(["projection:claude-code.result@1"]),
	availability: "availability:terminals@1",
});

/** The same operation request id always names the same terminal request. */
function attemptIdOf(requestId: string): string {
	const hex = sha256Hex(`terminal-request:${requestId}`);
	const variant = "89ab"[Number.parseInt(hex[16]!, 16) % 4]!;
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function createTerminalsAdapter(
	terminals: Pick<
		TerminalsService,
		"available" | "list" | "enqueueInTransaction" | "requestInTransaction"
	> &
		Partial<
			Pick<
				TerminalsService,
				| "cancelQueuedInTransaction"
				| "stop"
				| "preservedOnClose"
				| "reconnectedHost"
			>
		>,
): DomainAdapter {
	function result(
		receipt: ClaudeCodeReceipt,
		requestId: string,
		replay: boolean,
		state: RequestState = "queued",
	): AdapterResult {
		return {
			receipt,
			receiptRef: {
				owner: "terminals",
				operationId: requestId,
				digest: sha256Hex(JSON.stringify(receipt)),
			},
			resultRefs: [
				{
					owner: "terminals",
					kind: "claude-code-request",
					id: receipt.attemptId,
					schemaRef: RECEIPT,
					revision: 1,
				},
			],
			replay,
			// Keep the receipt fixed while reporting the request's state at the time of this read.
			answerContext:
				state === "queued"
					? {
							delivered: "queued",
							task: receipt.task,
							completed: false,
							reportedWhenDone: true,
						}
					: { state, task: receipt.task },
		};
	}
	return {
		ref: TERMINALS_ADAPTER_REF,
		execution: {
			currentInTransaction(db, operationId) {
				const request = terminals.requestInTransaction(
					db,
					attemptIdOf(operationId),
				);
				const personCancelled =
					!!request &&
					(request.state === "cancelled" ||
						((request.state === "interrupted" || request.state === "unknown") &&
							(request.reason === "interrupted_by_person" ||
								request.reason === "superseded_by_manual" ||
								request.reason === "stopped_by_person")));
				const state = !request
					? "failed"
					: request.state === "completed"
						? "completed"
						: personCancelled
							? "cancelled"
							: ["unknown", "ended", "interrupted"].includes(request.state)
								? "indeterminate"
								: "running";
				return {
					state,
					ref: { attemptId: attemptIdOf(operationId) },
					summary: request?.lastReport ?? request?.state ?? "request_missing",
					output: request,
					...(request ? { terminalAttempt: request.id } : {}),
					...(request?.state === "completed"
						? {
								developmentSource: {
									attemptId: attemptIdOf(operationId),
									report: request.lastReport ?? "",
									files: request.files,
									projectId: request.projectId,
								},
							}
						: {}),
					modelCalls: 0,
					references: [],
					...(request?.reason ? { code: request.reason } : {}),
				};
			},
			cancelInTransaction: (db, operationId) => {
				terminals.cancelQueuedInTransaction?.(
					db,
					attemptIdOf(operationId),
					"execution_cancelled",
				);
			},
			preservesOnCloseInTransaction: (db, operationId) =>
				Boolean(
					terminals.preservedOnClose?.() &&
					terminals.requestInTransaction(db, attemptIdOf(operationId)),
				),
			continuesAfterRestartInTransaction: (db, operationId) => {
				const request = terminals.requestInTransaction(
					db,
					attemptIdOf(operationId),
				);
				if (!request) return false;
				return (
					["queued", "sending", "delivered", "started", "completed"].includes(
						request.state,
					) ||
					(request.state === "cancelled" &&
						request.reason === "cancelled_by_person") ||
					(request.state === "interrupted" &&
						(request.reason === "interrupted_by_person" ||
							request.reason === "superseded_by_manual")) ||
					(request.state === "unknown" &&
						request.reason === "stopped_by_person")
				);
			},
			stop: async (operationId) =>
				!!terminals.stop &&
				(await terminals.stop(attemptIdOf(operationId))) !== "unconfirmed",
			validateAnswerInTransaction: () => false,
		},
		describe: describeTerminalsAdapter,
		availableInTransaction: () => terminals.available(),
		snapshotInTransaction: () => {
			const list = terminals.list();
			return {
				limit: list.limit,
				sessions: list.sessions.map(({ title, status, activity, task }) => ({
					title,
					status,
					...(activity ? { activity } : {}),
					...(task ? { task } : {}),
				})),
			};
		},
		invokeInTransaction(tx, request) {
			if (
				request.operationName !== REQUEST &&
				request.operationName !== HANDOFF
			)
				throw new Error("unsupported_operation");
			const attemptId = attemptIdOf(request.requestId);
			const saved = terminals.requestInTransaction(tx, attemptId);
			if (saved)
				return result(
					{
						attemptId,
						task: saved.task,
						target: saved.target === "new" ? "new" : "current",
					},
					request.requestId,
					true,
					saved.state,
				);
			const input: z.infer<typeof claudeCodeHandoff> & { task?: string } =
				request.operationName === HANDOFF
					? claudeCodeHandoff.parse(request.input)
					: claudeCodeRequest.parse(request.input);
			const target = input.session ?? "current";
			const task =
				input.task ??
				input.prompt
					.replace(/\s+/g, " ")
					.slice(0, 40)
					.replace(/[\uD800-\uDBFF]$/u, "")
					.trimEnd();
			terminals.enqueueInTransaction(tx, {
				attemptId,
				owner: "direct",
				target,
				mode: "work",
				projectId: DEFAULT_PROJECT,
				prompt: input.prompt,
				task,
				origin:
					request.origin.kind === "task"
						? "execution"
						: request.origin.kind === "conversation"
							? "conversation"
							: "board",
				...(request.origin.kind === "conversation" ||
				request.origin.kind === "task"
					? { conversationId: request.origin.conversationId }
					: {}),
			});
			return result({ attemptId, task, target }, request.requestId, false);
		},
		readInTransaction(tx, operationId) {
			const saved = terminals.requestInTransaction(
				tx,
				attemptIdOf(operationId),
			);
			return saved
				? result(
						{
							attemptId: saved.id,
							task: saved.task,
							target: saved.target === "new" ? "new" : "current",
						},
						operationId,
						true,
						saved.state,
					)
				: null;
		},
		sourceInTransaction(_tx, query, targetRef) {
			if (query !== SESSIONS || targetRef !== undefined) return null;
			const list = terminals.list();
			const direct = list.sessions.filter(
				(session) => session.owner === "direct",
			);
			const session =
				direct.findLast((session) => session.status === "running") ??
				direct.at(-1);
			return {
				revision: list.revision,
				data: { ...list, sessions: session ? [session] : [] },
			};
		},
		targetInput: () => ({}),
	};
}
