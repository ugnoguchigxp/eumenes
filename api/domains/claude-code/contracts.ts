import { z } from "zod";
import type {
	ExecutionResult,
	ExecutionSource,
	ToolchainExecutionPort,
	ExecutionStatus,
	ExecutionView,
	OwnedExecutionView,
	GoalSupervisedExecutionSource,
	GoalExecutionSource,
	TaskLifecyclePort,
	OwnedSupervisedExecutionSource,
} from "../tool-runtime";
import type { Database } from "bun:sqlite";
import type { GoalTaskView } from "./goal-task";

export const adapterRef = "adapter:claude-code-task@1";
export const imageAdapterRef = "adapter:claude-code-image-task@1";
export const worksAdapterRef = "adapter:prototype-task@1";
export const codexAdapterRef = "adapter:codex-cli-task@1";
export const worksCodexAdapterRef = "adapter:prototype-codex-task@1";
export type WorksTarget = {
	id: string;
	generation: number;
	root: string;
	environment: string;
	runtime: string;
	name: string;
	include: string[];
};
export type WorksChoice = { id: string; generation: number; label: string };
export class WorksSelectionRequired extends Error {
	constructor(readonly choices: readonly WorksChoice[]) {
		super("prototype_target_ambiguous");
	}
}
export const questionAnswer = z.string().trim().min(1).max(2_000);
export const worksDependencyRequest = z.strictObject({
	name: z
		.string()
		.max(214)
		.regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/),
	version: z
		.string()
		.max(48)
		.regex(/^\d+\.\d+\.\d+$/),
	entry: z
		.string()
		.max(240)
		.regex(/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.[cm]?js$/),
	types: z
		.string()
		.max(240)
		.regex(/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.d\.[cm]?ts$/),
	usage: z.string().trim().min(1).max(400),
	evidenceRef: z.string().max(160),
});
export type WorksDependencyRequest = z.infer<typeof worksDependencyRequest>;
export type WorksDependencyApproval = {
	id: string;
	generation: number;
	request: WorksDependencyRequest;
	inputDigest: string;
	sourceDigest: string;
	manifest: string;
	jobId?: string;
};
const brief = {
	summary: z.string().trim().min(1).max(320),
	memo: z.string().max(4_000),
};
const item = z.string().max(400);
export const decisionSchema = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("invoke"),
		...brief,
		instruction: z.string().trim().min(1).max(8_000),
	}),
	z.strictObject({
		action: z.literal("ask_user"),
		...brief,
		question: questionAnswer,
		// Strict provider schemas require every property. Older replies may omit this one.
		dependency: z.preprocess(
			(value) => value ?? null,
			worksDependencyRequest.nullable(),
		),
	}),
	z.strictObject({
		action: z.literal("reply"),
		...brief,
		answer: questionAnswer,
	}),
	z.strictObject({
		action: z.literal("read_events"),
		...brief,
		after: z.number().int().nonnegative().max(1_000_000),
	}),
	z.strictObject({ action: z.literal("wait"), ...brief }),
	z.strictObject({
		action: z.literal("finish"),
		...brief,
		status: z.enum(["completed", "partial", "failed"]),
		fulfilled: z.array(item).max(10),
		missing: z.array(item).max(10),
		refs: z.array(z.string().max(160)).max(12),
	}),
]);
export type Decision = z.infer<typeof decisionSchema>;
export type Question = NonNullable<ExecutionView["question"]> & {
	presentation?: "waiting" | "presented";
	kind?: "question" | "permission";
	tool?: string;
	options?: string[];
	multiSelect?: boolean;
};
export type {
	ClaudeObservation as Observation,
	ClaudeStart as Start,
	ClaudeRunAuthorization,
	ClaudeEvidence,
	ClaudeLease,
	ClaudeEventsResponse,
	ClaudeNarrationResponse,
} from "../coding";
import type {
	ClaudeObservation as Observation,
	ClaudeStart as Start,
	ClaudeRunAuthorization,
	ClaudeEvidence,
	ClaudeLease,
	ClaudeEventsResponse,
	ClaudeNarrationResponse,
} from "../coding";
export interface Runner {
	ready(): boolean;
	probe?(): Promise<boolean>;
	retireIdle?(): Promise<boolean>;
	start(operation: Start): Promise<Observation>;
	inspect(id: string): Promise<Observation | null>;
	events?(id: string, after: number): Promise<ClaudeEventsResponse>;
	/** Claude's own words of an execution (a runner without it shows the tool events only). */
	narration?(id: string, after: number): Promise<ClaudeNarrationResponse>;
	reply(
		id: string,
		operationId: string,
		questionId: string,
		answer: string,
	): Promise<Observation>;
	stop(
		id: string,
		operationId: string,
		supervised?: Start["supervised"],
	): Promise<Observation | null>;
	supportsSupervised?(): boolean;
	supportsImageRead?(): boolean;
	present?(id: string, questionId: string, expiresAt: number): Promise<void>;
	recover?(
		id: string,
		lease: ClaudeLease,
		proof: "process_exit" | "host_reboot",
	): Promise<Observation>;
	approveTool?(
		id: string,
		requestId: string,
		lease: ClaudeLease,
	): Promise<void>;
}

export type SupervisedAuthority = {
	source: OwnedSupervisedExecutionSource;
	workId?: string;
	toolchainRevisionId: string;
	bindingRevisionId: string;
	request: string;
	action:
		| "start"
		| "continue"
		| "inspect"
		| "view"
		| "stop"
		| "cancel"
		| "present"
		| "answer";
	operationId?: string;
	questionId?: string;
	parentQuestionId?: string;
	messageId?: string;
};
export type SupervisedStart = Omit<
	Parameters<TaskLifecyclePort["startInTransaction"]>[1],
	"source"
> & {
	source: OwnedSupervisedExecutionSource;
	operationId: string;
	toolchainRevisionId: string;
	bindingRevisionId: string;
};
export type SupervisedPresentation = {
	operationId: string;
	questionId: string;
	parentQuestionId: string;
	presentedAt: number;
	expiresAt: number;
};
export type SupervisedAnswer = Pick<
	SupervisedPresentation,
	"operationId" | "questionId" | "parentQuestionId"
> & {
	messageId: string;
	answer: string;
};
export type SupervisedView = {
	view: OwnedExecutionView;
	executionId: string | null;
	questionExecutionId?: string | null;
	evidence: (ClaudeEvidence & { kind: "read" | "edit" | "check" })[];
	diagnosticChecks?: SupervisedView["evidence"];
	releaseConfirmed: boolean;
	blocking?: { state: "waiting" | "held"; reason: string };
	answerDelivery?: {
		operationId: string;
		state: "pending" | "delivered" | "failed";
	};
};

export type Work = {
	engine?: "codex";
	codexWorkspaceRef?: string;
	image?: NonNullable<Start["image"]>;
	works?: WorksTarget;
	worksChoice?: {
		candidates: readonly WorksChoice[];
		toolchainRevisionId: string;
	};
	dependency?: WorksDependencyApproval;
	idlePending?: boolean;
	id: string;
	source: ExecutionSource | GoalSupervisedExecutionSource | GoalExecutionSource;
	binding: string;
	request: string;
	references: Parameters<
		TaskLifecyclePort["startInTransaction"]
	>[1]["references"];
	profile: string;
	skills: string[];
	deadline: number;
	generation: number;
	revision: number;
	status: ExecutionStatus;
	summary: string;
	observedAt: number;
	memo: string;
	question: Question | null;
	questionFromRunner: boolean;
	pendingRunnerQuestion?: Question | null;
	parkedQuestionExecutionId?: string;
	result: ExecutionResult | null;
	observation: Observation | null;
	knownEvidenceRefs?: string[];
	eventCursor?: number;
	eventExcerpts?: { executionId: string; seq: number; text: string }[];
	decisionRetries?: number;
	calls: number;
	executions: number;
	turnsReserved: number;
	turnsUsedBeforeExecution: number;
	maxCalls: number;
	maxExecutions: number;
	attemptMs: number;
	decisionId: string | null;
	decisionMode: "work" | "progress" | "question";
	progressCalls: number;
	progressSeq: number;
	progressAt: number;
	effect:
		| { kind: "start"; operation: Start }
		| { kind: "reply"; id: string; questionId: string; answer: string }
		| { kind: "read_events"; executionId: string; after: number }
		| {
				kind: "stop";
				id: string;
				reason: "cancel" | "amend" | "expired" | "forgotten" | "question_wait";
		  }
		| null;
	executionId: string | null;
	previousId: string | null;
	/** Every execution started for this work, oldest first (absent on works saved before it was kept). */
	executionIds?: string[];
	/** When the work was accepted (absent on works saved before it was kept). */
	startedAt?: number;
	answers: { messageId: string; question: string; answer: string }[];
	amendments: { messageId: string; text: string }[];
	notice: string | null;
	deliveredNotice?: string;
	stopAt?: number;
	forgotten: boolean;
	holdsWorkspace: boolean;
	stop: ExecutionView["stop"];
	mode: "work" | "analysis";
	conversationSummary: ExecutionView["conversationSummary"];
	supervision?: {
		toolchainRevisionId: string;
		authorization: ClaudeRunAuthorization;
		lease?: ClaudeLease;
		presentation?: SupervisedPresentation & { sent?: boolean };
		answerDelivery?: SupervisedView["answerDelivery"];
		evidence?: ClaudeEvidence[];
		blocked?: Observation["blocked"];
	};
};

export type Host = Pick<
	ToolchainExecutionPort,
	"controlSourceInTransaction" | "validReferenceInTransaction"
> & {
	imageInTransaction?(
		db: Database,
		conversationId: string,
		reference: Work["references"][number],
	): Work["image"] | undefined;
	validSourceInTransaction(db: Database, source: ExecutionSource): boolean;
	deliverInTransaction(db: Database, view: ExecutionView, id: string): boolean;
	revokeInTransaction(db: Database, eventId: string): void;
	goal?: {
		observeInTransaction?(
			db: Database,
			source: GoalExecutionSource,
			work: GoalTaskView,
		): void;
		modeInTransaction(
			db: Database,
			source: GoalExecutionSource,
		): Work["mode"] | null;
	};
	supervised?: {
		authorizeInTransaction(
			db: Database,
			input: SupervisedAuthority,
		): ClaudeRunAuthorization | null;
		observeInTransaction(
			db: Database,
			source: OwnedSupervisedExecutionSource,
			view: OwnedExecutionView,
			eventId: string,
		): boolean;
	};
	/** Workspace guards for goal-owned work, keyed by the pinned authorization. */
	goalWorkspace?: (workspaceRef: string) => Host["workspace"];
	codexWorkspace?: (workspaceRef: string) => Host["workspace"] | undefined;
	works?: {
		select(input: {
			name?: string;
			references: Work["references"];
		}): WorksTarget;
		pick?(choice: WorksChoice): WorksTarget;
		current(target: WorksTarget): boolean;
		sourceRevision?(target: WorksTarget): string | null;
		workspace(target: WorksTarget): Host["workspace"];
		runner(target: WorksTarget, engine?: Work["engine"]): Runner | undefined;
		codexAvailable?: boolean;
		claudeAvailable?: boolean;
		dependencies?: {
			publish(input: {
				target: WorksTarget;
				approval: WorksDependencyApproval;
				signal: AbortSignal;
				assertCurrent(alreadyPublished?: string): void;
			}): Promise<string>;
			advance(
				target: WorksTarget,
				manifest: string,
				version: string,
			): WorksTarget;
			advanced?(
				target: WorksTarget,
				manifest: string,
				version: string,
			): boolean;
		};
	};
	workspace: {
		hold(
			db: Database,
			workId: string,
			authorization?: ClaudeRunAuthorization,
		): boolean | ClaudeLease;
		release(
			db: Database,
			workId: string,
			confirmed: boolean,
			lease?: ClaudeLease,
		): void;
		released?(db: Database, lease: ClaudeLease): boolean;
		current?(db: Database, lease: ClaudeLease): boolean;
		blocker?(
			db: Database,
			workId: string,
		): { ownerRef: string; state: "unknown" | "releasing" } | null;
		recover?(db: Database, lease: ClaudeLease): boolean;
	};
};
