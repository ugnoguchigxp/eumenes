import { z } from "zod";
export {
	monitoringSnapshotSchema,
	monitoringEventsSchema,
	monitoringEventSchema,
} from "./monitoring-v1";
export type { MonitoringEvent, MonitoringObservation } from "./monitoring-v1";
import {
	chatInputSchema,
	type ChatInput,
	type ChatMessage,
} from "./chat-input";
export * from "./chat-input";
export { analysisRecordSchema, perceptionOptions } from "./visual-perception";
export type { AnalysisCreate, AnalysisRecord } from "./visual-perception";
export {
	imageArtifactId,
	imageArtifact,
	imageArtifactDelete,
	imageLibrary,
} from "./image-library";
import type { HttpErrorStatus } from "../../../infrastructure/http";
export type Capability = "llm" | "asr" | "tts";
export type LarmExchange = {
	operation?: string;
	connectionId: string;
	model: string;
	started: number;
	httpStatus?: number;
	errorCode?: string;
	errorMessage?: string;
	speechVoice?: string;
	speechCredit?: string;
};
import type {
	NativeTool,
	NativeToolCall,
} from "../../../infrastructure/chat-stream";
import type { ObserveModelInput } from "../../../infrastructure/model-input";
export type LarmCallOptions = {
	onGeneration?: (event: "started" | "output_limit") => void;
	observeInput?: ObserveModelInput;
	/** Independent control without cross-agent preemption. A delegated task can use the subagent lane. */
	independent?: true | "subagent";
	/** Host agent identity, independent of LARM connection ids and Provider credentials. */
	agentSession?: {
		conversationId: string | null;
		agentId: string;
		branchId?: string;
	};
	/** OpenAI input-cache identity; the connection manager supplies an opaque stable value. */
	promptCacheKey?: string;
	/** The attempt's own time limit when longer than usual: the stuck-stream guard is never shorter. */
	attemptMs?: number;
	/** Cloud agents call it on every piece of output, shown or not (a tool call being written): the attempt is alive. */
	onProgress?: () => void;
	/** One-off synthesis values; reuse the claimed connection. Undefined style explicitly resets it. */
	speechOverride?: {
		voice?: string;
		style?: string;
		speed?: number;
		pitchScale?: number;
		intonationScale?: number;
	};
	/**
	 * Session lifetime of this call, set by the caller (independent of the output mode):
	 * `main` the conversation agent's answer, `subagent` one task (requires `taskId`), `auxiliary` a one-shot call.
	 * Helper calls on LARM use their own connections, one per instruction prefix (see `createHelperConnections`).
	 */
	sessionRole?: "main" | "subagent" | "auxiliary";
	/**
	 * `auxiliary` only: background work on the conversation's prompt. It runs on the conversation's connection (the
	 * shared prefix is in its cache) and yields: a conversation call aborts it (`larm_preempted`).
	 */
	onConversation?: true;
	/**
	 * `auxiliary` only: the host's own background work on a connection of its own. It yields like a call on the
	 * conversation's prompt: a call made for the user aborts it (`larm_preempted`); LARM infers one call at a time.
	 */
	yields?: true;
	/** With `onConversation`: a read-ahead whose output ends at its bound by design; that end is not a failure. */
	readAhead?: true;
	/** How much the model thinks first: the saved level (one of the settings contracts' `larmReasoningEfforts`). */
	reasoning?: string;
	/** `subagent` only: the task whose calls share one agent session. */
	taskId?: string;
	/** ASR only: the language code the transcription is fixed to. */
	asrLanguage?: string;
	/**
	 * ASR only: a transcript the provider reports in any other language (lower-case code or English name)
	 * is noise and comes back empty.
	 */
	asrAcceptedLanguages?: string[];
	tools?: NativeTool[];
	/**
	 * `required`: the provider must call one of `tools`. Default: it may answer in text.
	 */
	toolChoice?: "required";
	onToolCalls?: (calls: NativeToolCall[]) => void;
	maxOutputTokens?: number;
	/** Internal control calls only: JSON-object generation at temperature zero. */
	jsonOutput?: boolean;
	/** Optional schema constraint for internal JSON control calls; host validation remains required. */
	jsonSchema?: Record<string, unknown>;
	/** Logical offered functions are represented by the output schema rather than the native tools field. */
	toolOutputFormat?: "json-schema";
	contextPolicy?: "exact";
	/**
	 * `exact` only: where the adopted history sits in the host-fixed list (the first `instructionCount` messages are
	 * instructions, then `historyCount` user/assistant messages). If the list is over the window, the oldest of
	 * these are dropped first; without it nothing is dropped. The first `protectedCount` of them hold `## Memory` and
	 * are never dropped: the oldest exchanges go from after them. With `preserveHistory`, the caller owns compaction.
	 */
	history?: {
		instructionCount: number;
		historyCount: number;
		protectedCount?: number;
		preserveHistory?: true;
	};
	onExchange?: (exchange: LarmExchange) => Promise<void>;
	speechVoice?: string;
	/** Opt in for a single clause. PCM replaces the WAV payload. */
	pcm?: {
		transport: "websocket" | "http";
		write: (bytes: Uint8Array) => void;
		sent?: () => void;
		drain?: (pending: Promise<void>) => void;
	};
	intonationScale?: number;
	speed?: number;
	pitchScale?: number;
};
const catalogCheckSchema = z.discriminatedUnion("state", [
	z.object({ state: z.literal("checking") }),
	z.object({ state: z.literal("reachable") }),
	z.object({ state: z.literal("failed"), error: z.string() }),
]);
export type LarmStatus = {
	chatInput?: ChatInput;
	state: "unconfigured" | "idle" | "ready" | "connecting" | "failed";
	capabilities: Capability[];
	error?: string;
	/** A read-only check of the saved profile before a conversation owns a lease. */
	catalogCheck?: z.infer<typeof catalogCheckSchema>;
};
import type { TtsVoices } from "./voices";
export { fixedControls, ttsVoicesSchema, type TtsVoices } from "./voices";
/** One bounded mono 16 kHz s16le capture. null is the recorder's explicit end. */
export type AsrStream = {
	read(signal: AbortSignal): Promise<Uint8Array | null>;
	update(text: string, kind: "partial" | "correction" | "segment"): void;
};
export interface LarmPort {
	embed?: import("../service/embedding-contract").Embed;
	/** An explicitly ended task releases only its sub-agent connections, after active borrowers finish. */
	releaseTaskSession?(taskId: string): Promise<void>;
	decisionModel?(): string | null;
	/**
	 * The context window (tokens) of the LLM provider of the lease held now; null when no lease is held (the
	 * window is part of the provider's claim, and a claim is made only to serve a call).
	 */
	llmContextWindow?(): number | null;
	/** The speaking-attitude judge of the agent's own answer (the conversation's port only). */
	judge?(
		state: Record<string, string>,
		questions: Record<
			string,
			{ type: "choice"; instructions: string; criteria: Record<string, string> }
		>,
		signal: AbortSignal,
	): Promise<unknown>;
	voices?(signal: AbortSignal): Promise<TtsVoices>;
	status(): LarmStatus;
	onChange?(listener: () => void): () => void;
	inspect?(): {
		profile: string;
		decisionModel?: string | null;
		connectionId?: string;
		bootEpoch?: string;
		agentConnections?: Array<{
			conversationId: string | null;
			agentId: string;
			branchId?: string;
			role: "main" | "sub";
			requestedTokens: number;
			client: string;
			connectionId?: string;
			bootEpoch?: string;
			state: LarmStatus["state"];
		}>;
		providers: Array<{
			name: Capability;
			model: string;
			baseUrl: string;
			protocol: string;
		}>;
	};
	probe?(signal: AbortSignal): Promise<void>;
	/** Checks the selected LLM catalog entry without opening a connection. */
	checkLlmProfile?(signal: AbortSignal): Promise<{ model: string }>;
	/** Read-only catalog. Curation can explicitly select dedicated profiles. */
	conversationProfiles?(
		signal: AbortSignal,
		purpose?: "curation",
	): Promise<Array<{ profile: string; model: string | null }>>;
	connect(): Promise<void>;
	/** Repeats the existing Profile request while the main chat has a live UI owner. */
	retain?(active: boolean): void;
	prepareVoice?(signal: AbortSignal): Promise<void>;
	answerStream?(
		messages: ChatMessage[],
		signal: AbortSignal,
		onDelta: (text: string) => void,
		options?: LarmCallOptions,
	): Promise<string>;
	answer(
		messages: ChatMessage[],
		signal: AbortSignal,
		options?: LarmCallOptions,
	): Promise<string>;
	transcribeStream?(
		source: AsrStream,
		signal: AbortSignal,
		options?: LarmCallOptions,
	): Promise<string>;
	transcribe(
		wav: Uint8Array,
		signal: AbortSignal,
		options?: LarmCallOptions,
	): Promise<string>;
	speak(
		text: string,
		signal: AbortSignal,
		options?: LarmCallOptions,
	): Promise<Uint8Array>;
	/**
	 * Ends the port. `keepConnection` (host shutdown) leaves the connections to LARM's expiry so a restarted host
	 * gets them back with their input cache; otherwise they are released.
	 */
	close(options?: { keepConnection?: true }): Promise<void>;
}

const larmStatusSchema: z.ZodType<LarmStatus> = z.object({
	state: z.enum(["unconfigured", "idle", "ready", "connecting", "failed"]),
	capabilities: z.array(z.enum(["llm", "asr", "tts"])),
	chatInput: chatInputSchema.optional(),
	error: z.string().optional(),
	catalogCheck: catalogCheckSchema.optional(),
});
/** The status of a server whose services are up (spec server-listen-first-startup 2026-11-07 §5). */
export const readyStatusSchema = z.object({
	service: z.string(),
	phase: z.literal("ready"),
	larm: larmStatusSchema,
});
/** `/api/status`: while the services start the server only says so; then the LARM status follows. */
export const statusResponseSchema = z.discriminatedUnion("phase", [
	z.object({ service: z.string(), phase: z.literal("starting") }),
	readyStatusSchema,
]);
export type StatusResponse = z.infer<typeof statusResponseSchema>;

/** HTTP status of each error code this domain throws; merged by `api/application/error-status.ts`. */
export const errorStatus = {
	on_demand_busy: 409,
	larm_base_url_unconfigured: 409,
	larm_provider_host_mismatch: 502,
} as const satisfies Record<string, HttpErrorStatus>;

export {
	trackId,
	trackQuery,
	trackQueryParams,
	musicTrack,
	musicTracks,
	musicTags,
	type TrackQuery,
} from "./music-library";
export { musicProviders, musicGenerationInput } from "./music-generation";
export * from "./capacity";

export * from "./video";
export {
	vectorizationLimits,
	vectorizationOptions,
	vectorizationResponse,
} from "./image-vectorization";
