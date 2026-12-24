import { z } from "zod";
import { PrivateOpening } from "./opening-generation";
import { getLogger, withLogContext } from "../../../infrastructure/logger";
import {
	measureStage,
	measureSyncStage,
} from "../../../infrastructure/performance";
import type { Run } from "../contracts";
import { byId } from "../repository";
import { cancelWorkIntake, workIntake } from "../repository/work-intake";
import { resolveAttachmentContext } from "./attachment-context";
import { GENERATE_KIND, type DialogueDeps } from "./context";
import { createGenerationExecutor } from "./generation-executor";
import type { GenerationOutcome } from "./executor-context";
import { TOOL_NAMES } from "./generation-tools";
import { createPrepare } from "./generation-prepare";
import { runConversationTurn } from "./routed-turn";
import {
	createGenerationSettlement,
	type GenerationHandler,
} from "./generation-settle";
import { answerSession, createAnswerStream } from "./generation-stream";
import { generationTiming } from "./generation-timing";
import { isPinnedDecision, pinnedGeneration } from "./pinned-assignment";
import type { Progress } from "./progress";
import { refreshAgentAnswer } from "./result-intake";
import { endRun } from "./run-end";
import { flushDeferred } from "./specialist-core";

const log = getLogger("dialogue");

/** The generation asked a toolchain and every such call was refused: nothing was handed over or answered by one. */
function delegationRefused(generated: GenerationOutcome): boolean {
	return (
		generated.exchange.some(
			(step) =>
				step.name === TOOL_NAMES.delegate &&
				(step.result as { refused?: unknown } | null)?.refused === true,
		) &&
		!generated.executed.some(({ call }) => call.name === TOOL_NAMES.delegate)
	);
}

function speaksChunks(deps: DialogueDeps, run: Run | null) {
	return (
		!!run?.utteranceId &&
		deps.store.read(
			(db) => deps.larm.snapshotFor?.(db, run.id)?.voice.autoSpeak ?? true,
		)
	);
}

function answerCollection(run: Run | null, chunkSpeech: boolean) {
	return run
		? {
				...(chunkSpeech ? { deliveryScope: "chunk" as const } : {}),
				collection: {
					conversationId: run.conversationId,
					turnId: run.id,
					granularity: "answer" as const,
					chunkOrder: null,
				},
			}
		: undefined;
}

/** The queue handler of one generation: prepare, run the generation with its tools, settle (adopt) and cancel. */
export function createGenerationHandler(
	deps: DialogueDeps,
	{ publish, openAnswerStream }: Pick<Progress, "publish" | "openAnswerStream">,
) {
	const { store } = deps;
	const prepare = createPrepare(deps);
	const settle = createGenerationSettlement(deps);

	const handler: GenerationHandler = {
		kind: GENERATE_KIND,
		payloadVersions: [1],
		schema: z.object({
			runId: z.string(),
			notAdopted: z.boolean().optional(),
			commandNote: z.string().optional(),
			specialistHandoff: z.string().optional(),
		}),
		recovery: "interrupt",
		resourceKey: "inference.llm",
		prepareInTransaction(tx, claim) {
			const pending = deps.openings?.get(claim.payload.runId);
			if (pending) {
				try {
					return pending.prepare(tx, claim);
				} catch (error) {
					pending.fail(error);
					return { status: "stale", reason: "opening_unavailable" };
				}
			}
			// Queue processing resumes outside the submitting request's async context.
			const debugComponents =
				byId(tx, claim.payload.runId)?.sourceKind === "voice"
					? [
							"dialogue",
							"inference",
							"agency",
							"larm",
							"queue",
							"toolchain-history",
						]
					: undefined;
			const prepared = withLogContext({ debugComponents }, () =>
				measureSyncStage(
					"dialogue",
					"generation_prepare",
					() => prepare(tx, claim),
					{ runId: claim.payload.runId, jobId: claim.jobId },
				),
			);
			return debugComponents && prepared.status === "ready"
				? { ...prepared, debugComponents }
				: prepared;
		},
		async execute(input, { signal: caller }) {
			const pending = deps.openings?.get(input.runId);
			const run = pending?.run ?? store.read((db) => byId(db, input.runId));
			return withLogContext(
				{
					runId: input.runId,
					requestId: run?.requestId,
					utteranceId: run?.utteranceId ?? undefined,
				},
				async () => {
					log.info("dialogue.generation_started");
					// A screen's form submit names its toolchain: assigned as it is, with no model call.
					if (isPinnedDecision(run, input)) {
						caller.throwIfAborted();
						return pinnedGeneration(deps, input, run!);
					}
					await measureStage("dialogue", "generation_input_refresh", () => {
						resolveAttachmentContext(deps, input, run!.conversationId);
						return refreshAgentAnswer(deps, input);
					});
					const timing = generationTiming();
					const stop = new AbortController();
					const abort = () => stop.abort(pending?.signal.reason);
					pending?.signal.addEventListener("abort", abort, { once: true });
					if (pending?.signal.aborted) abort();
					const signal = AbortSignal.any([caller, stop.signal]);
					const start = () => {
						const output = createAnswerStream(
							deps,
							input,
							caller,
							timing,
							openAnswerStream,
						);
						output.signal.addEventListener(
							"abort",
							() => stop.abort(output.signal.reason),
							{ once: true },
						);
						if (output.signal.aborted) stop.abort(output.signal.reason);
						return output;
					};
					let body = pending ? undefined : start();
					try {
						const publishNow = () => publish(input.runId);
						const executor = createGenerationExecutor(deps, {
							input,
							jobId: input.jobId,
							publish: publishNow,
						});
						const turn = {
							signal,
							delta: (text: string) => body!.delta(text),
							protectOperation: (
								check: Parameters<
									NonNullable<typeof body>["protectOperation"]
								>[0],
							) => body!.protectOperation(check),
							...(pending && {
								acceptOpening: async (
									work: boolean,
									receipt?: import("../../inference").Receipt,
								) => {
									await pending.decide(input, work, receipt);
									pending.signal.removeEventListener("abort", abort);
									body ??= start();
									signal.throwIfAborted();
								},
							}),
							preparation: answerCollection(run, speaksChunks(deps, run)),
							session: answerSession(input),
							execute: executor.execute,
							resetOffers: executor.resetOffers,
						};
						const generated = await measureStage(
							"dialogue",
							"generation_respond",
							() => runConversationTurn(deps, input, turn),
						);
						if (!body) throw Error("opening_not_accepted");
						const handover = executor.handover();
						if (handover) {
							log.info("dialogue.generation_handed_over", {
								kind: "session",
							});
							return {
								text: "",
								handover,
								exchange: generated.exchange,
								...(generated.receipt ? { receipt: generated.receipt } : {}),
							};
						}
						if (generated.text.length > 65536)
							throw new Error("chat_output_too_large");
						const reusedReceipt =
							!generated.executed.length &&
							store.read(
								(db) => workIntake(db, input.runId)?.state === "accepted",
							);
						// Saying nothing completes the run (the system allows it); it is kept countable.
						if (
							!generated.text.trim() &&
							!generated.artifactRequest &&
							!generated.finishSilentReplyInTransaction
						)
							log.info("dialogue.no_answer", {
								kind: input.final.kind,
								// Calls run before saying nothing (a search with no hand-over, for one).
								count: generated.executed.length,
							});
						log.info("dialogue.generation_completed");
						return {
							...(generated.finishSilentReplyInTransaction
								? {
										finishSilentReplyInTransaction:
											generated.finishSilentReplyInTransaction,
									}
								: {}),
							text: generated.text,
							...(generated.operationApplied === undefined
								? {}
								: { operationApplied: generated.operationApplied }),
							...(generated.screenOnly ? { screenOnly: true } : {}),
							...(generated.artifactRequest
								? { artifactRequest: generated.artifactRequest }
								: {}),
							...(generated.replyError
								? { replyError: generated.replyError }
								: {}),
							...(generated.imageAnswer
								? { imageAnswer: generated.imageAnswer }
								: {}),
							exchange: generated.exchange,
							...(generated.readSources
								? { readSources: generated.readSources }
								: {}),
							...(generated.debugTarget
								? { debugTarget: generated.debugTarget }
								: {}),
							...(generated.receipt ? { receipt: generated.receipt } : {}),
							...(generated.emotion ? { emotion: generated.emotion } : {}),
							...(input.final.kind === "utterances" && !reusedReceipt
								? {
										selection: executor.answered(delegationRefused(generated)),
									}
								: {}),
						};
					} catch (error) {
						if (error instanceof PrivateOpening) return { text: "" };
						if (!body) {
							pending?.fail(error);
							throw error;
						}
						return body.rethrow(error);
					} finally {
						pending?.signal.removeEventListener("abort", abort);
						body?.close();
					}
				},
			);
		},
		settleInTransaction: (tx, claim, input, outcome) => {
			const pending = deps.openings?.get(claim.payload.runId);
			if (pending?.run.jobId === claim.jobId)
				pending.fail(Error("opening_ended"));
			return measureSyncStage(
				"dialogue",
				"generation_settle",
				() => settle(tx, claim, input, outcome),
				{ runId: claim.payload.runId, jobId: claim.jobId },
			);
		},
		// A session switched or ended while this settled: abort what that withdrew.
		afterCommit: () => flushDeferred(deps),
		cancelInTransaction(tx, job) {
			const pending = deps.openings?.get(job.payload.runId);
			if (pending?.run.jobId === job.jobId)
				pending.fail(Error("opening_cancelled"));
			cancelWorkIntake(tx, job.payload.runId);
			const run = byId(tx, job.payload.runId);
			if (
				run?.jobId === job.jobId &&
				(run.status === "queued" || run.status === "running")
			) {
				endRun(deps, tx, run, "cancelled", "cancel_requested");
				deps.toolchains?.settleSelectionInTransaction(tx, run.id, {
					outcome: "cancelled",
					code: "cancel_requested",
				});
			}
		},
	};
	return handler;
}
