import { parseLlmJson } from "../../../infrastructure/llm-json";
import { isNetworkError } from "../../../infrastructure/error-code";
import {
	INFERENCE_MS,
	MEMORY_REVIEW_MS,
	MAX_OUTPUT_BYTES,
	STEWARD_KIND,
	STEWARD_RESOURCE,
	type StewardJobHandler,
	type StewardPayload,
	payloadSchema,
} from "../contracts";
import { readUnit, closeUnit, takeRequests } from "../repository";
import type { Kick } from "./kick";
import { curationWaitReason } from "./curation-availability";
import { localRouteFor, type LocalCuration } from "./local-curation";
import { buildMessages, taskText } from "./messages";
import { createUnitEnd } from "./unit-end";
import { createPrepare } from "./unit-prepare";
import { createSettle } from "./unit-settle";
import type {
	LlmInput,
	LlmOutput,
	StewardDeps,
	StewardInput,
	StewardOutput,
} from "./types";
import type { Wake } from "./wake";

/**
 * The steps that read the conversation: they run on its prompt (its prefix, then their task) and its connection.
 * The World curation reads other things and keeps its own prompt.
 */
const ON_CONVERSATION: ReadonlySet<string> = new Set([
	"curate-memory",
	"curate-goals",
]);

/** A failure of the transport or a busy backend: the same job is tried again by the queue. */
const TRANSIENT =
	/^(local_timeout|network_unavailable|larm_(control|inference)_(429|502|503|504)|larm_connection_(failed|expired)|larm_connect_timeout|larm_renew_busy)$/;
function transient(error: unknown): boolean {
	if (isNetworkError(error)) return true;
	if (error instanceof DOMException && error.name === "TimeoutError")
		return true;
	return error instanceof Error && TRANSIENT.test(error.message);
}

class CurationDeferred extends Error {}

/** The queue handler of `steward.step.v1`: prepare fences the unit, execute asks the model, settle adopts or drops. */
export function createUnitHandler(
	deps: StewardDeps,
	kick: Kick,
	wake: Wake,
	local: LocalCuration,
) {
	const { inference } = deps;
	const end = createUnitEnd(deps, kick, wake);
	const prepareInTransaction = createPrepare(deps, kick, end, wake, local);
	const settleInTransaction = createSettle(deps, kick, end, local);

	async function execute(
		input: StewardInput,
		context: { signal: AbortSignal },
	): Promise<StewardOutput> {
		// The closure delete asks no model: its work is done when it settles, in the unit's transaction.
		return input.kind === "closure"
			? { kind: "closure", durationMs: 0 }
			: executeLlm(input, context);
	}

	async function executeLlm(
		input: LlmInput,
		context: { signal: AbortSignal },
	): Promise<LlmOutput> {
		const started = deps.nowMs();
		const { step, prepared } = input;
		const before = await step.beforeInfer?.(prepared, {
			signal: context.signal,
			deps,
		});
		const data = before?.data ?? prepared.data;
		// The conversation's prompt as it stands now (read at the call, so its prefix is what the next generation sends).
		// Only where the conversation runs on LARM: a cloud call can not share that prefix (its thread is the
		// conversation's own), so there the step sends its own input and re-reads nothing of the conversation.
		const prefix = ON_CONVERSATION.has(step.id)
			? deps.store.read((db) => {
					if (!deps.conversationOnLarm(db)) return null;
					const read = deps.conversationTask?.();
					return read
						? read(db, input.conversationId, taskText(step, prepared, data))
						: null;
				})
			: null;
		const messages = prefix
			? prefix.messages
			: before?.data === undefined
				? input.messages
				: buildMessages(step, prepared, before.data);
		if (
			input.localRoute &&
			deps.store.read(
				(db) =>
					local.busy(db) ||
					localRouteFor(deps, step.id, input.conversationId) !==
						input.localRoute,
			)
		)
			throw new Error("larm_preempted");
		context.signal.throwIfAborted();
		const review = step.id === "review-memory";
		const deadline = AbortSignal.timeout(
			review ? MEMORY_REVIEW_MS : INFERENCE_MS,
		);
		let generating = false,
			limited = false;
		const onGeneration = (event: "started" | "output_limit") => {
			if (event === "started") generating = true;
			else limited = true;
		};
		const receipt = await inference
			.executeControl(
				input.requestId,
				messages,
				AbortSignal.any([context.signal, deadline]),
				{
					instructions: step.instructions,
					outputSchema: step.outputSchema(prepared),
				},
				// Either way the step yields: a call made for the user aborts it and the unit is tried again later.
				prefix
					? {
							sessionRole: "auxiliary",
							onConversation: true,
							agentSession: {
								conversationId: input.conversationId,
								agentId: input.conversationId,
							},
						}
					: {
							sessionRole: "auxiliary",
							yields: true,
							...(review
								? { limitIncludesReasoning: true as const, onGeneration }
								: {}),
						},
			)
			.catch((error: unknown) => {
				if (!input.localRoute) throw error;
				if (review && !context.signal.aborted) {
					if (limited) throw new Error("review_generation_limit");
					const expired =
						deadline.aborted ||
						(error instanceof Error &&
							["local_timeout", "deadline_exceeded"].includes(error.message));
					if (expired && generating)
						throw new Error("review_generation_timeout");
					if (expired) throw new CurationDeferred("local_timeout");
				}
				if (error instanceof Error && curationWaitReason(error.message))
					throw new CurationDeferred(error.message);
				if (isNetworkError(error))
					throw new CurationDeferred("network_unavailable");
				if (error instanceof DOMException && error.name === "TimeoutError")
					throw new CurationDeferred("local_timeout");
				throw error;
			});
		// A malformed answer is data, not a failure: settle counts it and moves on.
		let output: unknown | null = null;
		let content = "";
		try {
			content =
				typeof receipt.value === "string"
					? receipt.value
					: new TextDecoder().decode(receipt.value);
			output = step.parse(parseLlmJson(receipt.value, MAX_OUTPUT_BYTES));
		} catch {
			output = null;
		}
		const extras =
			output === null
				? before?.extras
				: ((await step.afterInfer?.(prepared, output, before?.extras, {
						signal: context.signal,
						deps,
					})) ?? before?.extras);
		return {
			kind: "llm",
			receipt,
			output,
			extras,
			outputTokens:
				inference.countControlTokens?.([{ role: "assistant", content }]) ??
				null,
			durationMs: deps.nowMs() - started,
		};
	}

	const handler: StewardJobHandler<
		StewardPayload,
		StewardInput,
		StewardOutput
	> = {
		kind: STEWARD_KIND,
		payloadVersions: [1],
		schema: payloadSchema,
		recovery: "interrupt",
		resourceKey: STEWARD_RESOURCE,
		prepareInTransaction,
		execute,
		classify: (error) =>
			!(error instanceof CurationDeferred) && transient(error)
				? "retry"
				: "fail",
		settleInTransaction,
		cancelInTransaction(db, job) {
			end.release(db, takeRequests(db, job.jobId));
			const unit = readUnit(db, job.payload.unitId);
			if (unit?.state !== "open") return;
			end.releaseWorld(db, unit);
			closeUnit(db, unit.id, "stale", deps.clock());
		},
	};
	return { handler };
}
