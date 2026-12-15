import type { Database } from "bun:sqlite";
import type { AttitudeDataset, VoiceAdoption } from "../../attitude-dataset";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { ActivityRecorder, LarmPort } from "../../larm";
import type {
	SpeechDelivery,
	SpeechPreparation,
} from "../../delivery/contracts";
import type { Connection, Resource, Settings } from "../../settings";
import type { SettingsService } from "../../settings";
import {
	type AsrStream,
	type ControlContract,
	type Messages,
	type SpeechOverride,
} from "../contracts";
import { type RequestRow } from "../repository";
import { type CallSessionRole } from "./attempt-record";
import type { CloudAgents } from "../adapters/cloud-agents";
import type { InferenceMemoryLedger } from "./memory-ledger";
import type { SpeechLane } from "./speech-lane";

export type InferenceOptions = {
	/** Agent SDK providers for connections whose kind is not openai-compatible. */
	cloudAgents?: CloudAgents;
	connectionModels?: import("./connection-models").ConnectionModelsService;
	/** Must use the selected model's tokenizer, including message framing. */
	countControlTokens?: (messages: Messages) => number | null;
	token?: string;
	/** Extra hosts that may receive provider credentials (from Config). */
	providerHosts?: readonly string[];
	fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
	larmFactory?: (s: Settings) => LarmPort;
	/**
	 * The host process: the saved LARM connection is held while it runs, under a client stable across restarts, and
	 * kept at shutdown, so LARM's input cache (which lives on the connection) outlasts idle time and restarts.
	 */
	keepLarmConnection?: true;
	/** Records attitude judge outcomes of the saved LARM connection (monitoring). */
	judgeActivity?: ActivityRecorder;
	localMs?: number;
	cloudMs?: number;
	decisionMs?: number;
	attitudeDataset?: AttitudeDataset;
	/** Rewrites text just before synthesis (e.g. pronunciation dictionary). */
	speechText?: (text: string) => string;
};
export type Running = {
	controller: AbortController;
	row: RequestRow;
	connection?: Connection;
	/** The call keeps its request for the host's retry (`retainRequest`): a revoked input is told, not failed. */
	retained?: true;
	done: Promise<void>;
	finish: () => void;
};
export type CollectionAdoption = {
	requestId: string;
	identity: NonNullable<SpeechPreparation["collection"]>;
	delivery: SpeechDelivery;
	voice?: VoiceAdoption;
};
/** The service-wide state an execution reads and updates. */
export type Env = {
	store: SqliteStore;
	ledger: InferenceMemoryLedger;
	settings: SettingsService;
	options: InferenceOptions;
	active: Map<string, Running>;
	cooldown: Map<string, number>;
	/** Speech synthesis takes turns here: one TTS request runs at a time. */
	speechLane: SpeechLane;
	asrLane: SpeechLane;
	collectionAdoptions: Map<string, CollectionAdoption>;
	contextWindows?: import("./snapshot-port").ContextWindows;
	port(s: Settings): LarmPort;
	resolve(
		row: RequestRow,
	): { resource: Resource; connection: Connection } | null;
	allowed(db: Database, row: RequestRow, connection?: Connection): boolean;
	prune(): void;
	isClosed(): boolean;
	/** Counts store commits; streaming re-checks authority only when it changes. */
	commitGeneration(): number;
	/** Tells the activity listeners that a request started or ended running. */
	touch?(): void;
};
type Selected = ReturnType<Env["resolve"]>;
export type Input = Messages | string | Uint8Array | AsrStream;
export function isCapture(input: Input): input is AsrStream {
	return (
		typeof input === "object" &&
		input !== null &&
		"read" in input &&
		"update" in input
	);
}
export const RECORDING_MS = 60_000;
export type Source = "larm" | "cloud";
/** Per-request state shared by the larm attempt and a cloud fallback attempt. */
export type Request = {
	pcm?: import("../contracts").SpeechPcm;
	draining?: Promise<void>;
	voiceOverride?: SpeechOverride;
	tools?: import("../../../infrastructure/chat-stream").NativeTool[];
	toolChoice?: "required";
	outputLimit?: number;
	toolCalls?: import("../../../infrastructure/chat-stream").NativeToolCall[];
	env: Env;
	row: RequestRow;
	input: Input;
	caller: AbortSignal;
	signal: AbortSignal;
	deadline: number;
	selected: Selected;
	running: Running;
	/** Returning `false` means the caller holds the piece unpublished (a later refusal can still retain the request). */
	onDelta?: (text: string) => void | false;
	preparation?: SpeechPreparation;
	control?: ControlContract;
	outputContract?: ControlContract;
	/** The call's session lifetime (llm only); written on every attempt row and passed to the provider. */
	session?: CallSessionRole;
	/** Why the previous attempt was abandoned (recorded on the next attempt). */
	reason: string | null;
	/** True once any answer text reached the caller: no silent fallback after that. */
	published: boolean;
	/** True once the caller's delta function threw: its refusal is not a provider failure, so no fallback follows. */
	deltaRefused: boolean;
};
