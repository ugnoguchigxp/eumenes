import type { VoiceAdoption } from "../../attitude-dataset";
import { getLogger } from "../../../infrastructure/logger";
import type { LarmCallOptions, LarmExchange } from "../../larm";
import { chooseSpeechDelivery, speechParameters } from "../../delivery";
import type {
	DeliveryContext,
	Judge,
	SpeechDelivery,
} from "../../delivery/contracts";
import type { Connection } from "../../settings";
import {
	asrAcceptedLanguages,
	asrRequestLanguage,
	defaultReasoningEffort,
} from "../../settings/contracts";
import { controlJsonOptions, type Messages } from "../contracts";
import { cloudRequest } from "./cloud";
import { sessionCallOptions } from "./attempt-record";
import { reasoningToSend } from "./reasoning-effort";

import { isCapture, RECORDING_MS } from "./execute-types";
import { runAsr, cloudAudio } from "./asr";
import type { Input, Request, Source } from "./execute-types";

const log = getLogger("inference");

export const route = (r: Request) => r.row.snapshot.routes[r.row.purpose];
const deltaFallback = (r: Request) =>
	r.row.purpose === "llm" ? 60_000 : 30_000;

/** How long this attempt may run, leaving room for a cloud fallback when one is possible. */
export function attemptDuration(r: Request, source: Source) {
	const { options } = r.env;
	// A request's own limit (a toolchain's) takes the place of both defaults.
	const cloudMs = r.row.attemptMs ?? options.cloudMs ?? deltaFallback(r);
	// A LARM chat call may take its request's whole deadline (each caller sets one for its purpose; LARM's own bound is
	// far longer): it thinks at length, and an attempt cut sooner starts over from nothing.
	const configured =
		source === "cloud"
			? cloudMs
			: (r.row.attemptMs ??
				options.localMs ??
				(r.row.purpose === "llm"
					? Number.POSITIVE_INFINITY
					: r.row.purpose === "tts"
						? 30_000
						: 15_000));
	const remaining = Math.max(0, r.deadline - Date.now());
	const reserve =
		source === "larm" &&
		route(r).mode === "larm-preferred" &&
		r.selected?.connection.enabled &&
		route(r).cloudAllowed
			? Math.min(cloudMs, remaining)
			: 0;
	return Math.min(
		configured + (isCapture(r.input) ? RECORDING_MS : 0),
		Math.max(1, remaining - reserve),
	);
}

/**
 * Tokens added to the output limit of a LARM call this domain makes think (`low`): its caller's limit is for the
 * answer, and LARM counts the thinking in it. World curation exhausted all 3,248 tokens (1,200 + the former 2,048
 * allowance) with about 12,500 reasoning characters (`finishReason=length`, 2026-10-31). The user approved 10,000
 * tokens for the reasoning; the provider's advertised cap and the request's deadline still apply.
 */
export const REASONING_ALLOWANCE_TOKENS = 10_000;

/**
 * Tokens added to the output limit of an independent control call that names its own reasoning level (the agency's
 * structured calls): its caller's limit is for the visible output, and LARM counts the thinking in it. The agency's
 * reference host adds the same 2,800 to every call; without it a 400-token utterance can be eaten by the thinking.
 */
export const INDEPENDENT_THINKING_HEADROOM_TOKENS = 2800;

/** Provider options and bounded exchange correlation across delivery and synthesis. */
export function callOptionsFor(
	r: Request,
	attemptId: string,
	source: Source,
): LarmCallOptions {
	const exchanges: LarmExchange[] = [];
	// A request made before the level was a setting has none in its snapshot: it runs at the setting's default.
	const effort =
		r.row.snapshot.general.reasoningEffort ?? defaultReasoningEffort;
	// The conversation's own call sizes its limit for thinking at the default level; above it the thinking needs more
	// room. An independent control (the agency's) sizes its limit for the thinking itself.
	const limitHoldsThinking =
		(r.session?.sessionRole === "main" && effort === defaultReasoningEffort) ||
		!!r.session?.independent ||
		!!r.session?.limitIncludesReasoning;
	const thinksByDefault =
		!limitHoldsThinking && source === "larm" && r.row.purpose === "llm";
	const observe = r.session?.observeInput;
	return {
		...(observe
			? {
					observeInput: (input) =>
						observe({ input, inferenceId: r.row.id, attemptId }),
				}
			: {}),
		...(r.voiceOverride ? { speechOverride: r.voiceOverride } : {}),
		// A decision call names its choices in the output schema: no native tools field, no tool calls back.
		...(r.tools?.length && !r.session?.outputSchema
			? {
					tools: r.tools,
					...(r.toolChoice ? { toolChoice: r.toolChoice } : {}),
					onToolCalls: (
						calls: import("../../../infrastructure/chat-stream").NativeToolCall[],
					) => {
						r.toolCalls = calls;
					},
				}
			: {}),
		// A control call without tools answers in JSON.
		...(r.outputContract ||
		r.session?.outputSchema ||
		(r.row.mode === "control" && !r.tools?.length)
			? controlJsonOptions(
					r.outputContract ??
						(r.session?.outputSchema
							? {
									instructions: "",
									// A cloud provider takes the strict form when the caller gave one.
									outputSchema:
										(source === "cloud" && r.session.cloudOutputSchema) ||
										r.session.outputSchema,
								}
							: r.control),
					!!r.outputContract ||
						!!r.session?.outputSchema ||
						r.row.structuredOutput,
					source === "cloud",
				)
			: {}),
		// Every strict schema goes out in the provider's form (on LARM, without the length ranges its grammar fails on).
		...(r.outputContract || r.session?.outputSchema || r.row.structuredOutput
			? { toolOutputFormat: "json-schema" as const }
			: {}),
		...(r.row.contextPolicy === "exact"
			? { contextPolicy: "exact" as const }
			: {}),
		...(r.row.contextPolicy === "exact" && r.session?.context
			? { history: r.session.context }
			: {}),
		...sessionCallOptions(r.session),
		...(source === "larm" && r.session?.onGeneration
			? { onGeneration: r.session.onGeneration }
			: {}),
		...(r.row.purpose === "llm"
			? {
					agentSession:
						r.session?.agentSession ??
						(r.session?.onConversation || r.session?.sessionRole === "main"
							? undefined
							: {
									conversationId: null,
									agentId: r.session?.taskId ?? r.row.id,
								}),
				}
			: {}),
		// Every LLM call thinks at the one saved level, whichever side answers and whatever the call is.
		...(r.row.purpose === "llm" ? { reasoning: effort } : {}),
		// A read-ahead only reads the prompt and stops at its own bound (one token): it gets no room for thinking.
		...(r.row.outputLimit || r.outputLimit
			? {
					maxOutputTokens:
						Math.min(r.row.outputLimit || Infinity, r.outputLimit || Infinity) +
						(thinksByDefault && !r.session?.readAhead
							? REASONING_ALLOWANCE_TOKENS
							: r.session?.independent &&
								  r.row.mode === "control" &&
								  source === "larm"
								? INDEPENDENT_THINKING_HEADROOM_TOKENS
								: 0),
				}
			: {}),
		...(r.row.attemptMs ? { attemptMs: r.row.attemptMs } : {}),
		...(r.row.purpose === "asr"
			? {
					asrLanguage: asrRequestLanguage(r.row.snapshot.general.asrLanguages),
					asrAcceptedLanguages: asrAcceptedLanguages(
						r.row.snapshot.general.asrLanguages,
					),
				}
			: {}),

		onExchange: async (exchange: LarmExchange) => {
			// A call can use the old lease and one replacement. Keep both for correlation.
			if (exchanges.length >= 8) return;
			exchanges.push(exchange);
			r.env.ledger.updateAttemptExchanges(
				attemptId,
				exchanges,
				exchange.operation === "audio/speech" || r.row.purpose !== "tts"
					? exchange.model
					: null,
			);
		},
	};
}

export function decider(r: Request, attemptSignal: AbortSignal) {
	const { env } = r;
	return (judge: Judge | undefined, text: string, context?: DeliveryContext) =>
		env.options.attitudeDataset
			? env.options.attitudeDataset.decide({
					judge,
					model: env.port(r.row.snapshot).decisionModel?.() ?? null,
					prepareJudge: async (signal) => {
						const p = env.port(r.row.snapshot);
						await p.prepareVoice?.(signal);
						return p.decisionModel?.() ?? null;
					},
					text,
					context,
					identity: r.preparation?.collection,
					signal: attemptSignal,
					collectionSignal: r.caller,
					budgetMs: env.options.decisionMs,
				})
			: chooseSpeechDelivery(
					judge,
					text,
					attemptSignal,
					env.options.decisionMs,
					context,
				);
}

function logDelivery(r: Request, delivery: SpeechDelivery) {
	log.debug("inference.delivery_selected", {
		inferenceId: r.row.id,
		subjectId: r.row.subject,
		source: delivery.source,
		kind: delivery.emotion ?? delivery.motion,
		...(delivery.reason ? { reason: delivery.reason } : {}),
		durationMs: delivery.latencyMs,
	});
}

/** Chooses the speech delivery before synthesis and applies it to the provider options. */
export async function chooseTtsDelivery(
	r: Request,
	args: {
		sent: string;
		decide: ReturnType<typeof decider>;
		callOptions: LarmCallOptions;
		attemptSignal: AbortSignal;
		connection: Connection | undefined;
	},
): Promise<SpeechDelivery> {
	const { env, preparation } = r;
	const p = env.port(r.row.snapshot);
	// A host delivery holds for every clause of its message; a judged one only answer-wide.
	const delivery =
		preparation?.delivery?.version === 2 &&
		(preparation.deliveryScope !== "chunk" ||
			preparation.delivery.source === "host")
			? preparation.delivery
			: await args.decide(
					p.judge!.bind(p),
					args.sent,
					preparation?.context
						? {
								...preparation.context,
								answer:
									env.options.speechText?.(preparation.context.answer) ??
									preparation.context.answer,
							}
						: undefined,
				);
	args.attemptSignal.throwIfAborted();
	logDelivery(r, delivery);
	if (!env.store.read((db) => env.allowed(db, r.row, args.connection)))
		throw new Error("permission_revoked");

	if (
		delivery.source !== "fallback" &&
		r.row.snapshot.larm.autoIntonation !== false
	)
		Object.assign(
			args.callOptions,
			speechParameters(delivery, {
				...r.row.snapshot.larm,
				...r.voiceOverride,
			}),
		);
	return delivery;
}

/** The provider call itself (cloud, or the larm port for the request's purpose). */
export async function startWork(
	r: Request,
	args: {
		source: Source;
		sent: Input;
		attemptSignal: AbortSignal;
		attemptId: string;
		callOptions: LarmCallOptions;
		delta?: (text: string) => void;
	},
): Promise<string | Uint8Array> {
	const { env, row } = r;
	let { callOptions } = args;
	if (row.purpose === "llm") {
		// The saved level goes out only when this call's model accepts it; otherwise the attempt fails here.
		const { reasoning: _saved, ...rest } = callOptions;
		const reasoning = await reasoningToSend({
			effort: callOptions.reasoning,
			source: args.source,
			connection: r.selected?.connection,
			resource: r.selected?.resource,
			models: env.options.connectionModels,
			signal: args.attemptSignal,
			inferenceId: row.id,
		});
		callOptions = reasoning === undefined ? rest : { ...rest, reasoning };
	}
	if (args.source === "cloud")
		return cloudRequest(
			{
				store: env.store,
				ledger: env.ledger,
				settings: env.settings,
				fetch: env.options.fetch,
				agents: env.options.cloudAgents,
				models: env.options.connectionModels,
				contextWindows: env.contextWindows,
			},
			row,
			isCapture(args.sent)
				? await cloudAudio(args.sent, args.attemptSignal)
				: args.sent,
			r.selected!.connection,
			r.selected!.resource,
			args.attemptSignal,
			args.attemptId,
			args.delta,
			callOptions,
			r.session,
			r.control?.nativeWebSearch,
		);
	const p = env.port(row.snapshot);
	if (row.purpose === "llm") {
		const delta =
			args.delta ?? (callOptions.onGeneration ? () => {} : undefined);
		if (delta && p.answerStream)
			return p.answerStream(
				r.input as Messages,
				args.attemptSignal,
				delta,
				callOptions,
			);
		return p
			.answer(r.input as Messages, args.attemptSignal, callOptions)
			.then((value) => {
				args.delta?.(value);
				return value;
			});
	}
	if (row.purpose === "asr")
		return runAsr(r, p, args.attemptSignal, args.callOptions);
	return p.speak(args.sent as string, args.attemptSignal, args.callOptions);
}

/** Fence even adapters that ignore cancellation: their late result is never adopted. */
export function fenced<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const stop = () => reject(signal.reason);
		signal.addEventListener("abort", stop, { once: true });
		if (signal.aborted) stop();
		void work
			.then(resolve, reject)
			.finally(() => signal.removeEventListener("abort", stop));
	});
}

/**
 * Whether an answer's delivery judge is left out. The caller gave the marks its reply's feeling is read from
 * (`emotionMarks`) and the generated answer starts with one of them, so the judge's result is read by nothing: unless
 * a reply beside a tool call (judged as before) or the attitude dataset collecting this answer, which reads the
 * judge's own decision. An answer that starts with no mark has no feeling to read and is judged.
 */
export function deliveryJudgeSkipped(r: Request, value: string): boolean {
	const marks = r.session?.emotionMarks;
	if (!marks?.length || r.toolCalls?.length) return false;
	const head = value.trimStart();
	if (!marks.some((mark) => head.startsWith(mark))) return false;
	const dataset = r.env.options.attitudeDataset;
	return !(dataset && r.preparation?.collection && dataset.status().enabled);
}

export async function chooseLlmDelivery(
	r: Request,
	decide: ReturnType<typeof decider>,
	value: string,
): Promise<SpeechDelivery> {
	const { env } = r;
	const p = env.port(r.row.snapshot);
	// The spoken turns only: a kept tool call (an empty assistant message) and its result are not talk.
	const turns = (r.input as Messages)
		.filter(
			(message): message is { role: "user" | "assistant"; content: string } =>
				(message.role === "user" || message.role === "assistant") &&
				!message.tool_calls?.length &&
				!!message.content,
		)
		.slice(-4)
		.map(({ role, content }) => ({ role, text: content }));
	const judge =
		env.options.larmFactory || p.status().state !== "unconfigured"
			? p.judge?.bind(p)
			: undefined;
	const delivery = await decide(judge, value, { answer: value, turns });
	logDelivery(r, delivery);
	return delivery;
}

/** What a collected sample records about how the voice parameters were chosen. */
export function voiceAdoption(
	r: Request,
	source: Source,
	delivery: SpeechDelivery,
): VoiceAdoption | undefined {
	if (r.row.purpose !== "tts") return undefined;
	if (source !== "larm") return { tone: null, application: "unmeasured" };
	if (r.row.snapshot.larm.autoIntonation === false)
		return { tone: null, application: "manual" };
	if (delivery.source !== "fallback")
		return { tone: delivery.tone, application: "preset" };
	return { tone: "natural", application: "baseline" };
}
