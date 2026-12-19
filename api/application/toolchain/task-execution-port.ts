import { isDevelopmentGrant } from "../../domains/development-supervision/contracts";
import {
	claudeWorkspace,
	ordinaryClaudeWorkspaceRef,
} from "../work/claude-code-task-adapter";
import { pipelineContract } from "../pipelines/pipeline-contract";
import { adoptTaskResources } from "./task-execution-resources";
import {
	agencyHoldsExecution,
	autonomousActionSource,
} from "../../domains/dialogue";
import { taskAutonomy } from "./task-autonomy";
import { pipelineComponents } from "../pipelines/component-catalog";
import type { CollaborationInteract } from "../collaboration/collaboration-backends";
import { configureCollaboration } from "../collaboration/collaboration-wiring";
import type { CollaborationHost } from "../collaboration/collaboration-host";
import {
	executionNoticeResult,
	isStandardExecutionSource,
	isSupervisedExecutionSource,
} from "../../domains/tool-runtime";
import type { AgentRuntime } from "../../domains/agent-runtime";
import { type Capabilities } from "../../domains/capabilities";
import type { ConversationService } from "../../domains/conversation";
import type {
	DialogueService,
	ToolchainRoutingPort,
} from "../../domains/dialogue";
import type { ExecutionInference } from "../../domains/inference";
import type { MemoryService } from "../../domains/memory";
import type { Database } from "bun:sqlite";
import type {
	AdapterRegistry,
	ChildExecution,
	ExecutionView,
	ToolchainExecutionPort,
} from "../../domains/tool-runtime";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { taskChildContext } from "./task-execution-catalog";
import { taskExecutionDispatch } from "./task-execution-dispatch";
import { taskExecutionSources } from "./task-execution-sources";
import { taskExecutionStops } from "./task-execution-stops";
import { reference, result, total } from "./task-execution-values";

export type TaskExecutionHost = {
	claudeImage?: import("../../domains/claude-code").Host["imageInTransaction"];
	works?: import("../../domains/claude-code").Host["works"];
	developmentSupervision?: ReturnType<
		typeof import("../../domains/development-supervision").createDevelopmentSupervision
	>;
	webNote?: import("../../domains/web-note").WebNoteService;
	claudeCode?: import("../../domains/claude-code").ClaudeCodeService;
	claudeWorkspaceRefs?: readonly string[];
	settings?: Pick<
		import("../../domains/settings").SettingsService,
		"inTransaction"
	>;
	collaboration?: CollaborationHost;
	interact?: CollaborationInteract;
	queue: import("../../domains/queue").QueueService;
	store: SqliteStore;
	capabilities: Capabilities;
	agents: AgentRuntime;
	routing: ToolchainRoutingPort;
	registry: AdapterRegistry;
	dialogue: DialogueService;
	conversation: ConversationService;
	memory?: MemoryService;
	inference: Pick<
		ExecutionInference,
		"captureUserControlInTransaction" | "executeStream" | "acceptInTransaction"
	>;
	media?: import("./task-media-execution").TaskMediaPorts;
	legacy?: import("./task-legacy-execution").TaskLegacyPorts;
	browser?: import("../../domains/browser").BrowserService;
	/** Resolves the `resource` references handed to sub-agents (absent: such a reference is invalid). */
	resources?: import("../../domains/resources").ResourceRegistry;
};

/**
 * Sends an execution's notice to its conversation (the conversation answers it as a background run). False when
 * the execution no longer has a dialogue source (nothing to answer).
 */
export function sendExecutionNotice(
	host: {
		dialogue: Pick<
			DialogueService,
			"executionSourceInTransaction" | "notifyInTransaction"
		>;
		agents: {
			executions: Pick<AgentRuntime["executions"], "sourceRunInTransaction">;
		};
	},
	db: Database,
	view: ExecutionView,
	eventId: string,
	projection: "summary" | "reference" = "summary",
): boolean {
	const { dialogue, agents } = host;
	const root = agents.executions.sourceRunInTransaction(db, view.id) ?? "";
	if (autonomousActionSource(db, root, Date.now()) && !view.question)
		return true;
	if (
		!dialogue.executionSourceInTransaction(
			db,
			agents.executions.sourceRunInTransaction(db, view.id) ?? "",
		) &&
		!autonomousActionSource(
			db,
			agents.executions.sourceRunInTransaction(db, view.id) ?? "",
			Date.now(),
		)
	)
		return false;
	dialogue.notifyInTransaction(db, {
		requestId: eventId,
		conversationId: view.conversationId,
		text: JSON.stringify({
			kind: view.question ? "task_question" : "task_result",
			workRef: view.id,
			revision: view.revision,
			status: view.status,
			...(projection === "summary"
				? {
						request: view.request.slice(0, 500),
						question: view.question,
						result: executionNoticeResult(view.result),
					}
				: {}),
		}),
	});
	return true;
}
function configureWebNote(
	host: TaskExecutionHost,
	port: ToolchainExecutionPort,
) {
	const { dialogue } = host;
	const note = host.webNote;
	if (!note) return;
	note.configure({
		supervised: host.developmentSupervision && {
			authorizeInTransaction(db, input) {
				const grant = host.developmentSupervision!.authorizeInTransaction(
					db,
					input,
				);
				return grant && !isDevelopmentGrant(grant)
					? { deadline: grant.scope.deadline }
					: null;
			},
			deliverInTransaction(db, source, view) {
				return host.developmentSupervision!.observeInTransaction(
					db,
					source,
					view.id,
				);
			},
		},
		validSourceInTransaction: port.validSourceInTransaction,
		revokeDeliveryInTransaction: dialogue.revokeExecutionNoticeInTransaction,
		deliveryStateInTransaction: dialogue.noticeDeliveryInTransaction,
		deliverInTransaction(db, view, eventId) {
			// The agency reads an autonomous note from its ledger: there is no notice to send.
			const root = note.sourceRunInTransaction(db, view.id);
			if (root && autonomousActionSource(db, root, Date.now())) return true;
			// Work the agent holds as the user's assignment is reported by the agent: no notice run.
			if (agencyHoldsExecution(db, view.id)) return true;
			return !sendExecutionNotice(
				{
					dialogue,
					agents: {
						executions: { sourceRunInTransaction: note.sourceRunInTransaction },
					},
				},
				db,
				view,
				eventId,
				"reference",
			);
		},
	});
}
function configureClaudeCode(
	host: TaskExecutionHost,
	port: ToolchainExecutionPort,
) {
	const claude = host.claudeCode;
	claude?.configure({
		imageInTransaction: host.claudeImage,
		works: host.works,
		codexWorkspace: (ref) =>
			ref === claude.codexWorkspaceRef ? claudeWorkspace(ref) : undefined,
		workspace: claudeWorkspace(ordinaryClaudeWorkspaceRef, {
			parallel: !!host.developmentSupervision,
		}),
		...(host.claudeWorkspaceRefs
			? {
					goalWorkspace: (ref: string) =>
						claudeWorkspace(ref, { parallel: true }),
				}
			: {}),
		supervised: host.developmentSupervision && {
			authorizeInTransaction(db, input) {
				const grant = host.developmentSupervision!.authorizeInTransaction(
					db,
					input,
				);
				return grant && isDevelopmentGrant(grant) ? grant.scope : null;
			},
			observeInTransaction(db, source, view) {
				return host.developmentSupervision!.observeInTransaction(
					db,
					source,
					view.id,
				);
			},
		},
		controlSourceInTransaction: port.controlSourceInTransaction,
		validReferenceInTransaction(db, source, ref) {
			const owner = isSupervisedExecutionSource(source)
				? host.developmentSupervision?.parentSourceInTransaction(db, source)
				: source;
			return !!owner && port.validReferenceInTransaction(db, owner, ref);
		},
		validSourceInTransaction: port.validSourceInTransaction,
		revokeInTransaction(db, eventId) {
			host.dialogue.revokeExecutionNoticeInTransaction(db, eventId);
		},
		deliverInTransaction(db, view, eventId) {
			if (agencyHoldsExecution(db, view.id)) return true;
			return sendExecutionNotice(
				{
					dialogue: host.dialogue,
					agents: {
						executions: {
							sourceRunInTransaction: claude.sourceRunInTransaction,
						},
					},
				},
				db,
				view,
				eventId,
				"reference",
			);
		},
	});
}

function configureBrowserSource(
	host: TaskExecutionHost,
	port: ToolchainExecutionPort,
) {
	const { agents, conversation } = host;
	host.browser?.setTaskExecutionSource((db, frozen) => {
		const child = (frozen as { execution?: ChildExecution } | null)?.execution;
		if (!child || !agents.executions.authorizeChildInTransaction(db, child))
			return null;
		if (
			!port.validSourceInTransaction(db, child.source) ||
			child.refs.some(
				(ref) => !port.validReferenceInTransaction(db, child.source, ref),
			)
		)
			return null;
		const answer = child.resume
			? conversation.messageInTransaction(db, child.resume.answerMessageId)
					?.message
			: null;
		if (
			child.resume &&
			(!answer ||
				answer.role !== "user" ||
				answer.conversationId !== child.source.conversationId ||
				!port.controlSourceInTransaction(
					db,
					child.source.conversationId,
					answer.id,
					child.source,
				))
		)
			return null;
		return [
			child.source.request,
			...(child.source.amendments ?? []).map((update) => update.request),
			...(child.source.responses ?? []).map((update) => update.request),
			...(answer ? [answer.text] : []),
		].join("\n");
	});
}

function checkBoundExecutionFlag(
	host: TaskExecutionHost,
	db: Database,
	child: ChildExecution,
	raw: unknown,
	flag: "preservesOnCloseInTransaction" | "continuesAfterRestartInTransaction",
): boolean {
	if (!isStandardExecutionSource(child.source)) return false;
	let adapterRef: string | undefined;
	let operationId: string | undefined;
	if (raw) {
		const ref = reference.parse(raw);
		if (ref.kind !== "bound") return false;
		adapterRef = ref.adapterRef;
		operationId = ref.operationId;
	} else {
		const dispatched = host.agents.executionChildReceiptInTransaction(
			db,
			child.dispatchId ?? child.id,
		);
		if (dispatched?.action) {
			const command = JSON.parse(dispatched.root.input_json ?? "{}").command as
				{ adapterRef?: string } | undefined;
			adapterRef = command?.adapterRef;
			operationId = dispatched.action.operation_id;
		}
	}
	if (!adapterRef || !operationId) return false;
	const fn = host.registry.get(adapterRef)?.execution?.[flag];
	return Boolean(fn?.(db, operationId, child));
}

/** Composition of public operations. Only execution types dispatch here; the model chooses the purpose. */
export function configureTaskExecution(host: TaskExecutionHost) {
	const {
		store,
		capabilities,
		agents,
		routing,
		registry,
		dialogue,
		inference,
	} = host;
	const stopExternal = taskExecutionStops(host.queue, registry, agents);
	const context = taskChildContext(host);
	const { available, resolve, bound, research } = context;
	const port: ToolchainExecutionPort = {
		autonomyInTransaction: taskAutonomy(host, context),
		childDeadlineInTransaction(db, revisionId, deadline) {
			const binding = capabilities.toolchainBindingInTransaction(db, revisionId)
				?.binding.document;
			const limit =
				binding && "timeLimits" in binding
					? binding.timeLimits?.runMs
					: undefined;
			return limit ? Math.min(deadline, Date.now() + limit) : deadline;
		},
		...taskExecutionSources(host, context),
		cardInTransaction: routing.cardInTransaction,
		async find(query, source, signal, options) {
			if (!isStandardExecutionSource(source)) return [];
			const vector = await routing.embedQuery(query, signal).catch((error) => {
				signal.throwIfAborted();
				if (!options?.lexicalFallback) throw error;
				return undefined;
			});
			if (!vector && !options?.lexicalFallback)
				throw new Error("embedding_unavailable");
			return store.read(
				(db) =>
					routing.routeInTransaction(db, {
						runId: source.runId,
						text: query,
						query: vector ?? undefined,
						lexicalFallback: options?.lexicalFallback,
						available: new Set(
							available(db, source.runId)
								.filter(
									(e) =>
										source.origin !== "autonomous" ||
										port.autonomyInTransaction?.(db, e.revisionId).automatic,
								)
								.map((e) => e.id),
						),
						strict: true,
					}).cards,
			);
		},
		...taskExecutionDispatch(host, context, (db, source, ref, start, limit) =>
			port.readReferenceInTransaction(db, source, ref, start, limit),
		),
		currentInTransaction(db, child, raw) {
			if (!isStandardExecutionSource(child.source))
				throw new Error("execution_source_invalid");
			if (raw === null)
				return result(
					"cancelled",
					{ kind: "research" },
					"dispatch_not_started",
					total(child, 0),
				);
			const ref = reference.parse(raw);
			if (ref.kind === "research") return research(db, child, ref.calls ?? 0);
			if (ref.kind === "bound") return bound(db, child, raw);
			if (ref.kind === "media")
				return host.media!.currentInTransaction(db, child, raw);
			if (ref.kind === "legacy")
				return host.legacy!.currentInTransaction(db, child, raw);
			return result(
				"failed",
				raw,
				"execution_result_unavailable",
				total(child, 0),
			);
		},
		adoptInTransaction(db, child, outcome) {
			if (!isStandardExecutionSource(child.source)) return false;
			resolve(db, child);
			adoptTaskResources(host, db, child, outcome);
			const ref = reference.parse(outcome.ref);
			if (ref.kind === "research" && outcome.state !== "running")
				return (
					["failed", "cancelled", "expired"].includes(outcome.state) ||
					agents.adoptExecutionChildInTransaction(db, ref.dispatchId!)
				);
			return true;
		},
		cancelInTransaction(db, child, raw) {
			if (!isStandardExecutionSource(child.source)) return;
			const dispatched = agents.executionChildReceiptInTransaction(
				db,
				child.dispatchId ?? child.id,
			);
			if (!raw && dispatched?.action) {
				const command = JSON.parse(dispatched.root.input_json ?? "{}")
					.command as { adapterRef?: string } | undefined;
				if (command?.adapterRef) {
					registry
						.get(command.adapterRef)
						?.execution?.cancelInTransaction(
							db,
							dispatched.action.operation_id,
							child,
						);
					stopExternal(
						db,
						command.adapterRef,
						dispatched.action.operation_id,
						child,
					);
				}
			}
			agents.cancelExecutionChildInTransaction(
				db,
				child.dispatchId ?? child.id,
			);
			if (!raw) {
				host.media?.cancelInTransaction(db, child, null);
				return;
			}
			const ref = reference.parse(raw);
			if (ref.kind === "bound" && ref.operationId && ref.adapterRef) {
				registry
					.get(ref.adapterRef)
					?.execution?.cancelInTransaction(db, ref.operationId, child);
				stopExternal(db, ref.adapterRef, ref.operationId, child);
			}
			if (ref.kind === "media") host.media?.cancelInTransaction(db, child, raw);
			if (ref.kind === "legacy")
				host.legacy?.cancelInTransaction(db, child, raw);
		},
		preservesOnCloseInTransaction: (db, child, raw) =>
			checkBoundExecutionFlag(
				host,
				db,
				child,
				raw,
				"preservesOnCloseInTransaction",
			),
		continuesAfterRestartInTransaction: (db, child, raw) =>
			checkBoundExecutionFlag(
				host,
				db,
				child,
				raw,
				"continuesAfterRestartInTransaction",
			),
		validateAnswerInTransaction(db, child, outcome, input) {
			if (!isStandardExecutionSource(child.source)) return false;
			const ref = reference.parse(outcome.ref);
			if (ref.kind === "bound" && ref.operationId && ref.adapterRef)
				return (
					registry
						.get(ref.adapterRef)
						?.execution?.validateAnswerInTransaction(
							db,
							ref.operationId,
							input,
						) ?? false
				);
			if (ref.kind === "research")
				return (
					typeof input === "string" && input.length > 0 && input.length <= 8000
				);
			if (ref.kind === "legacy")
				return (
					host.legacy?.validateAnswerInTransaction(
						db,
						child,
						outcome.ref,
						input,
					) ?? false
				);
			if (ref.kind !== "question") return false;
			return dialogue.executionCommands.validateAnswer(
				routing.commandSetInTransaction(db, child.chainRevisionId).binding,
				ref.answerSchema!,
				input,
			);
		},
		purgeSourcesInTransaction(db, source, children) {
			if (!isStandardExecutionSource(source)) return;
			agents.deleteTaskDataInTransaction(db, source.runId);
			for (const child of children)
				host.media?.purgeCallInTransaction(db, child.id);
			host.browser?.purgeTaskExecutionInTransaction(
				db,
				children[0]?.executionId ?? "",
			);
		},
		flush: () => {
			for (const adapter of registry.all()) adapter.afterCommit?.();
		},
		revokeDeliveryInTransaction: dialogue.revokeExecutionNoticeInTransaction,
		deliveryStateInTransaction: dialogue.noticeDeliveryInTransaction,
		deliverInTransaction(db, view, eventId) {
			const root = agents.executions.sourceRunInTransaction(db, view.id);
			if (root && autonomousActionSource(db, root, Date.now())) {
				if (view.question) {
					sendExecutionNotice(host, db, view, eventId);
					return false;
				}
				return true;
			}
			// Work the agent holds (an assignment) is reported by the agent: the conversation gets no notice run.
			if (agencyHoldsExecution(db, view.id)) return true;
			// The durable collaboration watcher delivers to the owning specialist session.
			if (host.collaboration?.works.ownsChild(db, view.id, view.conversationId))
				return true;
			if (
				!dialogue.executionSourceInTransaction(
					db,
					agents.executions.sourceRunInTransaction(db, view.id) ?? "",
				)
			)
				return true;
			sendExecutionNotice(host, db, view, eventId);
			return false;
		},
		// A run follows the revision it started from (its definition is frozen in the run): a later revision of the
		// same pipeline does not stop it; withdrawing the planner or its adapter does.
		pipelineInTransaction: (db, revisionId) =>
			pipelineContract(host, db, revisionId),
		pipelineCatalogInTransaction: (db, source) =>
			pipelineComponents(host, context, db, source),
		stepToolchainInTransaction: (db, toolchainId, source) =>
			isStandardExecutionSource(source)
				? (available(db, source.runId).find((entry) => entry.id === toolchainId)
						?.revisionId ?? null)
				: null,
		controlInTransaction(db) {
			const sets = capabilities.toolchainsInTransaction(db).flatMap((d) => {
				const bound = capabilities.toolchainBindingInTransaction(
					db,
					d.revisionId,
				);
				return bound?.binding.document.execution === "task" &&
					bound.binding.document.adapterRef === "adapter:task-execution@1"
					? [capabilities.toolchainSetInTransaction(db, d.revisionId)]
					: [];
			});
			if (
				sets.length !== 1 ||
				!inference.captureUserControlInTransaction ||
				!inference.executeStream
			)
				return null;
			const set = sets[0]!,
				binding = set.binding!.document;
			if (binding.execution !== "task") return null;
			return {
				revisionId: set.binding!.revisionId,
				instructions: [set.profile, ...set.skills].join("\n\n"),
				runMs: binding.timeLimits.runMs,
				limits: binding.limits,
			};
		},
	};
	agents.executions.configure(port);
	configureWebNote(host, port);
	configureClaudeCode(host, port);
	configureCollaboration(host, port);
	configureBrowserSource(host, port);
	return port;
}
