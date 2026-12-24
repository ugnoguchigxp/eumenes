import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { WorkSource } from "../repository/work-intake";
import type { ConversationService } from "../../conversation";
import type { CallSession, DialogueInference } from "../../inference";
import type { QueueService } from "../../queue";
import type { MemoryService } from "../../memory";
import type { PreparedMemory } from "./memory-window";
import type { ContinuityService } from "../../continuity";
import {
	RESEARCH_BUDGET,
	type AgentRuntime,
	type AnswerTicket,
} from "../../agent-runtime";
import type {
	Addressee,
	GuidanceLanguage,
	AgencyLayerPort,
	MemoryTargetPort,
	ConversationAgentPort,
	Run,
	SpecialistPort,
	StewardPort,
	RunViewing,
	WorldContextPort,
} from "../contracts";

import type { MusicPort } from "../contracts/music";
import type { ImagePort } from "../contracts/image";
import type { ObjectRecognitionPort } from "../contracts/object-recognition";
import type { ConversationHarness } from "./harness";
import type { ResourceAccess, ResourceLedger } from "./resource-ledger";
import type { ChatImage } from "../../inference";
import type { ToolchainCard } from "../../capabilities";
/** A host receipt does not imply the client has finished displaying a screen. */
export const DISPLAY_RECEIPT =
	"直前の操作: 画面の表示要求は送信済み。返事待ちではありません。";
export const GENERATE_KIND = "dialogue.generate";
/** One turn of a specialist session: the user talks to the toolchain's specialist directly. */
export const SPECIALIST_KIND = "dialogue.specialist_turn";
/** The generation job. */
export type GeneratePayload = {
	runId: string;
	/** The earlier generation of this run committed actions and was not adopted (section 13). */
	notAdopted?: boolean;
	/** A host line the generation reads before it answers (a session switch the user must confirm). */
	commandNote?: string;
	/**
	 * Set when a specialist handed the user's request back (out of its scope): the host line the
	 * main agent reads before it answers. Unlike a command note it leaves the toolchain offer on.
	 */
	specialistHandoff?: string;
};
/** `epoch` fixes the addressee the turn was accepted for; `request` is the first turn's handed-over request. */
export type SpecialistTurnPayload = {
	runId: string;
	epoch: number;
	request?: string;
	guidanceLanguage?: GuidanceLanguage;
	/** The turn is written again once because what it read was forgotten meanwhile (§4.2). */
	readRetry?: true;
};
export const PROMPT_TARGET_KIND = "dialogue.prompt";
export const DEFAULT_DEADLINE_MS = RESEARCH_BUDGET.rootMilliseconds;
export const TERMINAL = ["completed", "failed", "cancelled", "interrupted"];

export type ChatMessage = {
	role: "system" | "user" | "assistant";
	content: string;
	attachments?: import("../../conversation/contracts").Attachment[];
	sourceMessageId?: string;
	images?: ChatImage[];
};

/** What the last message of a generation answers: the pending utterances, or a host notice. */
export type FinalMessage =
	| {
			kind: "utterances";
			/** The pending user utterances it shows, in receipt order. */
			seqs: number[];
			messageIds: string[];
	  }
	| { kind: "fixed" };

/** What a generation's prepare fixes, inside the claim transaction. */
/** The host's records a routed turn chooses on, fixed at the claim (the local harness rebuild plan, sections 4.3–4.4). */
export type RoutedInput = {
	/** `## Memory` as the talk turn shows it (the user's own words only), when it shows any item. */
	memory: string | null;
	/** The user's earlier utterances in the talk turn's window, oldest first (cut to their head): what a request may point to. */
	earlier: string[];
	/** `## State` of the choice calls: now, the session work and what is presented. */
	state: string;
	/** The agent's last words, for 「それ」「さっきの」 (cut to their head). */
	previousReply: string | null;
	/** Recent delivered lines from this conversation that can supply the scope of the work. */
	workHistory?: { id: string; beforeClose: boolean }[];
	/** Title only, for resolving an explicit request to reopen the last closed screen. */
	closedScreenTitle?: string;
	/** A display request on the preceding reply, independent of the Web client's current view. */
	displayRequested?: string;
	/** The request the agent asked about when that question was the last thing said, shortly before. */
	asked: { request: string } | null;
	/** The resources `## State` names (`a<n>`): the only ones a choice may hand over with its request. */
	resources: string[];
	/** Host-issued observations available for a repair request. */
	diagnosticRefs?: string[];
	/**
	 * The toolchain a hand-over waits for the user's word on, because a suspended work is unsaved (`## State` says
	 * 別の作業への切替の確認待ち): only its branch may carry `resolveUnsaved`.
	 */
	switching: string | null;
	/** The item the waiting hand-over changes (`switching`'s target): the discard hands over to the same one. */
	switchTarget?: string | null;
};

export interface GenerateInput {
	selfContext?: import("./agent-self").SelfContext;
	/** Intake's inference request, used only for preparing the two conversation threads. */
	intakeRequestId?: string;
	limits: import("./summary-format").WorkingLimits;
	/** Fits this turn's final messages, including the agency's state and any tool exchanges added meanwhile. */
	fitHistory?: import("./answer-budget").FitHistory;
	codexLog?: {
		history: (string | null)[];
		current: string[];
		imageSource?: string;
	};
	/** Previously presented candidates still callable for this conversation. */
	offers?: import("./conversation-offers").ConversationOffer[];
	/** A prepared prompt with live artifact controls is valid for this reporting session. */
	screenScope?: Pick<
		import("../contracts").ScreenObservation,
		"artifactRevisionId" | "sessionId"
	>;
	/** Passed only to the model calls that produce this reply. */
	observeInput?: import("../../inference/contracts").CallSession["observeInput"];
	runId: string;
	/** The run's own input message (the user's request a later generation of the run still acts for). */
	inputMessageId: string;
	/** The newest event seq when it was prepared: what this generation appends comes after it. */
	lastSeq: number;
	/** The generation's queue job: the parent of an agent task it starts. */
	jobId: string;
	revision: number;
	conversationId: string;
	requestId?: string;
	storedAnswer?: true;
	/** The harness this run is composed and called with, chosen when it was prepared and kept to its end. */
	harness: ConversationHarness;
	/**
	 * The system part, `## Memory`, the recent conversation, then the last message (`## State`,
	 * `## Host notice`, `## User`). Tool calls and results are added while it runs.
	 */
	messages: ChatMessage[];
	/** The texts of the pending utterances `## User` shows, in receipt order. */
	utterances: string[];
	/** What a routed turn's choice calls read besides the talk input (the local harness rebuild plan, section 4). */
	routed?: RoutedInput;
	final: FinalMessage;
	/** Why this generation runs (the utterances, a host note). */
	trigger: ReadonlyArray<Record<string, unknown>>;
	/**
	 * The sub-agent's answer this generation speaks about, consumed only when the generation is adopted: a report
	 * whose evidence changed meanwhile (a corrected or withdrawn source) is never adopted.
	 */
	agent?: AnswerTicket;
	/** The memory items `## Memory` shows: a memory read leaves them out. */
	memoryItemIds: string[];
	reviewedMemoryPeerIds?: readonly string[];
	reviewedMemoryRefs?: readonly string[];
	/** Read-only argument evidence captured at retrieval time, for this generation. */
	argumentMemory?: { itemIds: string[]; sources: string[] };
	/** Why the recent conversation was cut before this generation (section 6.1.1); null when it was not. */
	cut: string | null;
	/** The input's revision as drawn: a forget or a correction of what it shows meanwhile expires the generation. */
	inputRevision: number;
	/** The toolchain a hand-over waits for the user's word on (a suspended work is unsaved): offered without a search. */
	switching: ToolchainCard | null;
	/** Where the adopted history sits; the first `protectedCount` history messages (`## Memory`) are never dropped. */
	sessionContext: NonNullable<CallSession["context"]>;
	/** The memory window fixed at prepare time; re-checked in the adoption transaction. */
	memory?: PreparedMemory;
}
export interface Accept {
	/** Internal only: reuse an already published voice transcript, never accepted from the public submit API. */
	existingMessageId?: string;
	attachmentIds?: string[];
	requestId: string;
	conversationId: string;
	text: string;
	guidanceLanguage?: GuidanceLanguage;
	presentation?: "conversation" | "artifact";
	/** The toolchain a screen's form submit named: stored on the run, never offered to the main agent's selection. */
	toolchainId?: string;
	utteranceId?: string;
	sourceKind: Run["sourceKind"];
	scheduleId?: string;
	occurrenceId?: string;
	deadlineMs?: number;
	voiceSubject?: string;
	transcriptionRequestIds?: string[];
	/** The saved item the screen shows; kept with the run and shown to the main agent only if issued. */
	viewing?: RunViewing;
	/** The addressee the sender saw; checked in the acceptance transaction. */
	addressee?: Addressee;
	/** The input's shared files (`ResourceAccess.sharedFiles`), entered as `attached` and linked to its message. */
	sharedUris?: string[];
}
export type TerminalStatePortEvent = {
	seq: number;
	kind: "started" | "steered" | "stopped" | "completed" | "waiting";
	source: "request" | "queued_steer" | "manual";
	attemptId: string | null;
	reason: string | null;
	summary: string | null;
	files: string[];
};

export type TerminalStatePortSnapshot = {
	alive: boolean;
	activity: "working" | "idle" | "waiting" | null;
	activePrompt: string | null;
	recentEvents: TerminalStatePortEvent[];
};

/** Everything the dialogue service parts share: the injected ports. */
export type DialogueDeps = {
	avatarSelection?: (db: import("bun:sqlite").Database) => string;
	/** Only in-memory. The queue carries an opaque run ID, never an unclassified utterance. */
	openings?: Map<string, import("./opening-generation").OpeningGeneration>;
	/** Verified first choices, bound to accepted ordinary runs only. */
	openingIntents?: Map<
		string,
		{
			requestId: string;
			decision: Record<string, unknown> & { choice: string };
			sources: WorkSource[];
		}
	>;
	/** Enable the combined candidate only in an isolated acceptance run until it meets the operation criteria. */
	jointCodexIntake?: boolean;
	/** The screen each conversation's Web shows now (set by `createDialogueService`). */
	screens?: import("./screen-presence").ScreenPresence;
	externalOutput?: import("../contracts/external-output").ExternalOutputPort;
	store: SqliteStore;
	conversation: ConversationService;
	larm: DialogueInference;
	queue: QueueService;
	clock: () => string;
	id: () => string;
	/** The active short-term memory: the event log (the work results among it) and the notes. */
	continuity: ContinuityService;
	/** The resource registry and which kinds a toolchain makes; without it the conversation has no resources. */
	resources?: ResourceAccess;
	/** The conversation's resource ledger (`a<n>`); set by `createDialogueService` when `resources` is given. */
	resourceLedger?: ResourceLedger;
	memory?: MemoryService;
	/** Told in the transaction in which a run ends, after its exchange is in memory's ledger. */
	steward?: StewardPort;
	/** Resolves the target of a correction, forget or suppression that names no short reference (the agency). */
	memoryTargets?: MemoryTargetPort;
	agents?: AgentRuntime;
	music?: MusicPort;
	excalidraw?: ImagePort;
	image?: ImagePort;
	generatedImages?: import("./generated-images").GeneratedImagePort;
	objectRecognition?: ObjectRecognitionPort;
	toolchains?: import("../contracts/toolchains").ToolchainRoutingPort;
	artifactCatalog?: Pick<
		import("../../tool-runtime").ActionRequests,
		"artifactsInTransaction"
	>;
	worldContext?: WorldContextPort;
	debugDiagnostics?: ReturnType<
		typeof import("./debug-diagnostics").createDebugDiagnostics
	>;
	contextInputs?: ReturnType<
		typeof import("./context-inputs").createContextInputs
	>;
	diagnostics?: import("../contracts/diagnostics").DiagnosticsPort;
	/** The operational log file (`config.logFile`) the read tool `read_runs` reads warnings from; absent: none read. */
	logFile?: () => string | undefined;
	/** The agency layer: its assignments, state and notes. */
	agency?: AgencyLayerPort;
	/** The conversation agent that answers every generation. */
	conversationAgent: ConversationAgentPort;
	/** Session toolchains and their domain work; without it no specialist session exists. */
	specialist?: SpecialistPort;
	/** Direct Claude Code terminal snapshot and recent events for `## State`. */
	terminalState?: (
		tx: import("bun:sqlite").Database,
		conversationId: string,
		limit: number,
	) => TerminalStatePortSnapshot | null;
	/** Installed by the voice delivery owner; awaited after publishing, before any operation starts. */
	/** Plays the announcement; resolves with how much was heard (cut short by the user: partial), rejects when nothing was. */
	deliverAnnouncement?: (
		run: Run,
		signal: AbortSignal,
	) => Promise<"full" | "partial">;
};
