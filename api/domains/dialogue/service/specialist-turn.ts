import { z } from "zod";
import type { Database } from "bun:sqlite";
import { strictCloudOutput } from "../../../infrastructure/cloud-output-schema";
import {
	isSpecialistLookup,
	stateReference,
	statefulAction,
} from "./specialist-turn-state";
import { EditVerification, type BoundEdit } from "./specialist-verification";
import { LlmJsonError } from "../../../infrastructure/llm-json";
import { getLogger, withLogContext } from "../../../infrastructure/logger";
import {
	toolResultMessage,
	type ControlContract,
	type SpecialistInference,
	type Receipt,
} from "../../inference";
import type { HandlerDefinition } from "../../queue";
import {
	guidanceLanguageSchema,
	type GuidanceLanguage,
	type Run,
	type SpecialistSet,
} from "../contracts";
import { byId, sessionById, transition } from "../repository";
import { specialistAdoption } from "../repository/answer-adoption";
import { askedBeforeRun } from "../repository/specialist-asks";
import { bindRunAnswerAuthority } from "./answer-adoption";
import { SPECIALIST_KIND, type ChatMessage } from "./context";
import type { DialogueDeps, SpecialistTurnPayload } from "./context";
import { endRun } from "./run-end";
import { traceFailure } from "./selection-outcome";
import { TURN_BUDGET_MS, flushDeferred, turnRefusal } from "./specialist-core";
import {
	correctionMessage,
	parseSpecialistAction,
	specialistViolations,
	violationNames,
	type SpecialistAction,
} from "./specialist-prompt";
import { agentPolicy } from "./specialist-agent";
import { invokeSpecialistTool, StaleTurn } from "./specialist-invoke";
import { failureNotice, type TurnProgress } from "./specialist-failure";
import {
	decodeSpecialistOutput,
	SpecialistOutputError,
	specialistOutputSchema,
	specialistSingleSentenceOutputSchema,
	verifiedOutputSchema,
} from "./specialist-output";
import {
	appendGuidanceResult,
	prepareSpecialistPrompt,
} from "./specialist-turn-prompt";
import { settleSpecialistTurn } from "./specialist-settle";
import {
	parseSpecialistJson,
	rejectedShape,
	type RejectedShape,
} from "./specialist-brackets";
const log = getLogger("dialogue");

const MAX_OUTPUT_TOKENS = 24_576;
/** A refusal that a retry does not fix: the request named nothing to change (spec §7.5). */
const NO_CHANGE_REPLY = "変更点が分かりませんでした。どこを変えますか。";
/** Refusals beyond the tool's retries end the turn (spec §6.5); a kept whole draft can be read in the source. */
const REFUSED_REPLY = "反映できませんでした。";
const KEPT_REPLY = "反映できませんでした。作った案はソースで確認できます。";
/** The domain's fixer dropped parts it could not show (spec §12 S2); a dropped key or option is no part. */
const DROPPED_NOTE = "表示できない部分は省きました。";
/** The work changed but the specialist gave no valid reply: the host says so (spec §6.5, D10). */
const updatedReply = (label: string) =>
	`${label.length > 40 ? `${label.slice(0, 40)}…` : label}を更新しました。`;

/** What the specialist prepared for the host to apply at settlement. */
export type TurnOutput = {
	verification?: BoundEdit;
	/** Every control receipt of the turn; each is accepted (or the turn is not adopted). */
	receipts: Receipt[];
	/** The turn ended with a question to the user (an `ask` let through as the reply). */
	asked?: true;
	/** The turn failed and the host's words are its reply: the code kept on the completed run. */
	failure?: string;
	/** What the turn's read tools showed (memory items, messages): checked when the answer is adopted (§4.2). */
	readSources?: import("./executor-context").ReadSources;
	action:
		| Exclude<SpecialistAction, { kind: "invoke" } | { kind: "ask" }>
		| {
				kind: "handoff";
				handoff: import("../../tool-runtime").SpecialistHandoff;
				text?: string;
		  };
};
export type TurnInput = {
	verifiedRevision?: number;
	observation?: true;
	observedExcerpt?: string;
	observedTurn?: { stamp: string; outputSchema: Record<string, unknown> };
	guidanceNoticeRef?: string;
	runId: string;
	revision: number;
	storedAnswer?: boolean;
	sessionId: string;
	epoch: number;
	adapterRef: string;
	workRef: string;
	conversationId: string;
	set: SpecialistSet;
	control: ControlContract;
	guidanceToolId?: string;
	materials?: import("../../tool-runtime").ExecutionReference[];
	guidanceLanguage?: GuidanceLanguage;
	guidanceReport?: string;
	candidateDelivery?: {
		acceptedAt: number;
		workRevision: number;
		kind: string;
		skillDigest: string;
		requestBytes: number;
	};
	messages: ChatMessage[];
	/** The turn's own utterance: a read of the log leaves it out. */
	inputMessageId?: string;
	/** The session's previous turn ended with a question: this utterance is its answer. */
	askedBefore?: true;
	/** Collected while the turn runs (never serialized): what its read tools showed. */
	reads?: import("./executor-context").ReadSources[];
	/** Epoch ms the model calls and operations of this turn must finish by. */
	deadline: number;
	/** The turn's time from its start: the shortest of its turn time, the run's and the session's remaining time. */
	limitMs: number;
};

/** Every read of the turn as one set of sources, or undefined when nothing was read. */
function mergeReads(
	reads: readonly import("./executor-context").ReadSources[] = [],
): import("./executor-context").ReadSources | undefined {
	const join = (pick: (r: (typeof reads)[number]) => string[] | undefined) => [
		...new Set(reads.flatMap((r) => pick(r) ?? [])),
	];
	const messageIds = join((r) => r.messageIds);
	const itemIds = join((r) => r.itemIds);
	const sources = join((r) => r.sources);
	return messageIds.length || itemIds.length || sources.length
		? {
				...(messageIds.length ? { messageIds } : {}),
				...(itemIds.length ? { itemIds } : {}),
				...(sources.length ? { sources } : {}),
			}
		: undefined;
}

function failRun(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	code: string,
): { status: "stale"; reason: string } {
	endRun(deps, tx, run, "failed", code);
	traceFailure(deps, tx, run.id, "failed", code);
	return { status: "stale", reason: code };
}

function updatedTurn(
	deps: DialogueDeps,
	input: TurnInput,
	receipts: Receipt[],
): TurnOutput {
	const work = deps.store.read((tx) =>
		deps.specialist!.workStateInTransaction(
			tx,
			input.adapterRef,
			input.workRef,
		),
	);
	return {
		receipts,
		action: {
			kind: "reply",
			text: updatedReply(work?.label ?? input.set.title),
		},
	};
}

function currentTurnRefusal(
	deps: DialogueDeps,
	tx: Database,
	input: TurnInput,
) {
	const run = byId(tx, input.runId);
	return run?.status === "running" &&
		run.revision === input.revision &&
		run.specialistSessionId === input.sessionId
		? turnRefusal(
				sessionById(tx, input.sessionId),
				input.runId,
				input.epoch,
				deps.clock(),
			)
		: "specialist_session_changed";
}

function assertTurnCurrent(deps: DialogueDeps, tx: Database, input: TurnInput) {
	const refusal = currentTurnRefusal(deps, tx, input);
	if (refusal) throw new StaleTurn(refusal);
}

/** The specialist turn: the user's utterance goes to the toolchain's specialist, never to the main model. */
function logCandidateDelivery(input: TurnInput) {
	if (!input.candidateDelivery) return;
	const { acceptedAt, ...delivery } = input.candidateDelivery;
	log.info("knowledge.specialist_candidate", {
		...delivery,
		durationMs: Date.now() - acceptedAt,
	});
}

function specialistRepair(
	input: TurnInput,
	raw: string,
	violations: Parameters<typeof correctionMessage>[1],
	callsLeft: number,
	shape?: RejectedShape,
) {
	const message = correctionMessage(
		raw,
		violations,
		callsLeft,
		shape,
		input.verifiedRevision !== undefined,
	);
	const singleSentence =
		input.candidateDelivery &&
		violations.some(
			(issue) => "path" in issue && issue.path.startsWith("text."),
		);
	if (singleSentence)
		message.content +=
			"\n要点を first の一文にまとめ、second は null にします。原文の引用と観測値は正確に保ちます。";
	if (
		input.observedTurn &&
		violations.some(
			(issue) =>
				"path" in issue &&
				("chars" in issue ||
					issue.path.startsWith("proposal") ||
					issue.path === "preface"),
		)
	)
		message.content +=
			"\n会話への返事は text の一文にまとめます。聞き取り候補を尋ねるときは action を reply にし、質問文を proposal.excerpt の一か所にだけ入れます。返事を添える場合は preface に一文で入れます。";
	return {
		message,
		outputSchema:
			input.verifiedRevision !== undefined
				? verifiedOutputSchema(!!singleSentence)
				: singleSentence
					? specialistSingleSentenceOutputSchema
					: specialistOutputSchema,
	};
}

export function createSpecialistTurnHandler(
	deps: DialogueDeps,
): HandlerDefinition<SpecialistTurnPayload, TurnInput, TurnOutput> {
	const { clock } = deps;
	const larm: SpecialistInference = deps.larm;
	return {
		kind: SPECIALIST_KIND,
		payloadVersions: [1],
		schema: z.object({
			runId: z.string(),
			epoch: z.number().int(),
			request: z.string().max(8000).optional(),
			guidanceLanguage: guidanceLanguageSchema.optional(),
			/** The turn written again once after what it read was forgotten (§4.2): a second time fails. */
			readRetry: z.literal(true).optional(),
		}),
		recovery: "interrupt",
		resourceKey: "inference.llm",
		prepareInTransaction(tx, claim) {
			const run = byId(tx, claim.payload.runId);
			if (!run || run.status !== "queued" || run.jobId !== claim.jobId)
				return { status: "stale", reason: "run_not_queued" };
			const port = deps.specialist;
			if (!port || !larm.captureControlInTransaction || !larm.executeControl)
				return failRun(deps, tx, run, "control_unavailable");
			const session = run.specialistSessionId
				? sessionById(tx, run.specialistSessionId)
				: null;
			const refusal = turnRefusal(
				session,
				run.id,
				claim.payload.epoch,
				clock(),
			);
			if (refusal || !session) return failRun(deps, tx, run, refusal ?? "x");
			let set: SpecialistSet;
			try {
				set = port.setInTransaction(tx, session.toolchainRevisionId);
			} catch {
				return failRun(deps, tx, run, "toolchain_unavailable");
			}
			if (
				set.bindingRevisionId !== session.bindingRevisionId ||
				set.adapterRef !== session.adapterRef
			)
				return failRun(deps, tx, run, "version_invalidated");
			const work = port.workStateInTransaction(
				tx,
				session.adapterRef,
				session.workRef,
			);
			if (!work) return failRun(deps, tx, run, "work_missing");
			const input = deps.conversation.messageInTransaction(
				tx,
				run.inputMessageId,
			);
			if (!input) return failRun(deps, tx, run, "run_input_missing");
			const remaining = Math.min(
				set.timeLimits?.turnMs ?? TURN_BUDGET_MS,
				Date.parse(run.deadlineAt!) - Date.parse(clock()),
				Date.parse(session.expiresAt) - Date.parse(clock()),
			);
			// Too little time left for one model call and the answer: end with a clear code.
			if (remaining <= 5000) {
				log.warn("dialogue.specialist_turn_timeout", {
					runId: run.id,
					toolchainId: set.toolchainId,
					reason: "deadline_exceeded",
					limitMs: Math.max(0, remaining),
				});
				return failRun(deps, tx, run, "deadline_exceeded");
			}
			if (!transition(tx, run.id, run.revision, "running", clock()))
				return { status: "stale", reason: "run_changed" };
			const running = byId(tx, run.id) as Run;
			const storedAnswer = bindRunAnswerAuthority(
				deps,
				tx,
				running,
				larm.requestFor?.(tx, run.id, "llm"),
				claim,
			);
			return {
				status: "ready",
				input: {
					runId: run.id,
					revision: running.revision,
					storedAnswer,
					sessionId: session.id,
					epoch: session.epoch,
					adapterRef: session.adapterRef,
					workRef: session.workRef,
					conversationId: run.conversationId,
					inputMessageId: run.inputMessageId,
					...(askedBeforeRun(tx, session.id, run.id)
						? { askedBefore: true as const }
						: {}),
					set,
					...prepareSpecialistPrompt(
						deps,
						tx,
						run,
						session,
						set,
						work,
						input.message.text,
						claim.payload.guidanceLanguage,
					),
					deadline: Date.now() + remaining,
					limitMs: remaining,
				},
			};
		},
		async execute(input, { signal: caller }) {
			const timeout = AbortSignal.timeout(
				Math.max(1, input.deadline - Date.now()),
			);
			const signal = AbortSignal.any([caller, timeout]);
			const progress: TurnProgress = { applied: false, receipts: [] };
			const verification =
				input.verifiedRevision !== undefined
					? new EditVerification(deps, input)
					: undefined;
			return withLogContext({ runId: input.runId }, async () => {
				try {
					signal.throwIfAborted();
					if (input.observedExcerpt !== undefined)
						return {
							receipts: [],
							action: { kind: "reply", text: input.observedExcerpt },
						} satisfies TurnOutput;
					logCandidateDelivery(input);
					await appendGuidanceResult(deps, input, signal);
					input.reads = [];
					const output = await runTurn(
						deps,
						input,
						signal,
						progress,
						verification,
					);
					const readSources = mergeReads(input.reads);
					return readSources ? { ...output, readSources } : output;
				} catch (thrown) {
					let error = thrown;
					// A stale turn stays stale even when its time ran out too: its result is never adopted.
					if (
						timeout.aborted &&
						!caller.aborted &&
						!(thrown instanceof StaleTurn)
					) {
						log.warn("dialogue.specialist_turn_timeout", {
							runId: input.runId,
							toolchainId: input.set.toolchainId,
							limitMs: input.limitMs,
						});
						error = new Error("specialist_turn_timeout");
					}
					const notice = caller.aborted
						? null
						: failureNotice(error, input, progress, () =>
								verification?.active
									? verification.finish(
											progress.receipts,
											"verification_interrupted",
										)
									: updatedTurn(deps, input, progress.receipts),
							);
					if (notice) return notice;
					throw error;
				}
			});
		},
		classify: () => "fail",
		afterCommit: () => flushDeferred(deps),
		settleInTransaction: (tx, claim, input, outcome) =>
			settleSpecialistTurn(deps, tx, claim, input, outcome),
		cancelInTransaction(tx, job) {
			const run = byId(tx, job.payload.runId);
			if (run && (run.status === "queued" || run.status === "running")) {
				endRun(deps, tx, run, "cancelled", "cancel_requested");
				traceFailure(deps, tx, run.id, "cancelled", "cancel_requested");
			}
		},
	};
}

/**
 * Why the host sends a question back to the work instead of the user (spec specialist-over-asking-improvement
 * §6.1), from its fields only: a value the specialist could set itself, or a value question right after the
 * previous turn's question with no work done since. Null: the question goes to the user.
 */
function askSentBack(
	action: Extract<SpecialistAction, { kind: "ask" }>,
	stalled: boolean | undefined,
): { error: string; detail: string } | null {
	if (action.reason !== "value") return null;
	if (action.assumed)
		return {
			error: "ask_has_assumed",
			detail:
				"仮置きできる値があります。その値で作業を実行し、使った値を返答で伝えてください。",
		};
	return stalled
		? {
				error: "ask_without_progress",
				detail:
					"前のターンも質問で終わり、その後に作業が進んでいません。利用者の今回の発言を答えとして受け取り、残りの値は自分で決めて作業を実行してください。",
			}
		: null;
}

/** The provider's "nothing came back" failures (cloud agent and chat paths). */
const emptyOutput = (error: unknown) =>
	error instanceof Error &&
	(error.message === "cloud_agent_empty_output" ||
		error.message === "chat_output_empty");

/** The turn's model calls, with the operations the specialist invokes in between. */
async function runTurn(
	deps: DialogueDeps,
	input: TurnInput,
	signal: AbortSignal,
	progress: TurnProgress,
	verification?: EditVerification,
): Promise<TurnOutput> {
	const { store } = deps;
	const larm: SpecialistInference = deps.larm;
	const messages = [...input.messages];
	const reference = messages[1]?.content ?? "";
	const { receipts } = progress;
	const policy = agentPolicy(input.set);
	const max = policy.maxModelCalls;
	const observedOutput = input.observedTurn
		? strictCloudOutput(input.observedTurn.outputSchema)
		: undefined;
	/** The current output was rejected once; a valid action resets it (one repair per output, D3). */
	let repaired = false;
	const baseSchema = verification
		? verifiedOutputSchema()
		: specialistOutputSchema;
	let replySchema: Record<string, unknown> = baseSchema;
	/** Refusals per tool in this turn, against the tool's retries (spec §7.4). */
	const refusals = new Map<string, number>();
	/** A question was sent back to the work once in this turn; a second one goes to the user. */
	let askReturned = false;
	const updated = () =>
		verification?.active
			? verification.finish(receipts, "verification_interrupted")
			: updatedTurn(deps, input, receipts);
	const hostReply = (text: string): TurnOutput => ({
		receipts,
		action: { kind: "reply", text },
	});
	/** The session still addresses this turn; checked in the same transaction as each capture/operation. */
	const stillMine = (tx: Database) => {
		assertTurnCurrent(deps, tx, input);
		verification?.assertCurrent(tx);
	};
	for (let call = 1; call <= max; call++) {
		signal.throwIfAborted();
		const { requestId, baseline } = await store.write((tx) => {
			stillMine(tx);
			const state = stateReference(deps, tx, input, reference);
			messages[1] = {
				...messages[1]!,
				content: state.content,
			};
			const requestId = larm.captureControlInTransaction!(tx, {
				subject: `specialist:${input.runId}:${input.sessionId}:${input.epoch}:${call}`,
				policySubject: input.runId,
				deadline: input.deadline,
				maxOutputTokens: input.set.agent.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
				...(input.set.timeLimits
					? { attemptMs: input.set.timeLimits.inferenceMs }
					: {}),
			});
			if (larm.prepareAnswerAdoptionInTransaction)
				larm.bindAnswerAuthorityInTransaction?.(tx, requestId, (db) => {
					if (currentTurnRefusal(deps, db, input) === null) return "running";
					return (
						specialistAdoption(db, input.runId, input.revision, requestId) ??
						"ended"
					);
				});
			return { requestId, baseline: state.baseline };
		});
		// The provider session lives as long as the specialist session; it is released when that ends.
		const receipt = await larm.executeControl!(
			requestId,
			messages,
			signal,
			input.control,
			{
				sessionRole: "subagent",
				...(input.candidateDelivery
					? { outputSchema: replySchema }
					: input.observedTurn && observedOutput
						? {
								outputSchema: input.observedTurn.outputSchema,
								cloudOutputSchema: observedOutput.schema,
							}
						: {}),
				taskId: input.sessionId,
				agentSession: {
					conversationId: input.conversationId,
					agentId: input.sessionId,
				},
			},
		).catch((error: unknown) => {
			// An output that ended cleanly with nothing in it is an output against the contract (spec
			// specialist-remaining-issues 2026-12-10 §3.3): it goes to the one repair like any other.
			if (!signal.aborted && emptyOutput(error)) return null;
			throw error;
		});
		if (receipt) receipts.push(receipt);
		const raw = receipt ? String(receipt.value) : "";
		let value: unknown;
		let action: SpecialistAction | null = null;
		let issues: ReturnType<typeof specialistViolations> | undefined = receipt
			? undefined
			: [{ path: "", code: "empty_output" }];
		/** The form of an output the decoder could not read, for the log and the correction. */
		let shape: RejectedShape | undefined = receipt ? undefined : "empty";
		if (!issues)
			try {
				value = input.candidateDelivery
					? decodeSpecialistOutput(raw, !!verification)
					: parseSpecialistJson(raw, input.set.toolchainId);
				if (observedOutput) value = observedOutput.unpack(value);
			} catch (error) {
				signal.throwIfAborted();
				if (error instanceof SpecialistOutputError) issues = error.issues;
				else if (error instanceof LlmJsonError) {
					issues = [{ path: "", code: error.code }];
					shape = rejectedShape(raw);
				} else throw error;
			}
		if (receipt && !issues) {
			if (input.set.agent.collaborationState && !input.observation) {
				const checked = await statefulAction(
					deps,
					input,
					signal,
					stillMine,
					verification,
					{
						value,
						receipt,
						call,
						baseline,
					},
				);
				if (checked.ok) action = checked.action;
				else if ("violations" in checked) issues = checked.violations;
				else if ("issues" in checked && checked.issues)
					issues = [...checked.issues];
				else issues = [{ path: "stateUpdate", code: checked.reason }];
			} else action = parseSpecialistAction(value, !!input.observedTurn);
		}
		if (!action || (input.observation && action.kind !== "reply")) {
			const violations = action
				? [{ path: "action", code: "host_event_reply_only" }]
				: (issues ?? specialistViolations(value, !!input.observedTurn));
			log.warn("dialogue.specialist_output_rejected", {
				reason: "invalid_contract",
				repairAttempt: repaired ? 1 : 0,
				violations: violationNames(violations).join(" ").slice(0, 256),
				...(shape ? { shape } : {}),
			});
			if (repaired || call === max) {
				if (progress.applied) return updated();
				throw new Error(
					repaired ? "specialist_invalid_contract" : "specialist_turn_limit",
				);
			}
			repaired = true;
			const repair = specialistRepair(
				input,
				raw,
				violations,
				max - call,
				shape,
			);
			messages.push(repair.message);
			replySchema = repair.outputSchema;
			continue;
		}
		repaired = false;
		replySchema = baseSchema;
		if (action.kind === "ask") {
			const back = askSentBack(action, input.askedBefore && !progress.applied);
			if (!back || askReturned || call === max)
				return {
					receipts,
					asked: true,
					action: { kind: "reply", text: action.text },
				};
			askReturned = true;
			log.warn("dialogue.specialist_ask_returned", {
				reason: back.error,
				toolchainId: input.set.toolchainId,
			});
			messages.push({ role: "assistant", content: raw });
			messages.push(
				toolResultMessage({ ok: false, ...back, callsLeft: max - call }),
			);
			continue;
		}
		if (action.kind === "reply" && verification?.active) {
			verification.reply(action.completion);
			if (verification.stop(call === max)) return verification.finish(receipts);
			messages.push(
				{ role: "assistant", content: raw },
				toolResultMessage({
					verification: verification.feedback(),
					callsLeft: max - call,
				}),
			);
			continue;
		}
		if (action.kind !== "invoke") return { receipts, action };
		const lookup = isSpecialistLookup(action.tool, input);
		// A lookup needs a following call to consume the result.
		const edit =
			verification && !lookup && action.tool !== "doc.view"
				? verification
				: undefined;
		if (call === max && (verification ? !edit : !action.text || lookup)) {
			if (progress.applied) return updated();
			throw new Error("specialist_turn_limit");
		}
		if (edit && !edit.before(action)) {
			if (edit.stop(call === max)) return edit.finish(receipts);
			messages.push(
				{ role: "assistant", content: raw },
				toolResultMessage({
					ok: false,
					error: "verification_required",
					verification: edit.feedback(),
					callsLeft: max - call,
				}),
			);
			continue;
		}
		const result = await invokeSpecialistTool(
			deps,
			input,
			action,
			stillMine,
			receipts,
			signal,
		);
		if (result.ok) {
			if (result.handoff)
				return {
					receipts,
					action: {
						kind: "handoff",
						handoff: result.handoff,
						text: action.text,
					},
				};
			// Reading the document changes nothing: only an operation that may change the work counts.
			if (action.tool !== "doc.view" && !lookup) progress.applied = true;
			if (edit) {
				const inspectionMs = edit.after(action, result.result);
				if (edit.stop(call === max)) return edit.finish(receipts);
				messages.push(
					{ role: "assistant", content: raw },
					toolResultMessage({
						verification: edit.feedback(),
						inspectionMs,
						callsLeft: max - call,
						...result,
					}),
				);
				continue;
			}
			// The reply the operation carried ends an ordinary turn without another call (spec §6.3).
			if (!verification && action.text && !lookup)
				return hostReply(
					result.dropped ? `${action.text}${DROPPED_NOTE}` : action.text,
				);
		} else {
			if (edit && result.error === "no_change") return edit.finish(receipts);
			if (result.error === "no_change")
				return progress.applied ? updated() : hostReply(NO_CHANGE_REPLY);
			const count = (refusals.get(action.tool) ?? 0) + 1;
			refusals.set(action.tool, count);
			// Beyond the tool's retries, or with no call left to retry in, the host ends the turn.
			if (count > policy.retriesOf(action.tool) || call === max) {
				if (edit) return edit.finish(receipts, result.error);
				if (progress.applied) return updated();
				return hostReply(result.kept ? KEPT_REPLY : REFUSED_REPLY);
			}
		}
		messages.push({ role: "assistant", content: raw });
		messages.push(
			toolResultMessage({
				...(edit ? { verification: edit.feedback() } : {}),
				...result,
				callsLeft: max - call,
			}),
		);
	}
	if (progress.applied) return updated();
	// The specialist neither answered nor handed back within its calls.
	throw new Error("specialist_turn_limit");
}
