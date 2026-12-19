import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { Owner } from "../../capabilities/contracts";

/**
 * Typed domain adapters and the common execution envelope (spec §5.3–§6.4). The application
 * registers one adapter per domain (`adapter:timers@1`); the conversation command host and the
 * UI action ledger both execute through it, so adding a profile/SKILL/package/UI variant that
 * uses an existing adapter never edits a dispatcher.
 */

/** Where an operation comes from. The adapter never trusts an owner the client declares. */
export type AdapterOrigin =
	| {
			kind: "task";
			owner: Owner;
			runId: string;
			conversationId: string;
			messageId: string | null;
			execution: import("./task-execution").ChildExecution;
	  }
	| {
			kind: "conversation";
			owner: Owner;
			runId: string;
			conversationId: string;
			messageId: string;
	  }
	| {
			kind: "ui";
			scope: string;
			actionRequestId: string;
			targetRef?: string;
			/** The conversation the screen was open in, as the Web reported it (a hint to address notices, no authority). */
			conversationId?: string;
	  }
	/**
	 * A specialist-session turn (spec toolchain-specialist-dialogue 2026-10-17 §4). The host fixes
	 * the work; the adapter accepts the operation only while `runId` holds that work's turn.
	 */
	| {
			kind: "specialist";
			screen?: ScreenReport;
			sessionId: string;
			runId: string;
			conversationId: string;
			workRef: string;
	  };

type ResultRef = {
	owner: string;
	kind: string;
	id: string;
	schemaRef: string;
	revision?: number;
	digest?: string;
};
export type ReceiptRef = { owner: string; operationId: string; digest: string };

export type AdapterResult = {
	/** The domain receipt (e.g. TimerReceipt), stored and owned by the domain. */
	receipt: unknown;
	receiptRef: ReceiptRef;
	resultRefs: ResultRef[];
	/** true when the domain replayed an earlier identical request. */
	replay: boolean;
	/** Short projection handed to the conversation answer (never the full receipt body). */
	answerContext?: unknown;
	/** A session adapter can request the existing specialist handoff after this turn. */
	specialistHandoff?: SpecialistHandoff;
};
export type SpecialistHandoff = { revisionId: string; request: string };
export type SpecialistInvocation = {
	operationName: string;
	input: Record<string, unknown>;
	origin: Extract<AdapterOrigin, { kind: "specialist" }>;
};

/** A field-level reason a UI input was not accepted; nothing is saved. */
export type FieldError = { field: string; message: string };
export type InputAdapter = (
	raw: Record<string, unknown>,
) => { ok: true; value: unknown } | { ok: false; errors: FieldError[] };

/** The domain's view of one specialist session's work (host data, never model text). */
type SessionWorkState = {
	workRef: string;
	/** The saved item this work edits; null while a new work was never saved. */
	savedRef: string | null;
	/** Changes not yet saved by the user. */
	dirty: boolean;
	/** A specialist turn (queued or running) holds the work; undo/redo/save are refused. */
	busy: boolean;
	/** Draft revision; advances on every accepted change, undo, redo and save. */
	revision: number;
	/** Short label for notices and the conversation's work record (e.g. the AI-chosen title). */
	label: string;
	/** The current work handed to the specialist model as input data (bounded, no secrets). */
	current: unknown;
	/**
	 * With a work document (which stands for `current`): what the specialist reads beside it, such as the
	 * choices the document may name (bounded, no secrets). Omitted: nothing.
	 */
	context?: unknown;
};

/** Where a work document failed its check: a position and a rule name, never the document's values. */
export type DocumentIssue = { path: string; rule: string };

/** The draft of a whole-document write that failed its check, kept so the user and the agent can see it. */
export type RejectedDraft = {
	title: string;
	text: string;
	issues: DocumentIssue[];
	fixes: string[];
	createdAt: string;
};

/** A read-only check of a particular draft. Only the registered binding may use it. */
export type WorkInspection = {
	bindingRevisionId: string;
	documentRef: string;
	inspect(input: {
		requirements: Array<{
			id: string;
			target: string;
			fromCurrentRequest: boolean;
			check: Record<string, unknown>;
		}>;
		initialText: string;
		deadline: number;
		operation?: { tool: string; arguments: Record<string, unknown> };
	}): {
		allowed: boolean;
		integrity: "met" | "unmet" | "unverified";
		checks: Array<{
			id: string;
			status: "met" | "unmet" | "unverified";
			reason: string;
			observed?: number;
		}>;
		summary: string;
	};
};

/**
 * The text document of a work (spec subagent-task-and-session-agents 2026-10-18 §7.2). The domain owns
 * its canonical text (the same value always gives the same text), its fixing and its strict check; the
 * host's document tools read, replace and write that text and hand the result back for a new revision.
 */
export interface WorkDocumentAdapter {
	/** The current revision's canonical text, with the rejected draft kept since; null when ended. */
	readInTransaction(
		tx: Database,
		workRef: string,
	): {
		revision: number;
		title: string;
		text: string;
		rejected: RejectedDraft | null;
		inspection?: WorkInspection;
	} | null;
	/** Read text into a value, fix what the domain fixes, check it strictly. Makes no revision. */
	check(
		text: string,
	):
		| { ok: true; value: unknown; fixes: string[] }
		| { ok: false; code: string; issues: DocumentIssue[]; fixes: string[] };
	/**
	 * A checked value as the work's next revision. Throws `revision_conflict` when `baseRevision` is
	 * not the current one and `no_change` when nothing differs. Clears the rejected draft.
	 */
	commitInTransaction(
		tx: Database,
		workRef: string,
		input: {
			baseRevision: number;
			title?: string;
			value: unknown;
			origin: AdapterOrigin;
		},
	): { revision: number };
	/** Keep a whole-document write that failed its check (replaces the one kept before). */
	rejectInTransaction(
		tx: Database,
		workRef: string,
		draft: Omit<RejectedDraft, "createdAt">,
	): void;
}

/**
 * The work a domain keeps for a specialist session (spec §4.5, §5). Dialogue owns the session,
 * its expiry and the conversation's addressee; the domain owns the draft and its history. Every
 * call runs inside the caller's writer transaction and is idempotent where noted.
 */
export type SessionWorkEnd =
	{ label?: string } | { blocked: "source_session_expired" };

export type SessionTurnAddress = {
	workRef: string;
	sessionId: string;
	epoch: number;
	runId: string;
	conversationId: string;
	acceptedAt: string;
	scopeKey: string;
	principal: string;
	input: { id: string; revision: string };
	previousReplyId?: string;
};

export const sessionReplyProposal = z.strictObject({
	id: z.string().min(1).max(80),
	excerpt: z.string().min(1).max(300),
	hypothetical: z.boolean().optional(),
});
export type SessionReplyProposal = z.infer<typeof sessionReplyProposal>;

/**
 * An opted-in adapter observes addressed text turns. Acceptance includes runs queued behind a
 * busy work. Only a reply committed to the conversation reaches repliedInTransaction.
 */
export interface SessionTurnObserver {
	receivedInTransaction(
		tx: Database,
		address: SessionTurnAddress,
	): { linkedPreviousReply: boolean } | void;
	promptInTransaction(
		tx: Database,
		address: SessionTurnAddress,
	): {
		stamp: string;
		data: unknown;
		messageIds?: string[];
		/** The offered proposal IDs. An empty list means a reply cannot deliver a proposal. */
		proposalIds?: string[];
	} | null;
	canReplyInTransaction(
		tx: Database,
		address: SessionTurnAddress,
		stamp: string,
		proposal: SessionReplyProposal | undefined,
	): boolean;
	repliedInTransaction(
		tx: Database,
		address: SessionTurnAddress,
		reply: {
			id: string;
			revision: string;
			text: string;
			proposal?: SessionReplyProposal;
		},
	): void;
	/** Cleans up the acceptance on completion, transfer, cancellation, or failure. */
	endedInTransaction(tx: Database, workRef: string, runId: string): void;
}

export interface SessionWorkAdapter {
	turnObserver?: SessionTurnObserver;
	/** Display name of the agent that takes over the conversation. */
	agentLabel?: string;
	/**
	 * Start a work for a new session: empty when `targetRef` is null, otherwise from that saved
	 * item (a ref this adapter issued through `choicesInTransaction`). Throws `target_not_found`.
	 */
	openInTransaction(
		tx: Database,
		input: { sessionId: string; targetRef: string | null },
	): SessionWorkState;
	/** The work's current state, or null when it was ended. */
	stateInTransaction(tx: Database, workRef: string): SessionWorkState | null;
	/** Validate ownership before releasing turns, then finish work with lifecycle-only authority. */
	endAutomaticallyInTransaction?(
		tx: Database,
		input: { sessionId: string; workRef: string; mode: "discard" | "close" },
		releaseTurns: () => void,
	): SessionWorkEnd;
	/**
	 * Whether `targetRef` names a saved item a session may start from now (the same set
	 * `choicesInTransaction` draws from, without its 20-item cut).
	 */
	hasTargetInTransaction(tx: Database, targetRef: string): boolean;
	/** A specialist turn takes the work (from intake, so queued counts). Throws `work_busy`. */
	beginTurnInTransaction(tx: Database, workRef: string, runId: string): void;
	/**
	 * Release the turn and invalidate anything it still had in flight. No-op unless `runId`
	 * holds the work, so late or repeated calls are harmless.
	 */
	endTurnInTransaction(tx: Database, workRef: string, runId: string): void;
	/**
	 * End the work. `discard` drops the draft and its undo history (saved items stay);
	 * `close` requires no unsaved change (throws `work_unsaved`). Idempotent on an ended work.
	 */
	endInTransaction(
		tx: Database,
		workRef: string,
		mode: "discard" | "close",
	): void;
	/** The work's text document, when the adapter declares one in `describe().workspaces`. */
	document?: WorkDocumentAdapter;
	/**
	 * One fixed-form line of the work's state and latest saved result for the conversation's `## State`
	 * (at most 200 characters, no inference); null when there is nothing to say. Read before the work ends.
	 */
	reportInTransaction?(tx: Database, workRef: string): string | null;
}

/** The outcome of an instant operation: the answer sentence, or a safe code for why there is none. */
export type InstantResult =
	{ ok: true; answer: string } | { ok: false; code: string };

export type InstantContext = {
	conversationId: string;
	/** Recheck the caller's authority after async setup, before reading or updating its catalog. */
	assertCurrent?(tx?: Database): void;
};

/**
 * What an adapter offers an instant binding (spec weather-instant-toolchain-design 2026-10-18):
 * the first round of the conversation calls the toolchain's function with arguments, and the
 * sentence `run` returns is the answer, with no sub-agent and no second round. It runs outside
 * any transaction, so it may use the network.
 */
export interface InstantAdapter {
	/** Resolve quoted context into the registered fields without invoking the operation. */
	prepareMemoryInputs?(
		operationName: string,
		locality: string,
		known: Readonly<Record<string, unknown>>,
		signal: AbortSignal,
	): Promise<Record<string, unknown> | null>;
	/** Answer one validated call. Never throws for a failure of the service it asks. */
	run(
		operationName: string,
		input: unknown,
		signal: AbortSignal,
		/** The conversation the call answers in (adapters that keep per-conversation state use it). */
		context?: InstantContext,
	): Promise<InstantResult>;
}

/** The public observation of a screen the Web sent with an input: what it drew, never its source data. */
export type ScreenReport = {
	phase: "loading" | "ready" | "blocked" | "error";
	contentRevision?: number;
	viewport?: {
		sceneId: string;
		viewId: string;
		position: [number, number, number];
		target: [number, number, number];
		right: [number, number, number];
		archived: boolean;
		comparing: boolean;
	};
	/** The screen's selected element as an identifier (never free text); the adapter checks it against its state. */
	focus?: string;
	/** The conversation the screen belongs to, and the work of its live session of this adapter (null: none). */
	conversationId?: string;
	workRef?: string | null;
};

export interface DomainAdapter {
	/** Work to do outside the writer before a selected command's snapshot and inference claim. */
	commandPreparationInTransaction?(
		tx: Database,
	): ((signal: AbortSignal) => Promise<void>) | undefined;
	/** Optional read preparation outside the writer; invoke rechecks the live turn before adopting it. */
	prepareSpecialistRead?(
		input: SpecialistInvocation,
		signal: AbortSignal,
	): Promise<unknown>;
	/** Registered lifecycle of an artifact-free task binding. */
	task?: import("./task-execution").TaskLifecyclePort;
	/** Domain-owned follow-up of an accepted asynchronous operation. No intent dispatch lives here. */
	execution?: {
		/** External processes stop outside the writer; false means stopping could not be confirmed. */
		stop?(operationId: string): Promise<boolean>;
		currentInTransaction(
			db: Database,
			operationId: string,
			child: import("./task-execution").ChildExecution,
		): import("./task-execution").ChildResult;
		cancelInTransaction(
			db: Database,
			operationId: string,
			child: import("./task-execution").ChildExecution,
		): void;
		preservesOnCloseInTransaction?(
			db: Database,
			operationId: string,
			child: import("./task-execution").ChildExecution,
		): boolean;
		continuesAfterRestartInTransaction?(
			db: Database,
			operationId: string,
			child: import("./task-execution").ChildExecution,
		): boolean;
		validateAnswerInTransaction(
			db: Database,
			operationId: string,
			input: unknown,
		): boolean;
	};
	/** `adapter:<owner>@<n>` */
	readonly ref: string;
	describe(): {
		owner: string;
		/** Operation name → its input schema ref and whether it changes state. */
		operations: ReadonlyMap<
			string,
			{
				inputSchemaRef: string;
				effect: "read" | "write";
				memoryInputFields?: readonly string[];
				memoryInputGuidance?: string;
				/** Independent new output only; never modify, publish or send. */ autonomy?: "create";
			}
		>;
		/** Registered read queries (`query:timers.current@1`) for OpenUI sources. */
		queries: ReadonlySet<string>;
		inputAdapters: ReadonlyMap<string, InputAdapter>;
		projections: ReadonlySet<string>;
		availability: string;
		/**
		 * Documents this adapter owns whose fields bundles may register (see documentFieldV1),
		 * describing what a fixed path names in the document's schema.
		 */
		documents?: ReadonlyMap<
			string,
			import("../../capabilities/contracts").DocumentDescription
		>;
		/** Field visibility conditions implemented by this adapter's Web counterpart. */
		conditions?: ReadonlySet<string>;
		/** Structural draft operations this adapter applies inside its document's apply. */
		structures?: ReadonlyMap<string, { inputSchemaRef: string }>;
		/** The adapter answers instant bindings (it has `instant`). */
		instant?: boolean;
		task?: boolean;
		/** Effect of its task/pipeline lifecycle under the common execution authority. */
		autonomy?: "read" | "create";
		/** Runs task pipelines (binding execution "pipeline"). */
		pipeline?: boolean;
		/**
		 * Work documents of its session (`workspace:` refs a session binding's `agent.workspace` may name):
		 * the file name shown to the agent and the media type of the text.
		 */
		workspaces?: ReadonlyMap<string, { path: string; mediaType: string }>;
	};
	/** The adapter's domain is configured and usable on this host now. */
	availableInTransaction(tx: Database): boolean;
	/** Local artifact/source access may remain available when external execution is offline.
	 * Absent: use availableInTransaction. Registration, ownership and action validation still apply.
	 */
	artifactAvailableInTransaction?(tx: Database): boolean;
	/** Targets the command sub-agent may name (host data, no model-generated ids). */
	snapshotInTransaction(
		tx: Database,
		context?: { conversationId: string },
	): unknown;
	/**
	 * Execute one validated operation inside the caller's writer transaction, through the
	 * domain's existing public transaction operation. Throws a safe error code on rejection.
	 */
	invokeInTransaction(
		tx: Database,
		request: {
			operationName: string;
			input: unknown;
			requestId: string;
			issuedAt: string;
			origin: AdapterOrigin;
			prepared?: unknown;
		},
	): AdapterResult;
	/** The saved result of an earlier operation by its domain operation id, or null. */
	readInTransaction(tx: Database, operationId: string): AdapterResult | null;
	/**
	 * Read one registered query for an OpenUI source; null when the target does not exist.
	 * `params` were validated against the source binding's `paramsSchemaRef` (absent otherwise).
	 */
	sourceInTransaction(
		tx: Database,
		query: string,
		targetRef: string | undefined,
		params?: unknown,
	): { revision: number; data: unknown } | null;
	/**
	 * What the conversation may know of this adapter's screen when the user sent, drawn by fixed rules from the
	 * domain's own saved state and the public observation the Web reported (its phase and the content revision it
	 * drew). The lines must say plainly when the screen's content could not be confirmed, never guess it.
	 * Absent: the screen adds nothing beyond its registered title and phase.
	 */
	screenFactsInTransaction?(tx: Database, screen: ScreenReport): string[];
	/** Conversation controls of a live artifact; the matching instant operations require its current screen. */
	conversationScreen?: {
		instantOperations: ReadonlySet<string>;
		memory?: "history_only";
	};
	/** Convert a source and its current revision to the operation input fields it implies. */
	targetInput(
		query: string,
		targetRef: string,
		revision: number,
	): Record<string, unknown>;
	/**
	 * Host-issued choices for a question schema ref (e.g. the timers an answer may name), at most
	 * 20. Empty or absent: the schema has no choices on this host now.
	 */
	choicesInTransaction?(
		tx: Database,
		inputSchemaRef: string,
	): Array<{ ref: string; label: string }>;
	/** Called after the writer transaction commits (wake schedulers, publish changes), with the committed request's id. */
	afterCommit?(requestId?: string): void;
	/** Present when a session binding may use this adapter (spec §4.1). */
	session?: SessionWorkAdapter;
	/** Present when an instant binding may use this adapter. */
	instant?: InstantAdapter;
}

export interface AdapterRegistry {
	get(ref: string): DomainAdapter | undefined;
	all(): DomainAdapter[];
}

export function createAdapterRegistry(
	adapters: DomainAdapter[],
): AdapterRegistry {
	const map = new Map(adapters.map((a) => [a.ref, a] as const));
	if (map.size !== adapters.length) throw new Error("duplicate_adapter");
	return { get: (ref) => map.get(ref), all: () => [...map.values()] };
}

/** The common envelope around a domain receipt. It never replaces the receipt. */
type ExecutionOutcome =
	| "completed"
	| "needs_input"
	| "failed"
	| "cancelled"
	| "expired"
	| "indeterminate";
export type ExecutionResultV1 = {
	version: 1;
	executionId: string;
	interactionId?: string;
	chainRevisionId?: string;
	packageRevisionId?: string;
	bindingRevisionId?: string;
	artifactRevisionId: string;
	outcome: ExecutionOutcome;
	receiptRef?: ReceiptRef;
	resultRefs: ResultRef[];
	artifactRefs: Array<{
		artifactRevisionId: string;
		sourceRefs: Array<{ source: string; targetRef?: string }>;
	}>;
	inputRequest?: {
		questionId: string;
		prompt: string;
		inputSchemaRef: string;
		revision: number;
		expiresAt: string;
	};
	error?: { code: string; retry: "never" | "reconcile" | "user_resubmit" };
	/** The domain receipt for the UI to project into its snapshot (local adapters only). */
	receipt?: unknown;
};

const isoOffset = z.iso.datetime({ offset: true });
/**
 * A UI action sent to `POST /api/toolchain-actions` (§6.2). eventId doubles as the domain
 * requestId; both times are fixed at creation and never refreshed on resend.
 */
export const toolchainActionEventV1 = z
	.strictObject({
		version: z.literal(1),
		eventId: z.uuid(),
		eventCreatedAt: isoOffset,
		eventExpiresAt: isoOffset,
		/** The tab/instance id of the artifact on the Web (opaque, for the client's own use). */
		artifactId: z.string().regex(/^[A-Za-z0-9:_-]{1,80}$/),
		artifactRevisionId: z
			.string()
			.regex(/^artifact:[a-z][a-z0-9._-]{0,100}@[1-9][0-9]*$/),
		source: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
		sourceRevision: z.number().int().min(0),
		/** Host-issued target of the source (e.g. a timer id); never a scope. */
		targetRef: z
			.string()
			.regex(/^[A-Za-z0-9-]{1,64}$/)
			.optional(),
		actionId: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
		/** The conversation the screen is open in (absent: none, e.g. a CLI client). */
		conversationId: z.string().min(1).max(120).optional(),
		/** The host scope reference the artifact was issued under (from GET artifact). */
		scopeRef: z.string().regex(/^[A-Za-z0-9:_-]{1,80}$/),
		input: z.unknown(),
	})
	.refine(
		(e) => new TextEncoder().encode(JSON.stringify(e)).length <= 16_384,
		"payload_too_large",
	);
export type ToolchainActionEventV1 = z.infer<typeof toolchainActionEventV1>;

export type ActionRequestStatus =
	"accepted" | "rejected" | "pending" | "indeterminate";
/** The stored acceptance of one UI action and its settled result. */
export type ActionRequestView = {
	eventId: string;
	status: ActionRequestStatus;
	/** Safe error code for rejected/indeterminate; field errors for invalid input. */
	errorCode?: string;
	fieldErrors?: FieldError[];
	result?: ExecutionResultV1;
	createdAt: string;
	settledAt?: string;
};
