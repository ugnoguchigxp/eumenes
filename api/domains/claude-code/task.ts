import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { Capabilities } from "../capabilities";
import {
	executionControl,
	isStandardExecutionSource,
	isGoalExecutionSource,
	type TaskLifecyclePort,
} from "../tool-runtime";
import {
	adapterRef,
	codexAdapterRef,
	worksCodexAdapterRef,
	imageAdapterRef,
	worksAdapterRef,
	WorksSelectionRequired,
	type WorksChoice,
	questionAnswer,
	type Host,
	type Work,
	type WorksTarget,
} from "./contracts";
import { view } from "./lifecycle";
import type { ProgressCache } from "./progress";
import { read, save, terminal } from "./repository";
import { createSupervisedTaskPort } from "./supervised-task";
import { createGoalTaskPort } from "./goal-task";
import { answerWorksDependency } from "./works-dependency";
import { worksAuthorization } from "./works-authorization";
import { answerWorksChoice, questionForWorks } from "./works-choice";
import { authorityCurrent } from "./work-authority";
import { closeQuestion, newId, workWorkspace } from "./work-closing";

const worksArguments = z.strictObject({
	projectName: z
		.string()
		.trim()
		.min(1)
		.max(100)
		.optional()
		.describe(
			"Exact registered Works project name. Omit it when referring to a single Works resource in refs.",
		),
});

type StartInput = Omit<
	Parameters<TaskLifecyclePort["startInTransaction"]>[1],
	"source"
> & { source: Work["source"] };

function taskBinding(
	capabilities: Capabilities,
	db: Database,
	input: StartInput,
	works: boolean,
) {
	const revision = input.toolchainRevisionId;
	const set = revision && capabilities.toolchainSetInTransaction(db, revision);
	const binding = set && set.binding?.document;
	const readsImage = binding && binding.adapterRef === imageAdapterRef;
	if (
		!set ||
		!set.binding ||
		!binding ||
		binding.execution !== "task" ||
		(works
			? binding.adapterRef !== worksAdapterRef &&
				binding.adapterRef !== worksCodexAdapterRef
			: binding.adapterRef !== adapterRef &&
				binding.adapterRef !== codexAdapterRef &&
				!readsImage) ||
		set.binding?.revisionId !== input.bindingRevisionId
	)
		throw new Error("claude_binding_invalid");
	return {
		set,
		binding,
		bindingRevision: set.binding.revisionId,
		readsImage,
		readOnly:
			readsImage ||
			binding.id === "claude-code.repair-managed" ||
			binding.id === "codex-cli.review",
		codex:
			binding.adapterRef === codexAdapterRef ||
			binding.adapterRef === worksCodexAdapterRef,
	};
}

function resolveTaskImage(
	db: Database,
	host: Host | undefined,
	conversationId: string | null | undefined,
	references: readonly Work["references"][number][],
) {
	return references.length === 1 && typeof conversationId === "string"
		? host?.imageInTransaction?.(db, conversationId, references[0]!)
		: undefined;
}

function selectedImage(db: Database, input: StartInput, host: Host) {
	const image = resolveTaskImage(
		db,
		host,
		input.source.conversationId,
		input.references,
	);
	if (!image) throw new Error("claude_image_reference_invalid");
	return image;
}

function statusView(
	db: Database,
	work: Work,
	host: Host | undefined,
	progress: ProgressCache,
	at: number,
) {
	const result = view(work);
	const entry = progress.current(work, at);
	if (entry && host && authorityCurrent(host, db, work))
		result.progress = { summary: entry.summary, observedAt: entry.observedAt };
	return result;
}

function verifiedRequest(db: Database, host: Host, input: StartInput) {
	const request = input.request.trim();
	if (!request || request.length > 8_000)
		throw new Error("claude_request_invalid");
	if (
		input.references.some(
			(ref) =>
				typeof input.source.conversationId !== "string" ||
				!host.validReferenceInTransaction(db, input.source, ref),
		)
	)
		throw new Error("claude_reference_invalid");
	return request;
}

function goalInput(
	source: Extract<Work["source"], { origin: "goal" }>,
): StartInput {
	return {
		source,
		request: source.request,
		references: [],
		toolchainRevisionId: source.toolchainRevisionId,
		bindingRevisionId: source.bindingRevisionId,
	};
}

function requireCodexWorkspace(
	codex: boolean,
	host: Host,
	works: WorksTarget | readonly WorksChoice[] | undefined,
	workspaceRef: string | undefined,
	authorization: NonNullable<Work["supervision"]>["authorization"] | undefined,
) {
	if (!codex) return;
	if (
		works
			? !host.works?.codexAvailable
			: !workspaceRef ||
				(authorization && authorization.workspaceRef !== workspaceRef)
	)
		throw new Error("codex_task_unavailable");
	return works ? undefined : workspaceRef;
}

export function createTaskPort({
	capabilities,
	progress,
	getHost,
	available,
	codexWorkspaceRef,
	supervisedAvailable,
	now,
	cancel,
	queueDependency,
}: {
	capabilities: Capabilities;
	progress: ProgressCache;
	getHost(): Host | undefined;
	available(): boolean;
	codexWorkspaceRef?(): string | undefined;
	supervisedAvailable(
		goal: boolean,
		workspaceRef?: string,
		assignee?: "claude" | "codex",
	): boolean;
	now(): number;
	queueDependency?(db: Database, work: Work): string;
	cancel(
		db: Database,
		work: Work,
		reason: "cancel" | "amend" | "forgotten",
		operationId?: string,
	): void;
}) {
	function start(
		db: Database,
		input: StartInput,
		host: Host,
		authorization?: NonNullable<Work["supervision"]>["authorization"],
		goalMode?: Work["mode"],
		works?: WorksTarget,
		choices?: readonly WorksChoice[],
	) {
		const revision = input.toolchainRevisionId;
		const { set, binding, bindingRevision, readsImage, readOnly, codex } =
			taskBinding(capabilities, db, input, Boolean(works || choices));
		const codexWorkspace = requireCodexWorkspace(
			codex,
			host,
			works ?? choices,
			codexWorkspaceRef?.(),
			authorization,
		);
		if (!codex && !works && !choices && !authorization && !available())
			throw new Error("claude_task_unavailable");
		const at = now();
		const request = verifiedRequest(db, host, input);
		const image = readsImage ? selectedImage(db, input, host) : undefined;
		const deadline = Math.min(
			at + binding.timeLimits.runMs,
			input.deadline ?? Infinity,
			authorization?.deadline ?? Infinity,
		);
		if (deadline <= at) throw new Error("claude_deadline_exceeded");
		const work: Work = {
			...(codex ? { engine: "codex" } : {}),
			...(codexWorkspace ? { codexWorkspaceRef: codexWorkspace } : {}),
			...(image ? { image } : {}),
			...(works ? { works } : {}),
			id: isGoalExecutionSource(input.source) ? input.source.runId : newId(),
			source: input.source,
			binding: bindingRevision,
			request,
			references: input.references,
			profile: set.profile,
			skills: [...set.skills],
			deadline,
			generation: 0,
			revision: 0,
			status: choices ? "waiting_user" : "queued",
			summary: "依頼を受け付けました。",
			observedAt: at,
			startedAt: at,
			memo: "",
			question: choices ? questionForWorks(choices, deadline) : null,
			...(choices && revision
				? {
						worksChoice: { candidates: choices, toolchainRevisionId: revision },
					}
				: {}),
			questionFromRunner: false,
			result: null,
			observation: null,
			calls: 0,
			executions: 0,
			turnsReserved: 0,
			turnsUsedBeforeExecution: 0,
			maxCalls: Math.min(binding.limits.parentCalls, binding.limits.modelCalls),
			maxExecutions:
				input.source.conversationId === null
					? Math.min(1, binding.limits.childCalls)
					: binding.limits.childCalls,
			attemptMs: binding.timeLimits.inferenceMs,
			decisionId: null,
			decisionMode: "work",
			progressCalls: 0,
			progressSeq: -1,
			progressAt: at,
			effect: null,
			executionId: null,
			previousId: null,
			answers: [],
			amendments: [],
			notice: choices ? newId() : null,
			forgotten: false,
			holdsWorkspace: false,
			stop: undefined,
			mode: goalMode ?? (readOnly ? "analysis" : "work"),
			conversationSummary: binding.conversationSummary,
			...(authorization && input.toolchainRevisionId
				? {
						supervision: {
							authorization,
							toolchainRevisionId: input.toolchainRevisionId,
						},
					}
				: {}),
		};
		holdStartingWorkspace(db, host, work);
		save(db, work, at);
		return work;
	}
	const task: TaskLifecyclePort = {
		startInTransaction(db, input) {
			const host = getHost();
			if (
				!host ||
				!isStandardExecutionSource(input.source) ||
				!input.source.messageId ||
				input.source.origin ||
				!host.validSourceInTransaction(db, input.source)
			)
				throw new Error("claude_task_unavailable");
			return view(start(db, input, host));
		},
		controlInTransaction(db, conversationId, raw, messageId) {
			const host = getHost();
			if (!host) throw new Error("claude_task_unavailable");
			const input = executionControl.parse(raw);
			const work = getDirect(db, input.workRef, conversationId);
			const { source } = work;
			if (!isStandardExecutionSource(source))
				throw new Error("claude_work_not_found");
			if (input.action === "status")
				return statusView(db, work, host, progress, now());
			if (work.revision !== input.expectedRevision)
				throw new Error("execution_revision_conflict");
			if (terminal(work)) throw new Error("execution_terminal");
			if (input.action === "cancel") {
				cancel(db, work, "cancel");
				return view(work);
			}
			if (
				work.deadline <= now() ||
				!isStandardExecutionSource(work.source) ||
				!host.validSourceInTransaction(db, work.source)
			)
				throw new Error("claude_source_invalid");
			if (work.status === "stopping") throw new Error("claude_stopping");
			const authority = host.controlSourceInTransaction(
				db,
				conversationId,
				messageId,
				work.source,
			);
			if (!authority) throw new Error("claude_source_invalid");
			if (input.action === "amend") {
				if (work.worksChoice) throw new Error("prototype_target_required");
				if (!input.request || work.amendments.length >= 8)
					throw new Error("claude_amend_invalid");
				source.amendments = [...(source.amendments ?? []), authority];
				work.amendments.push({ messageId, text: input.request });
				cancel(db, work, "amend");
				if (work.engine === "codex") {
					work.summary = "追加指示を次の実行として受け付けました。";
					save(db, work, now());
				}
				return view(work);
			}
			const answer = questionAnswer.safeParse(input.input);
			const question = work.question;
			if (
				!answer.success ||
				!question ||
				question.id !== input.questionRef ||
				question.expiresAt <= now()
			)
				throw new Error("invalid_answer");
			source.responses = [...(source.responses ?? []), authority];
			if (work.worksChoice) {
				answerWorksChoice(db, host, work, authority.request, now());
				save(db, work, now());
				return view(work);
			}
			if (work.dependency?.id === question.id) {
				if (!queueDependency)
					throw new Error("prototype_dependency_unavailable");
				answerWorksDependency(
					db,
					host,
					work,
					authority.request,
					now(),
					queueDependency,
				);
				save(db, work, now());
				return view(work);
			}
			applyDirectAnswer(db, host, work, question, messageId, answer.data);
			work.observedAt = now();
			save(db, work, now());
			return view(work);
		},
		viewInTransaction(db, id) {
			const work = read(db, id);
			return work && !work.forgotten && isStandardExecutionSource(work.source)
				? statusView(db, work, getHost(), progress, now())
				: null;
		},
		cancelInTransaction(db, conversationId, id) {
			cancel(db, getDirect(db, id, conversationId), "cancel");
		},
		forgetInTransaction(db, id) {
			const host = getHost();
			const work = read(db, id);
			if (!work || !host || !isStandardExecutionSource(work.source)) return;
			closeQuestion(db, host, work);
			work.forgotten = true;
			work.request = "";
			work.memo = "";
			work.references = [];
			delete work.image;
			work.answers = [];
			work.amendments = [];
			work.result = null;
			work.observation = null;
			work.knownEvidenceRefs = [];
			work.eventExcerpts = [];
			work.eventCursor = 0;
			work.pendingRunnerQuestion = null;
			cancel(db, work, "forgotten");
		},
	};
	return {
		task,
		validImageInTransaction(
			db: Database,
			conversationId: string,
			references: readonly Work["references"][number][],
		) {
			return !!resolveTaskImage(db, getHost(), conversationId, references);
		},
		worksTask: createWorksTaskPort(
			task,
			getHost,
			(db, input, host, target, choices) =>
				start(
					db,
					input,
					host,
					target &&
						worksAuthorization(target, input.deadline ?? now() + 900_000),
					undefined,
					target,
					choices,
				),
		),
		goal: createGoalTaskPort({
			getHost,
			available,
			now,
			cancel,
			start: (db, host, source, mode) =>
				start(db, goalInput(source), host, undefined, mode),
		}),
		supervised: createSupervisedTaskPort({
			getHost,
			now,
			cancel,
			available: (db, input, workspaceRef) =>
				supervisedAvailable(
					!!input.source.goal,
					workspaceRef,
					taskBinding(capabilities, db, input, false).codex
						? "codex"
						: "claude",
				),
			start,
		}),
	};
}

function holdStartingWorkspace(db: Database, host: Host, work: Work) {
	if (!work.supervision) return;
	const lease = workWorkspace(host, work).hold(
		db,
		work.id,
		work.supervision.authorization,
	);
	if (!lease && !work.works) throw new Error("claude_workspace_busy");
	if (lease && typeof lease !== "object")
		throw new Error("claude_workspace_lease_unavailable");
	if (lease) {
		work.supervision.lease = lease;
		work.holdsWorkspace = true;
	}
}

function applyDirectAnswer(
	db: Database,
	host: Host,
	work: Work,
	question: NonNullable<Work["question"]>,
	messageId: string,
	answer: string,
) {
	work.answers.push({ messageId, question: question.prompt, answer });
	if (work.questionFromRunner) {
		work.effect = {
			kind: "reply",
			id: newId(),
			questionId: question.id,
			answer: answer,
		};
		work.status = "waiting_child";
		work.summary = "回答を受け取り、Claude Code の作業を再開しています。";
	} else {
		work.status = "deciding";
		work.summary = "回答を受け取り、次の作業を判断しています。";
	}
	closeQuestion(db, host, work);
}

function createWorksTaskPort(
	task: TaskLifecyclePort,
	getHost: () => Host | undefined,
	start: (
		db: Database,
		input: Parameters<TaskLifecyclePort["startInTransaction"]>[1],
		host: Host,
		target?: WorksTarget,
		choices?: readonly WorksChoice[],
	) => Work,
): TaskLifecyclePort {
	return {
		...task,
		inputParameters: z.toJSONSchema(worksArguments),
		startInTransaction(db, input) {
			const host = getHost();
			if (
				!host?.works ||
				!isStandardExecutionSource(input.source) ||
				!input.source.messageId ||
				input.source.origin ||
				!host.validSourceInTransaction(db, input.source)
			)
				throw new Error("prototype_task_unavailable");
			const parsed = worksArguments.safeParse(input.arguments ?? {});
			if (!parsed.success) throw new Error("prototype_target_invalid");
			try {
				const target = host.works.select({
					name: parsed.data.projectName,
					references: input.references,
				});
				return view(start(db, input, host, target));
			} catch (error) {
				if (
					!(error instanceof WorksSelectionRequired) ||
					!error.choices.length ||
					!host.works.pick
				)
					throw error;
				return view(start(db, input, host, undefined, error.choices));
			}
		},
	};
}

function getDirect(db: Database, id: string, conversationId: string) {
	const work = read(db, id);
	if (
		!work ||
		work.forgotten ||
		!isStandardExecutionSource(work.source) ||
		work.source.conversationId !== conversationId
	)
		throw new Error("claude_work_not_found");
	return work;
}
