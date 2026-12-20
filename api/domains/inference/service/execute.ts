import { measureStage, recordStage } from "../../../infrastructure/performance";
import {
	estimateJsonTokens,
	estimateMessageTokens,
} from "../../../infrastructure/context-budget";
import { bindLogContext, getLogger } from "../../../infrastructure/logger";
import { modelMessages } from "../../../infrastructure/model-input";
import { ChatStreamIncomplete } from "../../../infrastructure/chat-stream";
import type {
	SpeechDelivery,
	SpeechPreparation,
} from "../../delivery/contracts";
import {
	StaleAnswerInput,
	type CallSession,
	type ControlContract,
	type Receipt,
	type SpeechOverride,
} from "../contracts";
import { insertInferenceError, type RequestRow } from "../repository";
import { recordAttemptStart, resolveSession } from "./attempt-record";
import { toInferenceError } from "./memory-ledger";
import { recordInputSections } from "./input-sections";
import { fallbackErrors, safeError } from "./errors";
import { operationOutputMessages } from "../contracts/operation-output";

import type { Env, Input, Request, Running, Source } from "./execute-types";
import { isCapture, RECORDING_MS } from "./execute-types";
import { speechTransport, streamsAsr } from "./voice-inference";
import {
	attemptDuration,
	callOptionsFor,
	chooseLlmDelivery,
	deliveryJudgeSkipped,
	chooseTtsDelivery,
	decider,
	fenced,
	route,
	startWork,
	voiceAdoption,
} from "./attempt-work";

const log = getLogger("inference");

/**
 * Aborts the attempt at its time limit. A cloud call without a limit of its own ends once its provider has been silent
 * that long, not that long after it began: a reply writing a long tool call was cut at 60 s while still writing
 * (2026-12-05). The request's deadline still ends it.
 */
function attemptLimit(r: Request, source: Source, abort: AbortController) {
	const limitMs = attemptDuration(r, source);
	const idle = source === "cloud" && r.row.attemptMs === null;
	let lastOutput = Date.now();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const arm = (ms: number) => {
		timer = setTimeout(() => {
			const left = idle
				? Math.min(lastOutput + limitMs, r.deadline) - Date.now()
				: 0;
			if (left > 0) arm(left);
			else abort.abort(new DOMException("deadline", "TimeoutError"));
		}, ms);
	};
	arm(Math.min(limitMs, Math.max(1, r.deadline - Date.now())));
	return {
		idle,
		progressed: () => {
			lastOutput = Date.now();
		},
		clear: () => clearTimeout(timer),
	};
}

function preparePcm(
	r: Request,
	source: Source,
	attemptSignal: AbortSignal,
	started: number,
	delivery: () => SpeechDelivery | undefined,
): import("../../larm").LarmCallOptions["pcm"] {
	const { env, row } = r;
	if (!r.pcm || source !== "larm" || row.purpose !== "tts") return;
	const logFields = { inferenceId: row.id, subjectId: row.subject };
	const transport = speechTransport(row.snapshot);
	if (transport !== "wav") {
		const write = r.pcm;
		let sentAt = 0,
			first = true;
		return {
			transport,
			sent: bindLogContext(() => {
				sentAt = performance.now();
				log.debug("inference.speech_sent", {
					...logFields,
					durationMs: sentAt - started,
				});
			}),
			drain(pending) {
				r.draining = pending.catch(() => {});
			},
			write: bindLogContext((bytes: Uint8Array) => {
				attemptSignal.throwIfAborted();
				if (
					Date.now() >= r.deadline ||
					env.active.get(row.id) !== r.running ||
					!env.store.read((db) => env.allowed(db, row))
				)
					throw new Error("permission_revoked");
				if (first) {
					first = false;
					log.debug("inference.first_pcm", {
						...logFields,
						durationMs: performance.now() - (sentAt || started),
					});
				}
				write(row.id, bytes, delivery());
				r.published = true;
			}),
		};
	}
}

async function attempt(
	r: Request,
	source: Source,
	sent: Input,
): Promise<Receipt> {
	const { env, row } = r;
	const curation =
		source === "larm" &&
		env.ledger.getRequest(null, row.id)?.curationRoute === true;
	if (r.signal.aborted) throw new Error("cancelled");
	const connection = source === "cloud" ? r.selected?.connection : undefined;
	r.running.connection = connection;
	if (!env.store.read((db) => env.allowed(db, row, connection)))
		throw new Error("permission_revoked");
	if (
		source === "cloud" &&
		(!r.selected || !r.selected.connection.enabled || !route(r).cloudAllowed)
	)
		throw new Error("cloud_fallback_unconfigured");
	const started = performance.now();
	const attemptId = recordAttemptStart(env.ledger, {
		row,
		source,
		selected: r.selected,
		reason: r.reason,
		session: r.session,
	});
	const logFields = {
		inferenceId: row.id,
		subjectId: row.subject,
		attemptId,
		purpose: row.purpose,
		source,
	};
	log.debug("inference.attempt_started", {
		...logFields,
		reason: r.reason ?? undefined,
	});
	const measuresOnSend =
		source === "cloud" &&
		r.selected?.connection.kind === "codex-sdk" &&
		r.session?.prepareCodexInput;
	if (row.purpose === "llm" && Array.isArray(r.input) && !measuresOnSend)
		recordInputSections(
			{
				...logFields,
				conversationId: r.session?.agentSession?.conversationId ?? undefined,
			},
			{
				messages: r.input,
				tools: r.tools,
				outputSchema:
					r.outputContract?.outputSchema ??
					r.session?.outputSchema ??
					r.control?.outputSchema,
			},
		);
	const callOptions = callOptionsFor(r, attemptId, source);
	const abort = new AbortController();
	const limit = attemptLimit(r, source, abort);
	const progressed = limit.progressed;
	if (limit.idle) callOptions.onProgress = progressed;
	const attemptSignal = AbortSignal.any([r.signal, abort.signal]);
	const decide = decider(r, attemptSignal);
	let checkedAt = -1;
	let providerStarted: number | undefined;
	const delta = r.onDelta
		? bindLogContext((text: string) => {
				attemptSignal.throwIfAborted();
				if (row.deadline <= Date.now()) throw new Error("permission_revoked");
				const generation = env.commitGeneration();
				if (generation !== checkedAt) {
					if (!env.store.read((db) => env.allowed(db, row, connection)))
						throw new Error("permission_revoked");
					checkedAt = generation;
				}
				if (text) {
					progressed();
					if (providerStarted !== undefined && text.trim()) {
						recordStage(
							"inference",
							"provider_first_delta",
							providerStarted,
							"ok",
							logFields,
						);
						providerStarted = undefined;
					}
					let held: void | false;
					try {
						held = r.onDelta!(text);
					} catch (error) {
						r.deltaRefused = true;
						throw error;
					}
					// A piece the caller refused by throwing, or holds unpublished (`false`), has not gone out.
					if (held !== false) r.published = true;
				}
			})
		: undefined;
	try {
		let delivery: SpeechDelivery | undefined =
			row.purpose === "tts" &&
			r.preparation?.delivery?.version === 2 &&
			(r.preparation.deliveryScope !== "chunk" ||
				r.preparation.delivery.source === "host")
				? r.preparation.delivery
				: undefined;
		if (
			row.purpose === "tts" &&
			source === "larm" &&
			env.port(row.snapshot).judge
		)
			delivery = await chooseTtsDelivery(r, {
				sent: sent as string,
				decide,
				callOptions,
				attemptSignal,
				connection,
			});
		const pcm = preparePcm(r, source, attemptSignal, started, () => delivery);
		if (pcm) callOptions.pcm = pcm;
		log.debug("inference.prepared", {
			...logFields,
			durationMs: performance.now() - started,
		});
		const value = await measureStage(
			"inference",
			"provider",
			() => {
				providerStarted = performance.now();
				return fenced(
					startWork(r, {
						source,
						sent,
						attemptSignal,
						attemptId,
						callOptions,
						delta,
					}),
					attemptSignal,
				);
			},
			logFields,
		);
		if (
			row.purpose === "llm" &&
			row.mode !== "control" &&
			!r.outputContract &&
			!r.session?.outputSchema &&
			r.preparation?.deliveryScope !== "chunk" &&
			// A reply is judged even beside a tool call (a spoken answer carries its analysis call); a call alone is not.
			typeof value === "string" &&
			value.trim() !== "" &&
			!deliveryJudgeSkipped(r, value)
		)
			delivery = await measureStage(
				"inference",
				"answer_delivery",
				() => chooseLlmDelivery(r, decide, value),
				logFields,
			);
		if (
			attemptSignal.aborted ||
			!env.store.read((db) => env.allowed(db, row, connection))
		)
			throw new Error("permission_revoked");
		const localModel =
			source === "larm"
				? env
						.port(row.snapshot)
						.inspect?.()
						.providers.find((p) => p.name === row.purpose)?.model
				: undefined;
		// A forget may have revoked the attempt meanwhile: it stays revoked and its receipt is never adopted.
		const finished = env.ledger.finishAttemptSucceeded(
			attemptId,
			Date.now(),
			localModel ?? null,
		);
		if (!finished) throw new Error("permission_revoked");
		log.info("inference.attempt_succeeded", {
			...logFields,
			durationMs: Math.round(performance.now() - started),
		});
		if (env.options.attitudeDataset && r.preparation?.collection && delivery)
			env.collectionAdoptions.set(attemptId, {
				requestId: row.id,
				identity: r.preparation.collection,
				voice: voiceAdoption(r, source, delivery),
				delivery,
			});
		const curationAttempt = curation
			? env.ledger.getAttempt(null, attemptId)
			: null;
		const curationModel =
			curationAttempt?.providerDetails.findLast(
				(exchange) =>
					exchange.httpStatus === 200 &&
					exchange.operation === "chat/completions",
			)?.model ?? curationAttempt?.model;
		return {
			requestId: row.id,
			attemptId,
			value,
			...(curationModel ? { model: curationModel } : {}),
			...(r.toolCalls?.length ? { toolCalls: r.toolCalls } : {}),
			...(delivery ? { delivery } : {}),
		};
	} catch (error) {
		const connectionLost =
			curation &&
			!r.signal.aborted &&
			error instanceof ChatStreamIncomplete &&
			error.reason === "missing_end";
		const code =
			abort.signal.aborted && !r.signal.aborted
				? "local_timeout"
				: connectionLost
					? "network_unavailable"
					: safeError(error, r.signal);
		const failed = env.ledger.finishAttemptFailed(attemptId, code, Date.now());
		if (failed && code !== "cancelled" && !env.isClosed()) {
			try {
				await env.store.write((db) =>
					insertInferenceError(
						db,
						toInferenceError(failed.request, failed.attempt),
					),
				);
			} catch (recordError) {
				log.warn(
					"inference.error_record_failed",
					{ ...logFields, reason: "error_record_failed" },
					recordError,
				);
			}
		}
		const logFailure =
			log.isDetail() && r.signal.aborted && code === "cancelled"
				? log.debug
				: log.warn;
		logFailure(
			"inference.attempt_failed",
			{
				...logFields,
				reason: code,
				durationMs: Math.round(performance.now() - started),
			},
			error,
		);
		throw new Error(code);
	} finally {
		limit.clear();
		abort.abort();
	}
}

/** Whether this request's route lets a call be answered on the cloud: cloud-only, or a usable fallback beside LARM. */
function cloudAnswerAllowed(
	row: RequestRow,
	selected: ReturnType<Env["resolve"]>,
) {
	const routeConfig = row.snapshot.routes[row.purpose];
	return (
		routeConfig.mode === "cloud-only" ||
		(routeConfig.mode === "larm-preferred" &&
			routeConfig.cloudAllowed &&
			!!selected?.connection.enabled)
	);
}

/** Runs the request: larm first (unless cloud-only), then the cloud fallback when allowed. */
async function runAttempts(r: Request): Promise<Receipt> {
	const { env, row, selected } = r;
	const { mode } = route(r);
	// Apply the reading dictionary once, when speech reaches the shared lane.
	const sent =
		row.purpose === "tts" && typeof r.input === "string"
			? (env.options.speechText?.(r.input) ?? r.input)
			: r.input;
	const key = `${row.purpose}:${JSON.stringify({ larm: row.snapshot.larm, route: row.snapshot.routes[row.purpose], resource: selected?.resource, connection: selected?.connection })}`;
	const captures = Array.isArray(sent)
		? sent.flatMap(
				(message) =>
					message.images?.flatMap((image) =>
						image.captureSettingsRevision === undefined
							? []
							: [image.captureSettingsRevision],
					) ?? [],
			)
		: [];
	const cloudTarget = r.session?.target === "cloud";
	// A snapshot stays on the destination the user saw in the composer, even during local cooldown.
	if (captures.length) {
		if (
			captures.some(
				(revision) =>
					revision !== row.snapshot.revision ||
					revision !== env.settings.get().revision,
			) ||
			(cloudTarget && mode !== "cloud-only")
		)
			throw new Error("stale_connection_settings");
		if (mode !== "cloud-only") return attempt(r, "larm", sent);
	}
	if (cloudTarget && mode !== "cloud-only") r.reason = "cloud_requested";
	if (mode !== "cloud-only" && !cloudTarget) {
		if (
			(env.cooldown.get(key) ?? 0) > Date.now() &&
			mode === "larm-preferred" &&
			r.selected &&
			r.selected.connection.enabled &&
			route(r).cloudAllowed
		)
			r.reason = "local_cooldown";
		else
			try {
				const result = await attempt(r, "larm", sent);
				env.cooldown.delete(key);
				return result;
			} catch (error) {
				r.reason = safeError(error, r.signal);
				if (
					r.signal.aborted ||
					r.published ||
					r.deltaRefused ||
					mode === "larm-only" ||
					!fallbackErrors.test(r.reason)
				)
					throw error;
				env.cooldown.set(key, Date.now() + 30_000);
			}
	}
	// A configured cloud route can be used for every clause. A local failure must still warn,
	// but a routine configured selection (cloud_only / cloud_requested) is detail, not a warning.
	const routineSelection =
		!r.reason || r.reason === "cloud_requested" || r.reason === "cloud_only";
	const logSelection = routineSelection ? log.debug : log.warn;
	logSelection("inference.cloud_selected", {
		inferenceId: row.id,
		subjectId: row.subject,
		purpose: row.purpose,
		reason: r.reason ?? "cloud_only",
	});
	return await attempt(r, "cloud", sent);
}

export async function executeRequest(
	env: Env,
	requestId: string,
	input: Input,
	caller: AbortSignal,
	onDelta?: (text: string) => void | false,
	preparation?: SpeechPreparation,
	tools?: import("../../../infrastructure/chat-stream").NativeTool[],
	control?: ControlContract,
	voiceOverride?: SpeechOverride,
	session?: CallSession,
	outputContract?: ControlContract,
	pcm?: Request["pcm"],
): Promise<Receipt> {
	caller.throwIfAborted();
	if (env.isClosed()) throw new Error("inference_closed");
	const found = env.ledger.getRequestCommitted(requestId);
	if (!found) throw new Error("inference_request_missing");
	const row: RequestRow = { ...found, parents: [...found.parents] };
	if (
		outputContract &&
		(row.purpose !== "llm" ||
			!outputContract.outputSchema ||
			typeof outputContract.outputSchema !== "object" ||
			Array.isArray(outputContract.outputSchema))
	)
		throw new Error("invalid_output_contract");
	if (outputContract && Array.isArray(input)) {
		const added = input[0]?.role === "system" ? 0 : 1;
		input = operationOutputMessages(input, outputContract);
		if (added && session?.context)
			session = {
				...session,
				context: {
					...session.context,
					instructionCount: session.context.instructionCount + added,
				},
			};
	}
	if (row.purpose === "llm" && Array.isArray(input)) {
		input = modelMessages(input);
		if (log.isDebugEnabled()) {
			log.debug("inference.input_measured", {
				requestId,
				kind: "estimated_tokens",
				count: estimateMessageTokens(input),
				bytes: Buffer.byteLength(JSON.stringify(input)),
				messageCount: input.length,
			});
			if (outputContract)
				log.debug("inference.output_contract_measured", {
					requestId,
					kind: "estimated_tokens",
					count: estimateJsonTokens(outputContract.outputSchema),
				});
		}
	}
	if (voiceOverride && row.purpose !== "tts")
		throw new Error("invalid_voice_override");
	const resolvedSession = resolveSession(row, session);
	if (outputContract && resolvedSession?.outputSchema)
		throw new Error("invalid_output_contract");
	// Optional helpers are hidden calls: even partial provider text cannot be published as answer output.
	if (session?.failureScope === "call") onDelta = undefined;
	const capture = isCapture(input);
	if (capture && (row.purpose !== "asr" || !streamsAsr(row.snapshot)))
		throw new Error("invalid_audio");
	if (
		row.purpose === "asr" &&
		!capture &&
		(!(input instanceof Uint8Array) ||
			input.length < 44 ||
			input.length > 4_000_000)
	)
		throw new Error("invalid_audio");
	const selected = env.resolve(row);
	// A call that must answer on the cloud fails before any attempt when the route allows none.
	if (resolvedSession?.target === "cloud" && !cloudAnswerAllowed(row, selected))
		throw new Error("cloud_fallback_unavailable");
	const controller = new AbortController();
	// A request with its own attempt time (a toolchain's) may run that long; others keep the usual bound.
	const deadline = Math.min(
		row.deadline,
		Date.now() +
			(capture ? RECORDING_MS : 0) +
			Math.max(row.purpose === "llm" ? 180_000 : 45_000, row.attemptMs ?? 0),
	);
	row.deadline = deadline;
	env.ledger.tightenDeadline(row.id, deadline);
	const signal = AbortSignal.any([
		caller,
		controller.signal,
		AbortSignal.timeout(Math.max(1, deadline - Date.now())),
	]);
	if (env.active.has(row.id)) throw new Error("inference_request_running");
	let finish: () => void = () => {};
	const done = new Promise<void>((resolve) => {
		finish = resolve;
	});
	const running: Running = {
		controller,
		row,
		done,
		finish,
		...(resolvedSession?.retainRequest ? { retained: true as const } : {}),
	};
	env.active.set(row.id, running);
	env.touch?.();
	const request: Request = {
		pcm,
		voiceOverride,
		env,
		row,
		input,
		caller,
		signal,
		deadline,
		selected,
		running,
		onDelta,
		preparation,
		tools,
		...(session?.toolChoice && tools?.length
			? { toolChoice: session.toolChoice }
			: {}),
		...(session?.outputLimit ? { outputLimit: session.outputLimit } : {}),
		control,
		outputContract,
		session: resolvedSession,
		reason: null,
		published: false,
		deltaRefused: false,
	};
	try {
		if (row.purpose !== "tts") return await runAttempts(request);
		return await env.speechLane.run(
			signal,
			async () => {
				try {
					return await runAttempts(request);
				} finally {
					// The cancellation fence can reject before the socket confirms its terminal event.
					await request.draining;
				}
			},
			(waited, ahead) => {
				if (ahead)
					log.info("inference.speech_lane_waited", {
						inferenceId: row.id,
						subjectId: row.subject,
						durationMs: Math.round(waited),
						count: ahead,
					});
			},
		);
	} catch (error) {
		// Optional auxiliary work shares the answer's authority, but its provider failure is not the answer's
		// terminal state, and a retained call leaves the request for another call. A conversation's call (`main`)
		// that ended cleanly with nothing said ends only that call: the dialogue says what it means (a reply that says
		// nothing more) and settles the request itself. Attempts still record the failure; cancellation/deadline and
		// published output stay terminal.
		const empty =
			resolvedSession?.sessionRole === "main" &&
			error instanceof Error &&
			error.message === "chat_output_empty";
		if (
			resolvedSession?.retainRequest &&
			signal.reason instanceof StaleAnswerInput &&
			// A forget that revoked the call aborts its own controller with that reason; any other abort is final.
			(!controller.signal.aborted ||
				controller.signal.reason instanceof StaleAnswerInput) &&
			Date.now() < deadline
		) {
			// Keep the captured authority for the host's retry. No earlier tool-step receipt may be adopted.
			env.ledger.revokeUnacceptedSucceeded(row.id, "memory_stale");
			// A forget revoked the call: the host is told its input is stale, not that the call was cancelled.
			if (controller.signal.aborted) throw signal.reason;
		} else if (
			(session?.failureScope !== "call" &&
				!resolvedSession?.retainRequest &&
				!empty) ||
			signal.aborted ||
			request.published
		)
			env.ledger.failPendingRequest(row.id);
		throw error;
	} finally {
		env.active.delete(row.id);
		running.finish();
		env.prune();
		env.touch?.();
	}
}
