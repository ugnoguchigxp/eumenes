import {
	LlmCallError,
	llmOutputJsonSchema,
	LlmOutputError,
	SystemContextConfigurationError,
	type LlmPort,
	type LlmRequest,
	type LlmResult,
} from "eumenes-agency";
import { composeSchema } from "eumenes-agency/agenda";
import { z } from "zod";
import type { Database } from "bun:sqlite";
import type {
	BackgroundControlInference,
	Messages,
	Receipt,
} from "../../domains/inference";
import { toErrorCode } from "../../infrastructure/error-code";
import { LlmJsonError, parseLlmJson } from "../../infrastructure/llm-json";
import { getLogger } from "../../infrastructure/logger";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { shareNullableSchemas } from "./schema";
import { normalizePlanReceipt } from "./background-plan";

const log = getLogger("agency");

// Strict cloud output requires every property. An empty array already means
// "no report" to Agenda. Keep the original contract for local calls and validation.
const cloudComposeSchema = shareNullableSchemas(
	llmOutputJsonSchema(composeSchema.required({ reportRefs: true })),
);

/** The background control limits of the inference domain (`background-control.ts`). */
export const BACKGROUND_OUTPUT_LIMIT = 2400;
/**
 * A structured call on the conversation route takes the structured cap (300 s): LARM thinks at length before the
 * answer, and the call yields to the user's calls meanwhile. The cloud fallback reserves its own time out of it.
 */
export const BACKGROUND_DEADLINE_MS = 300_000;
/** A decision id is `<conversation>.<opportunity|bg>.<n>`; inference accepts `[a-zA-Z0-9_.:-]{1,160}`. */
const DECISION_ID = /^[a-zA-Z0-9_.:-]{1,160}$/;

export type AgencyAttemptUsage = {
	model: string | null;
	inputTokens: number | null;
	outputTokens: number | null;
	cacheReadTokens: number | null;
};

/** The host names each call: the id must be unique per call (inference binds it to the request). */
export type AgencyCallIdentity = {
	independent?: true;
	/** Force LARM when required. A dynamic restriction is read in the request writer. */
	localOnly?: true | ((db: Database) => boolean);
	resourceId?: string;
	decisionId: string;
	/** The host's execution generation (positive); bumped when input invalidates background work. */
	generation: number;
	/** The conversation the call is about: its prompt prefix is shared when `task` gives one. */
	conversationId?: string;
	/** Exact messages fixed before the core's input dependency validation. */
	messages?: Messages;
	/** The model session an independent call continues (a thought plan's run): recorded as its agent. */
	sessionId?: string;
};

/** A caller that owns a later SQLite settlement keeps the receipt private until that settlement. */
export interface PendingAgencyCalls {
	bind(
		db: Database,
		requestId: string,
		decisionId: string,
		sources: readonly string[],
	): boolean;
	receive(receipt: Receipt, signal: AbortSignal, result: object): boolean;
	discard(result: object): void;
}

export type AgencyLlmPortDeps = {
	pending?: PendingAgencyCalls;
	store: Pick<SqliteStore, "write">;
	inference: BackgroundControlInference;
	next(request: LlmRequest<unknown>): AgencyCallIdentity;
	/**
	 * The conversation's reference data with this call's JSON in `## Task`. Its system is replaced with the exact
	 * purpose-specific host system; no instruction is put in Task. With one, the call uses the conversation's
	 * connection. Absent or null, only the Agency input JSON is sent as data.
	 */
	task?(conversationId: string, task: string): { messages: Messages } | null;
	/** Token counts and model of the served attempt (the receipt carries none). Absent: zeros. */
	attemptUsage?(
		attemptId: string,
		requestId?: string,
	): AgencyAttemptUsage | null;
	nowMs?(): number;
};

const TRANSIENT =
	/^(deadline_exceeded|local_timeout|network_unavailable|larm_connection_failed|larm_(control|inference)_(429|502|503|504))$/;

/** Maps an inference failure to the core's call error; an abort of the caller's signal propagates as is. */
function callError(
	error: unknown,
	signal: AbortSignal,
	onFailure: (code: string) => void,
): never {
	if (signal.aborted) throw error;
	const code = toErrorCode(error, "inference_failed");
	// The call yielded its LARM slot to the foreground: an abort from below, so the core neither tries it again at
	// once (the foreground has just begun) nor counts it against the batch.
	if (code === "larm_preempted" || code === "cancelled") {
		const yielded = new Error(code);
		yielded.name = "AbortError";
		throw yielded;
	}
	if (TRANSIENT.test(code)) {
		onFailure(code);
		throw new LlmCallError("connection", true);
	}
	if (error instanceof DOMException && error.name === "TimeoutError") {
		onFailure("local_timeout");
		throw new LlmCallError("connection", true);
	}
	onFailure(code);
	throw new LlmCallError(code, false);
}

/** The agency core's LlmPort on Eumenes inference background control, on the conversation's LLM route. */
export function createAgencyLlmPort(deps: AgencyLlmPortDeps): LlmPort {
	const nowMs = deps.nowMs ?? Date.now;
	const { inference } = deps;
	return {
		async complete<T>(
			request: LlmRequest<T>,
			signal: AbortSignal,
		): Promise<LlmResult<T>> {
			signal.throwIfAborted();
			if (typeof request.system !== "string" || !request.system.trim())
				throw new SystemContextConfigurationError(request.purpose);
			const identity = deps.next(request);
			const logFailure = (
				phase: "capture" | "execute" | "output" | "accept",
				reason: string,
			) => {
				log.warnThrottled("agency.llm_call_failed", {
					subjectId: identity.conversationId ?? "agency",
					purpose: request.purpose,
					phase,
					reason,
				});
			};
			const maxOutputTokens = Math.min(
				BACKGROUND_OUTPUT_LIMIT,
				Math.max(1, Math.floor(request.maxOutputTokens)),
			);
			const outputSchema = shareNullableSchemas(
				llmOutputJsonSchema(request.schema),
			);
			if (!DECISION_ID.test(identity.decisionId)) {
				logFailure("capture", "invalid_background_control");
				throw new LlmCallError("invalid_background_control", false);
			}

			const deadline = nowMs() + BACKGROUND_DEADLINE_MS;
			let requestId: string;
			try {
				requestId = await deps.store.write((db) => {
					signal.throwIfAborted();
					const localOnly =
						typeof identity.localOnly === "function"
							? identity.localOnly(db)
							: identity.localOnly;
					const id = inference.captureBackgroundControlInTransaction(db, {
						taskId: "agency",
						decisionId: identity.decisionId,
						authorityEpoch: 1,
						executionGeneration: identity.generation,
						deadline,
						taskDeadline: deadline,
						maxOutputTokens,
						structuredOutput: true,
						...(localOnly
							? {}
							: {
									route:
										identity.independent && identity.resourceId
											? { resourceId: identity.resourceId, strict: true }
											: ("conversation" as const),
								}),
					});
					if (
						deps.pending &&
						!deps.pending.bind(
							db,
							id,
							identity.decisionId,
							request.input?.sources ?? [],
						)
					)
						throw new Error("agency_control_stale");
					return id;
				});
			} catch (error) {
				signal.throwIfAborted();
				const code = toErrorCode(error, "capture_failed");
				logFailure("capture", code);
				throw new LlmCallError(code, false);
			}

			signal.throwIfAborted();
			const conversationId = identity.conversationId;
			const prefix = identity.messages
				? { messages: identity.messages }
				: conversationId && deps.task
					? deps.task(conversationId, request.prompt)
					: null;
			const messages: Messages = [
				{ role: "system", content: request.system },
				...(prefix
					? prefix.messages
							.filter((message) => message.role !== "system")
							.map((message) => ({ ...message }))
					: [{ role: "user" as const, content: request.prompt }]),
			];
			const started = nowMs();
			let receipt: Awaited<ReturnType<typeof inference.executeControl>>;
			try {
				receipt = await inference.executeControl(
					requestId,
					messages,
					AbortSignal.any([
						signal,
						AbortSignal.timeout(BACKGROUND_DEADLINE_MS),
					]),
					undefined, // Use the native schema channel; ControlContract would append instructions to the system.
					// Either way the agency yields: a call made for the user aborts it (`larm_preempted`).
					identity.independent
						? {
								sessionRole: "auxiliary",
								independent: true,
								outputSchema,
								...(Object.is(request.schema, composeSchema)
									? { cloudOutputSchema: cloudComposeSchema }
									: {}),
								agentSession: {
									conversationId: conversationId ?? null,
									agentId: identity.sessionId
										? `thought:${identity.sessionId}`
										: `agency:${conversationId ?? identity.decisionId}`,
								},
							}
						: prefix && conversationId
							? {
									sessionRole: "auxiliary",
									outputSchema,
									onConversation: true,
									agentSession: { conversationId, agentId: conversationId },
								}
							: { sessionRole: "auxiliary", yields: true, outputSchema },
				);
			} catch (error) {
				return callError(error, signal, (code) => logFailure("execute", code));
			}
			const latencyMs = Math.max(0, nowMs() - started);
			// A result that arrives after cancellation is never adopted.
			signal.throwIfAborted();

			const used =
				deps.attemptUsage?.(receipt.attemptId, receipt.requestId) ?? null;
			const usage = {
				model: used?.model ?? "conversation",
				inputTokens: used?.inputTokens ?? 0,
				outputTokens: used?.outputTokens ?? 0,
				cacheReadTokens: used?.cacheReadTokens ?? 0,
			};
			const rejectOutput = async (reasonCode: string): Promise<never> => {
				logFailure("output", reasonCode);
				await deps.store
					.write((db) =>
						inference.rejectControlInTransaction?.(db, receipt, reasonCode),
					)
					.catch(() => undefined);
				throw new LlmOutputError(reasonCode, usage.model, {
					inputTokens: usage.inputTokens,
					outputTokens: usage.outputTokens,
				});
			};

			let parsed: z.ZodSafeParseResult<T>;
			try {
				parsed = request.schema.safeParse(
					normalizePlanReceipt(request.schema, parseLlmJson(receipt.value)),
				);
			} catch (error) {
				return rejectOutput(
					error instanceof LlmJsonError ? "malformed_json" : "malformed_output",
				);
			}
			if (!parsed.success) return rejectOutput("schema_mismatch");

			const result = { value: parsed.data, ...usage, latencyMs };
			const accepted =
				receipt.requestId === requestId &&
				(deps.pending
					? deps.pending.receive(receipt, signal, result)
					: await deps.store
							.write(
								(db) =>
									!signal.aborted && inference.acceptInTransaction(db, receipt),
							)
							.catch(() => false));
			signal.throwIfAborted();
			if (!accepted) {
				logFailure("accept", "receipt_rejected");
				throw new LlmCallError("receipt_rejected", false);
			}
			return result;
		},
	};
}
