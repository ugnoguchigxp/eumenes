import type { Database } from "bun:sqlite";
import { z } from "zod";

/** The one queue job kind of the steward: one job is one step, one inference. */
export const STEWARD_KIND = "steward.step.v1";
export const STEWARD_SCOPE = "steward";
export const STEWARD_RESOURCE = "inference.aux";
export const LOCAL_CURATION_RESOURCE = "inference.curation";
const curationBacklogSchema = z.object({
	count: z.number().int().nonnegative(),
	oldestAt: z.string().nullable(),
});
export const localCurationStatusSchema = z.object({
	reason: z.enum([
		"disabled",
		"unconfigured",
		"idle",
		"checking",
		"ready",
		"foreground_busy",
		"authorization_required",
		"profile_unavailable",
		"capacity_unavailable",
		"connection_unavailable",
	]),
	model: z.string().nullable(),
	lastModel: z.string().nullable(),
	active: z.boolean(),
	extraction: curationBacklogSchema.nullable(),
	history: curationBacklogSchema
		.extend({ hasRevisits: z.boolean() })
		.nullable(),
	uncheckedReview: z.boolean(),
	memoryReview: curationBacklogSchema.optional(),
	holds: z
		.array(
			z.object({
				step: z.enum([
					"curate-world",
					"review-world",
					"curate-topics",
					"review-memory",
				]),
				count: z.number().int().nonnegative(),
				reason: z.string(),
				oldestAt: z.string().nullable(),
			}),
		)
		.default([]),
});
/** The closure delete asks no model: it holds no inference slot, a resource of its own. */
export const FORGET_RESOURCE = "steward.forget";

const stepIds = [
	"curate-memory",
	"curate-goals",
	"curate-world",
	"curate-topics",
	"review-world",
	"review-memory",
	"forget-closure",
] as const;
export type StepId = (typeof stepIds)[number];
/** The steps that ask the model once (a unit of their own prompt), and the closure delete of a forget, which asks none. */
export type ClosureStepId = Extract<StepId, "forget-closure">;
export type LlmStepId = Exclude<StepId, ClosureStepId>;
/**
 * `requests` is the unit of `curate-memory` and `curate-goals` whatever woke it: the user's explicit requests, the
 * conversation's new events (`targets.seqs`), or both.
 */
const unitKinds = [
	"requests",
	"world_events",
	"forget",
	"topics",
	"world_review",
	"memory_review",
] as const;
export type UnitKind = (typeof unitKinds)[number];
/**
 * Which open unit a conversation may hold at once: the steps that read the conversation (its explicit requests and
 * its new events), the World curation (the events World received), and the closure delete of a forget
 * (`maintenance`, under the `FORGET_KEY` pseudo conversation).
 */
export const unitSlots = [
	"reflect",
	"world",
	"maintenance",
	"topics",
	"world-review",
	"memory-review",
] as const;
export type UnitSlot = (typeof unitSlots)[number];
export type UnitState = "open" | "applied" | "stale" | "failed";

/**
 * `withdraw` takes back a request that was not applied yet (the user changed their mind); an applied forget is
 * never undone.
 */
export const requestKinds = [
	"forget",
	"remember",
	"correct",
	"goal",
	"withdraw",
] as const;
export type RequestKind = (typeof requestKinds)[number];
/**
 * A correction, forget or suppression that names no short reference (the user described the target in words): the
 * agency alone resolves the target. The shape of dialogue's `MemoryTargetRequest`, written out here because the steward
 * does not look up at dialogue.
 */
export type TargetRequest = {
	agent?: import("../../memory/contracts").AgentFactTarget;
	conversationId: string;
	/** The run that asked. */
	runId: string;
	kind: "correct" | "forget" | "suppress";
	what: string;
	detail?: string;
	/** The user's messages of the run, newest last. */
	messageIds: readonly string[];
	quote?: string;
	memory?: {
		text: string;
		polarity?: "affirmed" | "negated";
		validFrom?: string;
		validUntil?: string;
	};
	/** The action's key: the steward request's id for a forget. */
	requestId: string;
};
/** What the inbox keeps a request as: the conversation agent's kinds and the agency's `suppress`. */
export type StoredRequestKind = RequestKind | "suppress";
/**
 * A request waits as `pending` from the moment the conversation agent's action is committed. `excluded` is a forget
 * whose targets were excluded at once and wait for the closure delete (the redesign, section 9.2).
 */
export type InboxState = "pending" | "excluded" | "done" | "none";
/** The conversation key the closure delete's units and decisions are kept under (it has no conversation). */
export const FORGET_KEY = "steward:forget";
/** The conversation key the removed sleep layer kept its units and decisions under; old rows remain. */
export const SLEEP_KEY = "steward:sleep";
/** How a conversation run ended (the dialogue tells the steward, which only takes it as a reason to look again). */
export type RunEnd =
	"completed" | "failed" | "interrupted" | "cancelled" | "stale";
/** What the application knows of a run: `active` is still running; an unknown run is `stale`. */
export type RunLookup = "active" | RunEnd;

/** The conversation agent's memory tool `request` input (dialogue validates it and calls the steward directly). */
const WHAT_MAX_CHARS = 500;
const DETAIL_MAX_CHARS = 1000;
export const memoryRequestInput = z.strictObject({
	kind: z.enum(requestKinds),
	what: z.string().trim().min(1).max(WHAT_MAX_CHARS),
	detail: z.string().trim().max(DETAIL_MAX_CHARS).optional(),
});
export type MemoryRequestInput = z.infer<typeof memoryRequestInput>;

export const payloadSchema = z.object({
	unitId: z.string().min(1),
	localCuration: z.literal(true).optional(),
});
export type StewardPayload = z.infer<typeof payloadSchema>;

// ---- limits (section 2.3, 2.4) ----

/** Events one step reads, and the input bytes they and the requests' source messages may fill together. */
export const EVENTS_PER_UNIT = 8;
export const UNIT_INPUT_BYTES = 16 * 1024;
export const REQUESTS_PER_UNIT = 8;
/** One message handed to the steward: longer ones keep the head and the tail. */
export const MESSAGE_HEAD_BYTES = 4096;
export const MESSAGE_TAIL_BYTES = 2048;
export const MESSAGE_MAX_BYTES = MESSAGE_HEAD_BYTES + MESSAGE_TAIL_BYTES;
/** Failed units over the same target after which the target is given up (section 2.3). */
export const MAX_FAILURES = 3;
export const DECISIONS_PER_CONVERSATION = 1000;
/** Closed units kept per conversation. */
export const UNITS_PER_CONVERSATION = 300;
/** A step the conversation took its connection from waits this long before it is made again (it is not a failure). */
export const PREEMPTED_WAIT_MS = 15_000;
/** Waits before a failed target is tried again (indexed by earlier failures). */
export const RETRY_DELAYS_MS = [0, 15_000, 60_000] as const;
/** The wait before the first retry of a step whose inference request could not be taken, and its ceiling (it doubles). */
export const CAPTURE_RETRY_MS = 30_000;
export const CAPTURE_RETRY_MAX_MS = 5 * 60_000;
/**
 * The control request's deadline and output cap (inference allows a structured request 300 s and 1500 tokens).
 * LARM thinks on top of the cap (inference adds 10,000 tokens for it) at about 45 tokens/s: the deadline lets it
 * finish. The cloud fallback reserves up to 60 s of the deadline.
 */
export const INFERENCE_MS = 300_000;
/** One comparison has a total generation bound inclusive of reasoning. */
export const MEMORY_REVIEW_MS = 90_000;
export const MAX_OUTPUT_TOKENS = 1200;
export const MAX_OUTPUT_BYTES = 32 * 1024;
/** The queue deadline of a job: it covers waiting behind earlier jobs, the call (`INFERENCE_MS`) and a retry. */
export const JOB_DEADLINE_MS = 15 * 60_000;

// ---- ports the application provides (queue and inference are lower than the steward's callers) ----

/** A message of a step's call. */
export type ChatMessage = {
	role: "system" | "user" | "assistant";
	content: string;
};
/**
 * A call on the conversation's prompt (the ContextWindow layout specification, section 8.2): it runs on the
 * conversation's connection, so the shared prefix is read from the cache, and it yields to the conversation (`larm_preempted`).
 */
export type ConversationSession =
	| {
			sessionRole: "auxiliary";
			onConversation: true;
			agentSession: {
				conversationId: string;
				agentId: string;
				branchId?: string;
			};
	  }
	/** A call on a connection of its own: the host's own background work, it yields to calls made for the user. */
	| {
			sessionRole: "auxiliary";
			yields: true;
			limitIncludesReasoning?: true;
			onGeneration?: (event: "started" | "output_limit") => void;
	  };
export interface ControlReceipt {
	requestId: string;
	attemptId: string;
	value: string | Uint8Array;
	model?: string;
}
export type ControlAdoption = {
	requestId: string;
	attemptId: string | null;
	connectionId: string | null;
};
export interface InferencePort {
	/** Includes user input while it waits for a writer, before a conversation run exists. */
	foregroundBusy(): boolean;
	bindAnswerAuthorityInTransaction?(
		db: Database,
		requestId: string,
		authority: (db: Database) => "running" | "ended" | ControlAdoption,
	): boolean;
	prepareAnswerAdoptionInTransaction?(
		db: Database,
		requestId: string,
		receipt: ControlReceipt,
	): ControlAdoption | null;
	captureBackgroundControlInTransaction(
		db: Database,
		input: {
			taskId: string;
			decisionId: string;
			authorityEpoch: number;
			executionGeneration: number;
			deadline: number;
			taskDeadline: number;
			maxOutputTokens: number;
			/**
			 * "conversation": keep the conversation's own route (cloud allowed) instead of forcing the local one;
			 * `{ resourceId }`: that saved cloud LLM resource.
			 */
			route?: "conversation" | "curation" | { resourceId: string };
			/** The output schema goes to the provider as a strict schema. */
			structuredOutput?: boolean;
		},
	): string;
	executeControl(
		requestId: string,
		messages: ChatMessage[],
		signal: AbortSignal,
		control?: { instructions: string; outputSchema: unknown },
		session?: ConversationSession,
	): Promise<ControlReceipt>;
	acceptInTransaction(db: Database, receipt: ControlReceipt): boolean;
	rejectControlInTransaction(
		db: Database,
		receipt: ControlReceipt,
		code: string,
	): void;
	cancelRequestsInTransaction(db: Database, requestIds: string[]): void;
	flushCancelledRequests(requestIds: string[]): void;
	/** Output tokens of a text, when the application can count them. */
	countControlTokens?(messages: ChatMessage[]): number | null;
}
export interface QueuePort {
	openJobForResourceInTransaction(
		db: Database,
		resource: string,
	): string | null;
	resourceInUse(resource: string): boolean;
	cancelInTransaction(db: Database, id: string, reason: string): unknown;
	flushCancellations(ids: string[]): void;
	enqueueInTransaction(
		db: Database,
		input: {
			scope: string;
			kind: string;
			dedupeKey: string;
			payload: unknown;
			subjectRef: string;
			lane: "background";
			resourceKey: string;
			concurrencyKey: string;
			maxAttempts: number;
			availableAtMs?: number;
			deadlineAtMs: number;
		},
	): { job: { id: string }; fresh: boolean };
	/** The job's queue state (`running` while its step executes); null when the job is gone. */
	getInTransaction(db: Database, id: string): { state: string } | null;
}
/** The queue's handler contract, restated for the one handler the steward registers. */
type StewardJobClaim<P> = {
	jobId: string;
	generation: number;
	attempt: number;
	payload: P;
};
type StewardSettleOutcome<O> =
	| { type: "success"; result: O; resultRef?: string }
	| { type: "retry"; errorCode: string; availableAtMs: number }
	| { type: "failed"; errorCode: string }
	| { type: "expired" }
	| { type: "interrupted"; errorCode: string };
export interface StewardJobHandler<P, I, O> {
	kind: string;
	payloadVersions: readonly number[];
	schema: z.ZodType<P>;
	recovery: "replay_safe" | "interrupt";
	resourceKey?: string;
	prepareInTransaction(
		tx: Database,
		claim: StewardJobClaim<P>,
	): { status: "ready"; input: I } | { status: "stale"; reason: string };
	execute(
		input: I,
		context: {
			signal: AbortSignal;
			jobId: string;
			attempt: number;
			generation: number;
		},
	): Promise<O>;
	classify?(error: unknown): "retry" | "fail";
	settleInTransaction(
		tx: Database,
		claim: StewardJobClaim<P>,
		input: I | null,
		outcome: StewardSettleOutcome<O>,
	): "applied" | "stale" | { status: "failed"; errorCode: string };
	cancelInTransaction(
		tx: Database,
		job: { jobId: string; subjectRef: string | null; payload: P },
		reason: string,
	): void;
}

// ---- read model ----

const decisionSchema = z.object({
	id: z.number(),
	conversationId: z.string(),
	jobId: z.string(),
	step: z.enum(stepIds),
	createdAt: z.string(),
	/** The normalized output; null for a step that was not adopted, and after a forget touched it. */
	output: z.unknown(),
	results: z.unknown(),
	windowVersionBefore: z.number().nullable(),
	windowVersionAfter: z.number().nullable(),
	durationMs: z.number().nullable(),
	outputTokens: z.number().nullable(),
	errorCode: z.string().nullable(),
});
export type DecisionDto = z.infer<typeof decisionSchema>;
export const decisionsResponseSchema = z.object({
	items: z.array(decisionSchema),
});
export const decisionsQuerySchema = z.object({
	conversationId: z.string().min(1).max(120),
	limit: z.coerce.number().int().min(1).max(200).optional(),
});
export const eventsQuerySchema = z.object({
	conversationId: z.string().min(1).max(120),
});
export const activityQuerySchema = eventsQuerySchema;

/**
 * What the steward does in a conversation now (`GET /api/steward/activity`): the slots whose job runs, and per slot
 * the failure its last closed unit ended in (a yield of LARM to the conversation is not a failure).
 */
export const stewardActivitySchema = z.object({
	running: z.boolean(),
	slots: z.array(z.enum(unitSlots)),
	errors: z.array(
		z.object({
			slot: z.enum(unitSlots),
			step: z.enum(stepIds),
			code: z.string(),
			at: z.string(),
		}),
	),
});
export type StewardActivity = z.infer<typeof stewardActivitySchema>;

/** The diagnostic text of the steward's failures in a conversation (`GET /api/steward/error-report`). */
export const stewardErrorReportSchema = z.object({ text: z.string() });
