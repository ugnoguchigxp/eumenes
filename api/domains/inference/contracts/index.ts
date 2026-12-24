import { z } from "zod";
import { jstIso } from "../../../infrastructure/jst-time";
import type { Database } from "bun:sqlite";
import {
	reasoningEffortSchema,
	type Settings,
	type Purpose,
} from "../../settings/contracts";
import type { SpeechDelivery, SpeechPreparation } from "../../delivery";
import type { LarmCallOptions } from "../../larm";
export type { ChatImage } from "../../larm";
export type Messages = ChatMessage[];
/** Instruction body excludes the output schema, which is rendered from its value. */
export type ControlContract = {
	instructions: string;
	outputSchema: unknown;
	/** On a structured cloud request, the provider's strict representation of this answer. */
	cloudOutputSchema?: Record<string, unknown>;
	/** Host opt-in for the isolated public search worker. */
	nativeWebSearch?: true;
};
export function controlInstructions(control: ControlContract) {
	const examples = (control.outputSchema as { examples?: unknown[] } | null)
		?.examples;
	return (
		control.instructions +
		(examples?.length
			? "\nOUTPUT_FORMAT=" + JSON.stringify(examples)
			: "\nOUTPUT_SCHEMA=" + JSON.stringify(control.outputSchema))
	);
}
/** The current time as prompt data: local ISO 8601 with its offset, so the date is never read in UTC. */
export function promptTime(ms: number) {
	return {
		now: jstIso(ms),
		timeZone: "Asia/Tokyo",
	};
}
/**
 * Provider options of a control request: JSON-object generation, plus the output schema when the request was
 * captured with `structuredOutput`. The schema is then enforced as a strict schema (LARM, OpenAI-compatible
 * cloud) or as the agent SDK's output schema. Other control callers' schemas (`z.toJSONSchema`) are not
 * strict-compatible, so their requests stay plain JSON-object generation and the host validates the result.
 */
export function controlJsonOptions(
	control: ControlContract | undefined,
	structuredOutput: boolean,
	cloud = false,
): { jsonOutput: true; jsonSchema?: Record<string, unknown> } {
	const schema = (cloud && control?.cloudOutputSchema) || control?.outputSchema;
	return structuredOutput &&
		schema &&
		typeof schema === "object" &&
		!Array.isArray(schema)
		? { jsonOutput: true, jsonSchema: schema as Record<string, unknown> }
		: { jsonOutput: true };
}
/** One-off voice settings for a sample; never persisted. */
export type SpeechOverride = Partial<
	Pick<
		Settings["larm"],
		"voice" | "style" | "speed" | "pitchScale" | "intonationScale"
	>
>;
import type {
	NativeTool,
	NativeToolCall,
} from "../../../infrastructure/chat-stream";
import type { ChatInput, ChatMessage } from "../../larm";
import type { HttpErrorStatus } from "../../../infrastructure/http";
export interface Receipt {
	/** Runtime model reported by LARM for a curation attempt, when available. */
	model?: string;
	toolCalls?: NativeToolCall[];
	requestId: string;
	attemptId: string;
	value: string | Uint8Array;
	delivery?: SpeechDelivery;
}

/** The proof the caller commits with its own result. A host reply has no model attempt. */
export type AnswerAdoption = {
	requestId: string;
	attemptId: string | null;
	connectionId: string | null;
};

const answerAdoptionSchema = z.object({
	requestId: z.string().min(1),
	attemptId: z.string().min(1).nullable(),
	connectionId: z.string().min(1).nullable(),
});

export function parseAnswerAdoption(
	value: string | null,
): AnswerAdoption | null {
	if (value === null) return null;
	try {
		return answerAdoptionSchema.safeParse(JSON.parse(value)).data ?? null;
	} catch {
		return null;
	}
}

/** The caller's SQLite decision for this generation of a result. */
export type AnswerAuthority = (
	db: Database,
) => "queued" | "running" | "ended" | AnswerAdoption | null;
/** Host-issued background authority; independent of a conversation request. */
export interface BackgroundControl {
	taskId: string;
	decisionId: string;
	authorityEpoch: number;
	executionGeneration: number;
	deadline: number;
	taskDeadline: number;
	maxOutputTokens: number;
	/**
	 * `conversation` keeps the saved conversation route; `{ resourceId }` sends the request to that saved
	 * cloud LLM resource (the conversation route when it can not be used); absent means LARM only.
	 * `curation` selects the independently saved curation profile, with LARM as the only provider.
	 */
	route?: "conversation" | "curation" | { resourceId: string; strict?: true };
	/** Enforce the control output schema as a strict provider schema; absent keeps plain JSON-object output. */
	structuredOutput?: boolean;
}
/**
 * Session lifetime of one call, set by the caller and independent of the request's output mode.
 * `main`: the conversation agent's answer (answer-mode calls only). `subagent`: one task's call (`taskId` required).
 * `auxiliary` (default): a one-shot call.
 */
export type CallSession = {
	/** The captured bound covers all generated tokens including reasoning. */
	limitIncludesReasoning?: true;
	onGeneration?: (event: "started" | "output_limit") => void;
	/** Host-assigned input shape. Distinct from the stage that may prepare another thread. */
	codexFrame?: "intake" | "reply";
	/** Main conversation only. May overlap the preceding reply's revert with intake. */
	codexStage?: "intake" | "reply";
	/** Server-verified intake for peer preparation only. Never authorizes session continuation. */
	codexIntakeRequestId?: string;
	/** Render the admitted conversation after fitting, including any thread change. */
	codexLog?: {
		render(messages: Messages): string;
		/** Commit the projected reply boundary before publishing text or executing a tool. */
		confirm?(): Promise<void>;
		decision?: {
			/** A leading emotion marker is consumed by the reply host, so a marker alone cannot answer. */
			emotionMarks?: readonly string[];
			variants: Record<string, Record<string, unknown>>;
			receive(value: Record<string, unknown>): void;
		};
	};
	/** Diagnostic only: observes the input at the adapter's send boundary. */
	observeInput?: (record: {
		inferenceId: string;
		attemptId: string;
		input: import("../../../infrastructure/model-input").ModelInput;
	}) => void;
	/** A main reply may rebuild its input after Codex selects the thread that will receive it. */
	prepareCodexInput?: (
		threadId: string,
		signal: AbortSignal,
	) => Promise<
		| { messages: Messages; context: NonNullable<CallSession["context"]> }
		| undefined
	>;
	/** Host control on its own connection, using the independent lane or the delegated task's subagent lane. */
	independent?: LarmCallOptions["independent"];
	/** Logical owner of the LARM session. A new history branch has a different branchId. */
	agentSession?: {
		conversationId: string | null;
		agentId: string;
		branchId?: string;
	};
	sessionRole?: "main" | "subagent" | "auxiliary";
	/** `required`: the only valid output is a call of one of its tools. */
	toolChoice?: "required";
	/** A user turn still needs nonblank text or an operation that can produce its answer. */
	replyRequired?: true;
	/**
	 * A control call on the conversation's prompt (the ContextWindow layout specification, section 8.2): it is sent
	 * on the conversation's own connection, so the shared prefix is read from its cache, and it yields to the
	 * conversation (a conversation call aborts it with `larm_preempted`). Auxiliary only.
	 */
	onConversation?: true;
	/**
	 * Auxiliary only: the host's own background work (memory and World curation, the agency) on a connection of its
	 * own. It yields like a call on the conversation's prompt: a call made for the user aborts it (`larm_preempted`).
	 * LARM infers one call at a time, so it would otherwise hold the user's call behind it.
	 */
	yields?: true;
	/** This call's own bound on output tokens, below the request's: a call whose output is short by contract. */
	outputLimit?: number;
	/**
	 * With `onConversation`: a read-ahead (the ContextWindow layout specification, section 8.3). It only reads the
	 * prompt into the connection's cache; its output stops at its bound by design and is discarded, so a stream that
	 * ends there is its normal end.
	 */
	readAhead?: true;
	/**
	 * A main answer, auxiliary control or subagent control bound to a parent request: one JSON value of this
	 * strict schema, without appending to the system.
	 * Used by host-owned Agency instructions and the conversation's decision call (the
	 * conversation harness design, section 5.3). On LARM it is sent as the strict response format and the native tools
	 * field is left out (the schema names the choices); a cloud attempt passes it as the output schema.
	 */
	outputSchema?: Record<string, unknown>;
	/**
	 * With `outputSchema`: the same answer's schema in the form a cloud provider's strict structured output takes (an
	 * object at the root, every property required, nullable when optional, no additional properties). A cloud attempt
	 * sends it instead; absent, the cloud gets `outputSchema` as it is.
	 */
	cloudOutputSchema?: Record<string, unknown>;
	/**
	 * `main` only: answer on the cloud without trying LARM first (a local answer failed the host's checks, section
	 * 5.3). Allowed when the run's route lets a call fall back to the cloud or is cloud-only; otherwise the call fails
	 * with `cloud_fallback_unavailable` before any attempt.
	 */
	target?: "cloud";
	/**
	 * `main` only: a failure of this call ends this call, not the request, so the caller can make another call on the
	 * same request (a local reply that failed the host's checks is answered again on the cloud, section 5.3). Applies
	 * while the caller's signal is not aborted and nothing was published; text a delta function refused (it threw) is
	 * not published.
	 */
	retainRequest?: true;
	/** Hidden auxiliary work on an answer request: publishes no deltas; provider failure ends only this call. */
	failureScope?: "call";
	taskId?: string;
	/**
	 * `main` only. Where the call's messages split, by position: the first `instructionCount` messages are the
	 * instructions; the first `historyCount` user/assistant messages after them are the adopted exchanges stored in
	 * the conversation ledger (the history a session resumes from); every other message is this turn's input.
	 * `protectedCount`: the first messages of that history that carry the `## Memory` section; a list over the
	 * window drops the history from after them, oldest first, so the memory is never dropped with it.
	 * `preserveHistory`: the caller owns compaction. Fitting can reject an overfull input without dropping its history.
	 */
	context?: {
		instructionCount: number;
		historyCount: number;
		protectedCount?: number;
		preserveHistory?: true;
	};
	/**
	 * `main` only. The marks a reply's feeling is read from when it starts with one of them (its leading emoji). A
	 * generated reply that starts with a mark has its feeling settled, so the delivery judge's result is read by nothing
	 * and is not run: unless the reply stands beside a tool call (judged as before) or the attitude dataset collects
	 * this answer. A reply without a mark is judged as before. The caller gives the marks when it asks for that emoji.
	 */
	emotionMarks?: readonly string[];
	/**
	 * What the messages were built from: conversation message ids and memory item ids. Forgetting one of them
	 * revokes the call while it runs (`revokeAgentAttemptsInTransaction`).
	 */
	refs?: {
		messageIds: readonly string[];
		itemIds: readonly string[];
	};
};
/** What a forget purge hands inference: the attempts standing on these references are revoked. */
export type AgentAttemptRevocation = {
	messageIds: readonly string[];
	itemIds: readonly string[];
	/** Requests (by subject) the purge leaves standing: the run that made the forget answers it. */
	exceptSubjects?: readonly string[];
};
export type AsrStream = import("../../larm").AsrStream;
export type SpeechPcm = (
	requestId: string,
	bytes: Uint8Array,
	delivery?: SpeechDelivery,
) => void;

export interface InferencePort {
	/** Exact usage of a finished receipt, for domain-owned metered workers. */
	usageOfInTransaction?(
		db: Database,
		receipt: Receipt,
	):
		| (Omit<Usage, "model"> & {
				model: string | null;
				cacheReadTokens?: number | null;
		  })
		| null;
	/** Direct in-memory lookup of an attempt's usage by attempt ID. */
	attemptUsage?(attemptId: string):
		| (Omit<Usage, "model"> & {
				model: string | null;
				cacheReadTokens?: number | null;
		  })
		| null;
	captureBackgroundControlInTransaction?(
		db: Database,
		input: BackgroundControl,
	): string;
	countControlTokens?(messages: Messages): number | null;
	captureControlInTransaction?(
		db: Database,
		input: {
			subject: string;
			policySubject: string;
			deadline: number;
			maxOutputTokens: number;
			/** How long one attempt may run, in place of the LARM and cloud defaults (a toolchain's own limit). */
			attemptMs?: number;
		},
	): string;
	/** Move the deadline of a run's requests (subject) later; never earlier. */
	extendDeadlineInTransaction?(
		db: Database,
		subject: string,
		deadline: number,
	): void;
	/** Authorized user action with its own deadline; the caller validates ownership and settles the result. */
	captureUserControlInTransaction?(
		db: Database,
		input: {
			subject: string;
			deadline: number;
			maxOutputTokens: number;
			/** The host's bounded attempt limit, instead of the transport's default. */
			attemptMs?: number;
			/** Apply the main conversation model selection, or inherit the saved route for an independent subagent. */
			route?: "conversation" | "subagent";
			/** An explicitly selected saved cloud resource, with no automatic fallback. */
			resourceId?: string;
			/** The output schema goes to the provider as a strict schema. */
			structuredOutput?: boolean;
		},
	): string;
	executeControl?(
		requestId: string,
		messages: Messages,
		signal: AbortSignal,
		control?: ControlContract,
		session?: CallSession,
	): Promise<Receipt>;
	rejectControlInTransaction?(
		db: Database,
		receipt: Receipt,
		code: string,
	): void;
	cancelRequestsInTransaction?(db: Database, requestIds: string[]): void;
	/**
	 * Revokes the running (or finished but not yet adopted) agent attempts that stood on a forgotten reference:
	 * they are aborted once the transaction commits and their receipts are refused. Idempotent.
	 */
	revokeAgentAttemptsInTransaction?(
		db: Database,
		input: AgentAttemptRevocation,
	): void;
	/** A task finished (any outcome): drops its agent sessions. Unreleased ones expire (`recover`). */
	releaseTaskSession?(taskId: string): Promise<void>;
	flushCancelledRequests?(requestIds: string[]): void;
	/**
	 * A call a host-run Codex SDK turn made outside any request of ours (the turn is not sent through a saved
	 * connection): recorded as a finished, accepted `codex-sdk` attempt with its tokens, so usage views count it.
	 * `subject` is unique per call.
	 */
	recordExternalCodexAttempt?(input: {
		subject: string;
		/** null: the turn ran on Codex's own default model. */
		model: string | null;
		started: number;
		ended: number;
		status: "succeeded" | "failed";
		reason: string | null;
		usage: {
			input: number;
			cachedInput: number;
			output: number;
			reasoning: number;
		} | null;
	}): Promise<void>;
	setContextPolicyInTransaction?(
		db: Database,
		requestId: string,
		policy: "exact",
	): void;
	status(): {
		chatInput?: ChatInput;
		state: "unconfigured" | "idle" | "ready" | "connecting" | "failed";
		capabilities: Purpose[];
		error?: string;
	};
	connect?(): Promise<void>;
	/** Settings, provider status and playback-screen ownership changes. */
	onChange?(listener: () => void): () => void;
	prepareVoice?(signal: AbortSignal): Promise<void>;
	answerStream?(
		messages: Messages,
		signal: AbortSignal,
		onDelta: (text: string) => void,
	): Promise<string>;
	answer(messages: Messages, signal: AbortSignal): Promise<string>;
	transcribe(wav: Uint8Array, signal: AbortSignal): Promise<string>;
	speak(
		text: string,
		signal: AbortSignal,
		override?: SpeechOverride,
	): Promise<Uint8Array>;
	speakWithDelivery?(
		text: string,
		signal: AbortSignal,
		preparation?: SpeechPreparation,
		pcm?: SpeechPcm,
	): Promise<{
		wav: Uint8Array;
		delivery?: SpeechDelivery;
		requestId?: string;
	}>;
	close(): Promise<void>;
	captureInTransaction?(
		db: Database,
		subject: string,
		purpose: Purpose,
		deadline: number,
		snapshot?: Settings,
	): string;
	snapshotFor?(db: Database, subject: string): Settings | null;
	bindInTransaction?(
		db: Database,
		voiceSubject: string,
		runSubject: string,
		deadline?: number,
		/** Earlier ASR results merged into this input; each becomes a parent of the answer. */
		transcriptionRequestIds?: string[],
	): void;
	cancelSubject?(subject: string): Promise<void>;
	snapshotInTransaction?(db: Database): Settings;
	/**
	 * The context window (tokens) of the model a captured LLM request is routed to, from its saved settings: the
	 * resource's `contextWindow` on a cloud-only route, the held LARM lease's provider window on a LARM route. null
	 * when it is not known (no lease is held: a claim is made only to serve a call).
	 */
	llmContextWindowInTransaction?(
		db: Database,
		requestId: string,
	): number | null;
	llmUsesCodexInTransaction?(db: Database, requestId: string): boolean;
	/** The same window from the saved settings now, tied to no request: for a budget that is not a run's. */
	savedLlmContextWindow?(): number | null;
	requestFor?(db: Database, subject: string, purpose: Purpose): string | null;
	executeAsrStream?(
		requestId: string,
		input: AsrStream,
		signal: AbortSignal,
	): Promise<Receipt>;
	executeRequest?(
		requestId: string,
		input: Messages | string | Uint8Array,
		signal: AbortSignal,
		preparation?: SpeechPreparation,
		session?: CallSession,
		pcm?: SpeechPcm,
	): Promise<Receipt>;
	executeStream?(
		requestId: string,
		messages: Messages,
		signal: AbortSignal,
		/**
		 * Receives each piece of the answer. Returning `false` says the caller holds the piece unpublished (a reply
		 * whose head the host checks first): it does not count as published output.
		 */
		onDelta: ((text: string) => void | false) | undefined,
		preparation?: SpeechPreparation,
		tools?: NativeTool[],
		session?: CallSession,
		/** Per-call output constraint; does not change the request's route, mode or authority. */
		outputContract?: ControlContract,
	): Promise<Receipt>;
	captureSpeechChunkInTransaction?(
		db: Database,
		voiceSubject: string,
		index: number,
	): string;
	liveRequest?(id: string): boolean;
	acceptInTransaction?(db: Database, receipt: Receipt): boolean;
	bindAnswerAuthorityInTransaction?(
		db: Database,
		requestId: string,
		authority: AnswerAuthority | undefined,
	): boolean;
	prepareAnswerAdoptionInTransaction?(
		db: Database,
		requestId: string,
		receipt?: Receipt,
	): AnswerAdoption | null;
	/** Reconciles the process's observations with the caller's terminal state on commit. */
	noteAnswerEndInTransaction?(
		db: Database,
		subject: string,
		purpose?: Purpose,
	): void;
	/**
	 * Accepts a pending answer request whose answer the host fixed itself, so no model answer was adopted: the
	 * request is `accepted` with no accepted attempt (that absence is the record; earlier rounds of the run may
	 * have left unaccepted attempts), and what stands on it (speech) proceeds as for a model answer. false: not a
	 * pending answer request that is still allowed, or an attempt of it was already accepted.
	 */
	acceptHostAnswerInTransaction?(db: Database, requestId: string): boolean;
	/** Check a control receipt before delegation without adopting an answer. */
	validateReceiptInTransaction?(db: Database, receipt: Receipt): boolean;
	validRequest?(id: string): boolean;
	/** Whether this screen is the one that plays sound (spec tts-single-lane §4.2). */
	isPlaybackScreen?(screenId: string): boolean;
	onPlaybackScreenChanged?(listener: () => void): () => void;
	validInTransaction?(db: Database, id: string): boolean;
	skipInTransaction?(db: Database, subject: string, purpose: Purpose): void;
}

/** Operations for planning an authorized user action and adopting its result. */
export type PlanningInference = Pick<
	InferencePort,
	"captureUserControlInTransaction" | "executeControl" | "acceptInTransaction"
>;

const exchangeSchema = z.object({
	connectionId: z.string(),
	model: z.string(),
	started: z.number(),
	httpStatus: z.number().optional(),
	errorCode: z.string().optional(),
	errorMessage: z.string().optional(),
	operation: z.string().optional(),
	speechVoice: z.string().optional(),
	speechCredit: z.string().optional(),
});
export const usageSchema = z.object({
	id: z.string(),
	requestId: z.string(),
	subject: z.string(),
	purpose: z.enum(["llm", "asr", "tts"]),
	source: z.string(),
	model: z.string(),
	status: z.string(),
	reason: z.string().nullable(),
	started: z.number(),
	ended: z.number().nullable(),
	accepted: z.number(),
	inputTokens: z.number().nullable(),
	outputTokens: z.number().nullable(),
	/** Who billed the attempt (`BillingPath`); null for attempts recorded before it was kept. */
	billingPath: z.string().nullable().optional(),
	providerDetails: z.array(exchangeSchema).optional(),
});
export type Usage = z.infer<typeof usageSchema>;
const lastAcceptedEntrySchema = z.object({
	source: z.string(),
	model: z.string().nullable(),
	billingPath: z.string().nullable().optional(),
});
export const lastAcceptedSchema = z.object({
	llm: lastAcceptedEntrySchema.nullable(),
	asr: lastAcceptedEntrySchema.nullable(),
	tts: lastAcceptedEntrySchema.nullable(),
});
export const larmDetailsSchema = z.object({
	profile: z.string(),
	connectionId: z.string().optional(),
	providers: z.array(
		z.object({
			name: z.string(),
			model: z.string(),
			baseUrl: z.string(),
			protocol: z.string(),
		}),
	),
});
export const larmProfilesSchema = z.array(
	z.object({ profile: z.string(), model: z.string().nullable() }),
);
/** `GET /api/inference/connections/:id/models`: the models a saved agent connection offers, read at run time. */
export const connectionModelsSchema = z.object({
	models: z.array(
		z.object({
			id: z.string(),
			displayName: z.string(),
			inputModalities: z.array(z.enum(["text", "image"])).optional(),
			purpose: z.enum(["asr", "tts"]).optional(),
			speech: z
				.object({
					supported: z.boolean(),
					reason: z.string().nullable(),
					voices: z.array(z.string()),
					languages: z.array(z.string()),
					voiceRequired: z.boolean(),
					languageRequired: z.boolean(),
					voiceDefault: z.string().nullable(),
					languageDefault: z.string().nullable(),
					voiceSelectable: z.boolean(),
					languageSelectable: z.boolean(),
				})
				.optional(),
			/** Input context window; null when the provider does not report one (subscription: learned after the first turn). */
			contextWindow: z.number().int().positive().nullable(),
			/**
			 * The thinking levels this model accepts, in the provider's order, and the level it runs at when none is
			 * named (null when the catalog gives none). Absent: the catalog says nothing about thinking levels.
			 * An empty `efforts` list: the model has no level to choose.
			 */
			reasoning: z
				.object({
					efforts: z.array(reasoningEffortSchema),
					default: reasoningEffortSchema.nullable(),
				})
				.optional(),
		}),
	),
	/** What the connection's credential resolved to; doubles as the connection test. */
	account: z.object({
		auth: z.enum(["subscription", "api-key"]),
		subscriptionType: z.string().nullable(),
	}),
});
export type ConnectionModels = z.infer<typeof connectionModelsSchema>;
export * from "./context-render";
export * from "./context-budget";
/** HTTP status of each code the screen presence report throws. */
export const errorStatus = {
	screen_presence_capacity: 429,
	screen_presence_expired: 409,
} as const satisfies Record<string, HttpErrorStatus>;
export * from "./screen-presence";

export * from "./image-input";

/** The host discarded the input of a retained answer and will prepare it again. */
export class StaleAnswerInput extends Error {
	constructor() {
		super("memory_stale");
	}
}
