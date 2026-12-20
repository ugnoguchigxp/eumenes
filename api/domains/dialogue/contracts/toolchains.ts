import type { Database } from "bun:sqlite";
import type {
	FixedDefinition,
	ToolchainCard,
	ToolchainRuntimeMeta,
	VectorSpace,
} from "../../capabilities";
import type {
	PastSelection,
	Selection,
	SelectionCandidate,
	SelectionDecision,
	SelectionOutcome,
} from "../../toolchain-history";
import type { InstantContext, InstantResult } from "../../tool-runtime";

export type QueryVector = { space: VectorSpace; vector: number[] };

/** The candidates and reference data for one conversation decision. */
export type ToolchainRoute = {
	cards: ToolchainCard[];
	past: PastSelection[];
	retrieval: Selection["retrieval"];
	/** Named by the user or standing in the settings, but not available now: told, never replaced silently. */
	unavailable?: Array<{ id: string; title: string }>;
};

/**
 * What dialogue needs from the toolchain registry and the selection history. Retrieval only
 * narrows the offer; the conversation model chooses, and the toolchain's sub-agent executes.
 */
export interface ToolchainRoutingPort {
	/** Published opt-in features that are available for the work-intake model to consider. */
	workIntakeFeaturesInTransaction?(
		db: Database,
	): Array<{ id: string; title: string; summary: string }>;
	/** A published screen's most recent result. Missing adapter and no completed result are distinct. */
	latestScreenResultInTransaction?(
		db: Database,
		revisionId: string,
	): string | null | undefined;
	/**
	 * The published definition of the screen, independent of any browser-provided title. Given the observation
	 * the Web sent, `facts` holds what each of the screen's adapters tells of it from its own saved state (one block
	 * of lines per adapter that answers).
	 */
	screenInTransaction?(
		db: Database,
		revisionId: string,
		screen?: import("../../tool-runtime").ScreenReport,
	): {
		title: string;
		description?: string;
		variants: readonly string[];
		defaultVariant: string;
		adapterRefs: readonly string[];
		conversationScreen?: true;
		memory?: "history_only";
		facts?: readonly (readonly string[])[];
	} | null;
	/** A bound task uses its registered owner, rather than a second generic planner. */
	taskInTransaction?(
		db: Database,
		revisionId: string,
	): import("../../tool-runtime").TaskLifecyclePort | undefined;
	/** A query embedding of the request, or undefined when embedding is disabled. */
	embedQuery(
		text: string,
		signal: AbortSignal,
	): Promise<QueryVector | undefined>;
	/** Read only. No run, external embeddings or search history. */
	previewInTransaction?(
		db: Database,
		text: string,
		available: ReadonlySet<string>,
	): ToolchainCard[];
	routeInTransaction(
		db: Database,
		input: {
			runId: string;
			text: string;
			query?: QueryVector;
			available: ReadonlySet<string>;
			/** Discovery must not expand the catalog when embedding retrieval fails. */
			strict?: boolean;
			/** Allow matching registered toolchains by text when embedding retrieval yields no candidates. */
			lexicalFallback?: boolean;
			/** The user's recent words, newest first: a toolchain they name by an alias is offered first. */
			mentions?: readonly string[];
			/** Offered by every search after the found ones: the settings' development assignee. */
			standing?: readonly string[];
		},
	): ToolchainRoute;
	/** Rebuild a callable card from its exact active revision without retrieval. */
	cardInTransaction(
		db: Database,
		revisionId: string,
	): ToolchainCard | undefined;
	resolveInTransaction(
		db: Database,
		revisionId: string,
	): {
		toolchain: FixedDefinition;
		packageRevisionId: string;
		runtime: ToolchainRuntimeMeta;
	};
	/**
	 * Every active toolchain with its host runtime: the fixed map for unbound chains, the binding
	 * and adapter availability for bound ones. Replaces the builtin array as the offer source.
	 */
	catalogInTransaction(db: Database): Array<{
		id: string;
		revisionId: string;
		runtime: ToolchainRuntimeMeta;
		/** `false`: the toolchain's revision is withdrawn from selection; it stays runnable when named. */
		selectable?: false;
	}>;
	/** The fixed set a command sub-agent loads (profile, SKILL, tool details). */
	commandSetInTransaction(
		db: Database,
		revisionId: string,
	): {
		backend: string | undefined;
		profile: string;
		skills: string[];
		tools: Array<{
			id: string;
			revisionId: string;
			summary: string;
			schema: Record<string, unknown> | null;
		}>;
		/** Present for bound command toolchains: tools map to adapter operations. */
		binding?: BoundCommandSet;
	};
	/** Host services of bound command toolchains (adapter snapshot, input checks, preparation). */
	bound?: BoundCommandPort;
	/** The run of an instant-answer toolchain revision; undefined for any other (or an unavailable one). */
	instantInTransaction?(
		db: Database,
		revisionId: string,
	): InstantRun | undefined;
	/**
	 * The session toolchain a specialist runs with (spec toolchain-specialist-dialogue §4.1).
	 * Throws `capability_unavailable` for a non-session or unavailable toolchain.
	 */
	sessionSetInTransaction?(
		db: Database,
		toolchainRevisionId: string,
	): import("./specialist").SpecialistSet;
	recordSelectionInTransaction(
		db: Database,
		input: {
			runId: string;
			conversationId: string;
			utteranceId?: string | null;
			requestId?: string | null;
			retrieval: Selection["retrieval"];
			candidates: SelectionCandidate[];
			historyRefs: string[];
			decision: SelectionDecision;
			toolchainId?: string;
			toolchainRevisionId?: string;
			functionName?: string;
			request?: string;
			query?: QueryVector;
			durationMs?: number;
		},
	): string;
	settleSelectionInTransaction(
		db: Database,
		runId: string,
		result: { outcome: SelectionOutcome; code?: string | null },
	): void;
	/** Optional status metadata for a usage reference; no output body or prior approval is exposed. */
	offeredInRunInTransaction?(
		db: Database,
		runId: string,
		conversationId: string,
	): SelectionCandidate[];
	usageOfRunInTransaction?(
		db: Database,
		runId: string,
	):
		| {
				selectionId: string;
				/** The toolchain chosen (the read tools' records of runs name it). */
				toolchainId: string | null;
				request: string | null;
				outcome: SelectionOutcome | null;
				code: string | null;
		  }
		| undefined;
}

/**
 * An instant-answer toolchain prepared for one call (binding execution "instant"): the adapter's answer to
 * the arguments, and the toolchain the request goes to when the adapter cannot answer.
 */
export type InstantRun = {
	prepareMemoryInputs?: (
		locality: string,
		known: Readonly<Record<string, unknown>>,
		signal: AbortSignal,
	) => Promise<Record<string, unknown> | null>;
	/** The answer sentence or a safe failure code. Rejects when the call is no longer authorized. */
	run(
		args: Record<string, unknown>,
		signal: AbortSignal,
		context?: InstantContext,
	): Promise<InstantResult>;
	/** The (available) toolchain the binding names for a failed answer; null when it is not available now. */
	fallback: {
		toolchainId: string;
		revisionId: string;
		functionName: string;
	} | null;
};

/** The checked operation a command binding hands to the agent runtime. */
export type BoundInvocation = {
	bindingRevisionId: string;
	adapterRef: string;
	packageRevisionId: string;
	toolRevisionId: string;
	operationName: string;
	input: Record<string, unknown>;
};

/** The tools and runtime policy of a bound command toolchain. */
export type BoundCommandSet = {
	bindingRevisionId: string;
	adapterRef: string;
	artifactRevisionId: string;
	packageRevisionId: string;
	tools: Array<{
		/** Tool definition id (e.g. `timer.start`) the model names. */
		id: string;
		toolRevisionId: string;
		operationName: string;
		inputSchemaRef: string;
		summary: string;
		/** For a direct handover, the host supplies this text argument from the conversation. */
		conversationRequestField?: string;
		/** Flat JSON Schema projected from inputSchemaRef. */
		schema: Record<string, unknown>;
	}>;
	/**
	 * The question schemas this binding allows besides `builtin:answerText`, and which field
	 * the host fills from its own choices.
	 */
	questions: Array<{ inputSchemaRef: string; choiceField?: string }>;
	/**
	 * The binding's `agent.turn`: the execution policy of the single-shot task started after acceptance (spec
	 * playwright-toolchain §5.4). Never applied to the command's own acceptance inference. Absent: no task.
	 */
	agentTurn?: {
		maxModelCalls?: number;
		retries?: Readonly<Record<string, number>>;
	};
};

/**
 * Application-implemented services for bound command toolchains. Dialogue never names a domain:
 * it asks the binding's adapter for its snapshot and validates through registered schemas.
 */
export interface BoundCommandPort {
	/** Host data the command sub-agent may refer to (e.g. current timers). */
	snapshotInTransaction(
		db: Database,
		bindingRevisionId: string,
		context?: { conversationId: string },
	): unknown;
	/** Validate the model's arguments for one tool of the binding against its schema. */
	parseInvocation(
		set: BoundCommandSet,
		toolId: string,
		args: unknown,
		conversationRequest?: string,
	):
		| {
				ok: true;
				toolRevisionId: string;
				operationName: string;
				input: Record<string, unknown>;
		  }
		| { ok: false; code: string };
	/**
	 * Host-issued choices of a question schema for this binding's adapter (at most 20; empty when
	 * none are available now). Never model text.
	 */
	questionChoicesInTransaction(
		db: Database,
		bindingRevisionId: string,
		inputSchemaRef: string,
	): Array<{ ref: string; label: string }>;
	/** Validate an interaction answer against a registered question schema. */
	answerSchema?(inputSchemaRef: string): Record<string, unknown> | null;
	parseAnswer(
		inputSchemaRef: string,
		input: unknown,
	): { ok: true; value: unknown } | { ok: false; code: string };
	/**
	 * The frozen package capability the agent runtime executes the operation with (opaque to
	 * dialogue). Throws `capability_unavailable` when the package or adapter is unavailable.
	 */
	prepareInTransaction(
		db: Database,
		runId: string,
		set: BoundCommandSet,
		invocation: { toolRevisionId: string; input: Record<string, unknown> },
	): unknown;
}
