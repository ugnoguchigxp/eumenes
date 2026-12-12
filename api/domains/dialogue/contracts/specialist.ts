import type { Database } from "bun:sqlite";
import { z } from "zod";
import { resourceUriSchema } from "../../resources";
import type { SessionTurnObserver, SessionWorkEnd } from "../../tool-runtime";

/**
 * Specialist sessions (spec toolchain-specialist-dialogue 2026-10-17 §4). After the conversation
 * hands over to a session toolchain, every utterance of that conversation goes to the specialist
 * directly until it returns. Dialogue owns the session, its addressee and its only expiry; the
 * toolchain's domain owns the work through the application-implemented `SpecialistPort`.
 */

const specialistStates = ["active", "suspended", "closing", "ended"] as const;
export type SpecialistState = (typeof specialistStates)[number];
const specialistEndReasons = [
	"closed",
	"discarded",
	"returned",
	"expired",
	"restarted",
	"revoked",
] as const;
export type SpecialistEndReason = (typeof specialistEndReasons)[number];

const specialistSessionSchema = z.object({
	id: z.string(),
	conversationId: z.string(),
	toolchainId: z.string(),
	toolchainRevisionId: z.string(),
	/** The toolchain's display title (who the user is talking to). */
	title: z.string(),
	/** The registered agent type's display name, which can cover several toolchains. */
	agentLabel: z.string().optional(),
	artifactRevisionId: z.string(),
	adapterRef: z.string(),
	workRef: z.string(),
	state: z.enum(specialistStates),
	endReason: z.enum(specialistEndReasons).nullable(),
	/** Advances on every state change; clients send it back as `expectedRevision`. */
	revision: z.number().int(),
	/**
	 * Advances when the addressee is addressed anew: at start and when suspended work resumes. A return
	 * leaves the epoch as it is and ends the active state, so a send aimed at the session is refused.
	 */
	epoch: z.number().int(),
	activeRunId: z.string().nullable(),
	latestUserRunId: z.string().nullable().optional(),
	/** The work's unsaved/busy state as the domain reports it now. */
	dirty: z.boolean(),
	busy: z.boolean(),
	label: z.string(),
	expiresAt: z.string(),
	/** Set while a switch to another target waits for the user's decision (spec §4.4). */
	pendingSwitch: z
		.object({
			toolchainId: z.string(),
			targetRef: z.string().nullable(),
			workRevision: z.number().int(),
		})
		.nullable(),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export type SpecialistSession = z.infer<typeof specialistSessionSchema>;

/** `GET /api/conversations/:id/specialist`: the live (non-ended) session or null. */
export const specialistSessionResponseSchema = z.object({
	session: specialistSessionSchema.nullable(),
});

/**
 * `POST /api/specialist-sessions/:id/{return,resume,discard,close}` from the screen. `return`
 * suspends a dirty work (ends a clean one), `close` refuses unsaved work with `work_unsaved`,
 * `discard` drops the draft. A repeated `requestId` returns the first result.
 */
export const specialistCommandSchema = z
	.object({ requestId: z.uuid(), expectedRevision: z.number().int().min(0) })
	.strict();
export type SpecialistCommand = z.infer<typeof specialistCommandSchema>;
/**
 * `POST /api/specialist-sessions/:id/retarget` from the screen: the active session goes on with the
 * saved item the user chose in the history. Its own work is ended and a session on that item opens; unsaved
 * work is refused with `work_unsaved` unless the user chose to discard it.
 */
export const specialistRetargetSchema = specialistCommandSchema
	.extend({
		targetRef: z.string().min(1).max(64),
		discardUnsaved: z.boolean(),
	})
	.strict();
export type SpecialistRetarget = z.infer<typeof specialistRetargetSchema>;
export const specialistCommandKinds = [
	"return",
	"resume",
	"discard",
	"close",
] as const;
export type SpecialistCommandKind = (typeof specialistCommandKinds)[number];

/**
 * Optional submit context: the saved item the user is looking at, as the screen got it from a
 * host source. The host re-checks it against the toolchain's issued choices before any use.
 */
export const viewingSchema = z
	.object({
		artifactRevisionId: z.string().min(1).max(200),
		targetRef: z.string().min(1).max(200),
	})
	.strict();
export type Viewing = z.infer<typeof viewingSchema>;

/**
 * What the screen shows when it is a resource (spec resource-uri-implementation-plan-2026-10-25.md section 7.1):
 * its URI, which the host enters into the conversation's ledger as `viewed` and shows the model by number.
 */
export const resourceViewingSchema = z
	.object({ resource: resourceUriSchema })
	.strict();

/** Only public, bounded state. The host supplies the title and resolves any saved target. */
const cameraPoint = z.tuple([z.number(), z.number(), z.number()]);
const viewportSchema = z.strictObject({
	sceneId: z.string().regex(/^[a-f0-9]{32}$/),
	viewId: z.uuid(),
	position: cameraPoint,
	target: cameraPoint,
	right: cameraPoint,
	archived: z.boolean(),
	comparing: z.boolean(),
});
export const screenObservationSchema = z.strictObject({
	artifactRevisionId: z.string().min(1).max(200),
	variantId: z.string().min(1).max(80).optional(),
	sessionId: z.uuid(),
	sequence: z.number().int().positive(),
	observedAt: z.iso.datetime(),
	phase: z.enum(["loading", "ready", "blocked", "error"]),
	selection: z.enum(["none", "selected", "loading", "error"]).optional(),
	activity: z
		.enum(["pending", "running", "completed", "failed", "cancelled"])
		.optional(),
	contentRevision: z.number().int().nonnegative().optional(),
	viewport: viewportSchema.optional(),
	dirty: z.boolean().optional(),
	/** The selected element's identifier (a part name); the adapter checks it against its own state. */
	focus: z
		.string()
		.regex(/^[A-Za-z0-9_]{1,64}$/)
		.optional(),
});
export type ScreenObservation = z.infer<typeof screenObservationSchema>;
/**
 * What the Web reports of the conversation's screen whenever it changes (and again every 30 seconds while shown):
 * the screen it shows now, or that it closed the screen session's last one.
 */
export const screenReportSchema = z.union([
	z.strictObject({ screen: screenObservationSchema }),
	z.strictObject({
		closed: z.strictObject({
			sessionId: z.uuid(),
			sequence: z.number().int().positive(),
		}),
	}),
]);
export type ScreenReport = z.infer<typeof screenReportSchema>;

const screenField = { screen: screenObservationSchema.nullable().optional() };
/** Null is the Web's explicit observation of no screen. Omitted preserves legacy callers. */
export const runViewingSchema = z.union([
	viewingSchema.extend(screenField),
	resourceViewingSchema.extend(screenField),
	z.strictObject({ screen: screenObservationSchema.nullable() }),
]);
export type RunViewing = z.infer<typeof runViewingSchema>;

/**
 * Optional submit context: the addressee the screen showed when the user sent (spec §8). The host
 * refuses with `addressee_changed` when the conversation's addressee differs now, so an utterance
 * never silently goes to another agent; the screen keeps the text for the user to confirm.
 * `sessionId: null` means the main agent.
 */
export const addresseeSchema = z.union([
	z
		.object({
			sessionId: z.string().min(1).max(200).nullable(),
			epoch: z.number().int().min(0).nullable(),
		})
		.strict(),
	/**
	 * The screen-bound toolchain's screen the user sends from (spec dedicated-agents-shared-memory 2026-12-09
	 * §4.4): the screen decides the session, so the send names the screen instead of a session.
	 */
	z.strictObject({ screen: z.string().min(1).max(200) }),
]);
export type Addressee = z.infer<typeof addresseeSchema>;

/** The resolved session toolchain the specialist runs with (fixed at session start). */
export type SpecialistSet = {
	toolchainId: string;
	toolchainRevisionId: string;
	title: string;
	bindingRevisionId: string;
	adapterRef: string;
	artifactRevisionId: string;
	packageRevisionId: string;
	profile: string;
	skills: string[];
	tools: Array<{
		id: string;
		toolRevisionId: string;
		operationName: string;
		inputSchemaRef: string;
		summary: string;
		schema: Record<string, unknown>;
	}>;
	/** Schema whose choices list startable saved items; null when sessions start empty only. */
	targetSchemaRef: string | null;
	/** The session follows the toolchain's screen (binding `session.screenBound`). */
	screenBound?: true;
	screenTargetRequired?: true;
	/** The binding's time limits (run from the hand-over, one turn, one inference); null: the host defaults. */
	timeLimits: { runMs: number; turnMs: number; inferenceMs: number } | null;
	/**
	 * How the agent works, as the binding sets it (spec subagent-task-and-session-agents §10); omitted values
	 * take the host defaults (`agentPolicy`). `document` is the work document the adapter declares for it.
	 */
	agent: {
		/** Read recent same-conversation context when taking over an ongoing task. */
		conversationHandoff?: true;
		/** Read the verified materials offered with a handoff. */
		handoffMaterials?: true;
		/** Opt-in source-backed state, extracted in the same control call. Frozen in a new binding revision. */
		collaborationState?: true | "host-bound";
		document: {
			ref: string;
			path: string;
			mediaType: string;
			inlineBytes?: number;
		} | null;
		maxModelCalls?: number;
		maxOutputTokens?: number;
		retries?: Readonly<Record<string, number>>;
		recentTurns?: number;
		recentBytes?: number;
		sharedTools: ReadonlyArray<{
			toolchainId: string;
			as: string;
			async?: boolean;
		}>;
	};
};

/** Where a work document failed its check: a position and a rule name (never the document's values). */
export type DocumentIssue = { path: string; rule: string };
/** A whole-document write that failed its check, kept for the user and the agent. */
export type RejectedDraft = {
	title: string;
	text: string;
	issues: DocumentIssue[];
	fixes: string[];
	createdAt: string;
};
/** The work's text document through the binding's adapter (spec §7.2); see `WorkDocumentAdapter`. */
export type SpecialistDocument = {
	readInTransaction(
		db: Database,
		workRef: string,
	): {
		revision: number;
		title: string;
		text: string;
		rejected: RejectedDraft | null;
		inspection?: import("../../tool-runtime").WorkInspection;
	} | null;
	check(
		text: string,
	):
		| { ok: true; value: unknown; fixes: string[] }
		| { ok: false; code: string; issues: DocumentIssue[]; fixes: string[] };
	commitInTransaction(
		db: Database,
		workRef: string,
		input: {
			baseRevision: number;
			title?: string;
			value: unknown;
			sessionId: string;
			runId: string;
			conversationId: string;
		},
	): { revision: number };
	rejectInTransaction(
		db: Database,
		workRef: string,
		draft: Omit<RejectedDraft, "createdAt">,
	): void;
};

type SpecialistWorkState = {
	workRef: string;
	savedRef: string | null;
	dirty: boolean;
	busy: boolean;
	revision: number;
	label: string;
	current: unknown;
	/** What the specialist reads beside the work document (see SessionWorkState.context). */
	context?: unknown;
};

/**
 * Application-implemented access to session toolchains and their domain work. Dialogue never
 * names a domain: everything goes through the binding's adapter.
 */
export const guidanceLanguageSchema = z.enum(["ja", "en"]);
export type GuidanceLanguage = z.infer<typeof guidanceLanguageSchema>;
export type GuidanceCandidate = {
	language: GuidanceLanguage;
	name: string;
	digest: string;
	content: string;
};

export const guidanceNoticeSchema = z.strictObject({
	kind: z.literal("knowledge.guidance"),
	requestRef: z.uuid(),
});

export type GuidanceReadContext = {
	sessionId: string;
	sessionEpoch: number;
	revision: number;
	signal: AbortSignal;
	assertCurrent(tx: Database): void;
};

export type GuidanceSelectContext = GuidanceReadContext & {
	runId: string;
	bindingRevisionId: string;
	language?: GuidanceLanguage;
	report?: string;
	deadline: number;
};

export interface SpecialistPort {
	/** Optional lifecycle observation for the session's registered adapter. */
	turnObserver?(adapterRef: string): SessionTurnObserver | undefined;
	agentLabel?(adapterRef: string): string | undefined;
	prepareRead?(
		set: SpecialistSet,
		input: import("../../tool-runtime").SpecialistInvocation,
		signal: AbortSignal,
	): Promise<unknown> | undefined;
	guidance?: {
		candidates(
			tx: Database,
			language?: GuidanceLanguage,
		): readonly GuidanceCandidate[];
		tool(
			set: SpecialistSet,
		): { id: string; description: string; inputSchema: unknown } | undefined;
		select(args: unknown, context: GuidanceSelectContext): Promise<unknown>;
		prepare?(context: GuidanceSelectContext): Promise<unknown>;
		read(requestRef: string, context: GuidanceReadContext): Promise<unknown>;
		finishTurn(
			tx: Database,
			sessionId: string,
			runId: string,
			completed: boolean,
		): void;
	};

	/** Throws `capability_unavailable` when the toolchain is not a usable session toolchain. */
	setInTransaction(db: Database, toolchainRevisionId: string): SpecialistSet;
	/**
	 * Saved items a session may start from (host-issued refs, at most 50). A valid `include` ref (the
	 * item the user is viewing) is always among them, even when older than the 20 most recent.
	 */
	targetChoicesInTransaction(
		db: Database,
		set: SpecialistSet,
		include?: string | null,
	): Array<{ ref: string; label: string }>;
	openWorkInTransaction(
		db: Database,
		set: SpecialistSet,
		input: { sessionId: string; targetRef: string | null },
	): SpecialistWorkState;
	workStateInTransaction(
		db: Database,
		adapterRef: string,
		workRef: string,
	): SpecialistWorkState | null;
	/**
	 * The adapter's fixed-form line of the work and its latest saved result for `## State` (at most 200
	 * characters), or null (no such line, no adapter, the work is gone). Read before the work ends.
	 */
	workReportInTransaction?(
		db: Database,
		adapterRef: string,
		workRef: string,
	): string | null;
	endWorkAutomaticallyInTransaction?(
		db: Database,
		adapterRef: string,
		input: { sessionId: string; workRef: string; mode: "discard" | "close" },
		releaseTurns: () => void,
	): SessionWorkEnd | undefined;
	beginTurnInTransaction(
		db: Database,
		adapterRef: string,
		workRef: string,
		runId: string,
	): void;
	endTurnInTransaction(
		db: Database,
		adapterRef: string,
		workRef: string,
		runId: string,
	): void;
	endWorkInTransaction(
		db: Database,
		adapterRef: string,
		workRef: string,
		mode: "discard" | "close",
	): void;
	/**
	 * Validate the model's arguments for one tool of the set against its registered schema. A schema
	 * failure carries `detail`: at most 8 lines of path, kind and expected type (never an input value).
	 */
	parseInvocation(
		set: SpecialistSet,
		toolId: string,
		args: unknown,
	):
		| { ok: true; operationName: string; input: Record<string, unknown> }
		| { ok: false; code: string; detail?: string[] };
	/**
	 * Run one tool operation for the turn holding the work. Returns the short projection the
	 * specialist sees next (never the full receipt); throws a safe `/^[a-z_]+$/` code on refusal.
	 */
	invokeInTransaction(
		db: Database,
		set: SpecialistSet,
		input: {
			operationName: string;
			input: Record<string, unknown>;
			requestId: string;
			sessionId: string;
			runId: string;
			conversationId: string;
			workRef: string;
			prepared?: unknown;
			screen?: ScreenObservation;
		},
	): {
		answerContext: unknown;
		specialistHandoff?: import("../../tool-runtime").SpecialistHandoff;
	};
	/** Wake the adapter after the writer transaction committed. */
	afterCommit(adapterRef: string): void;
	/** The work document of the binding's adapter; null when it declares none. */
	documentOf(adapterRef: string): SpecialistDocument | null;
}

/**
 * The host's words in `## State` for an utterance a specialist passed while its work stays active (spec
 * specialist-remaining-issues 2026-12-10 §3.7): the reply's rule for such an utterance keys on them, never on the user's.
 */
export const PASSED_FROM_ACTIVE_WORK =
	"の作業中に、今回の発言だけが自分に渡された";
