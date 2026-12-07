import type { Capabilities } from "../../domains/capabilities";
import type { QueueService } from "../../domains/queue";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { Receipt } from "../../domains/inference";
import {
	MARKDOWN_COMPOSE_ADAPTER,
	createMarkdownCompose,
	type MarkdownService,
} from "../../domains/markdown";
import {
	executionControl,
	isStandardExecutionSource,
	type DomainAdapter,
} from "../../domains/tool-runtime";

export function describeMarkdownComposeAdapter() {
	return {
		owner: "markdown",
		operations: new Map(),
		queries: new Set<string>(),
		inputAdapters: new Map(),
		projections: new Set<string>(),
		availability: "availability:markdown-compose@1",
		task: true,
	};
}

export function createMarkdownComposeAdapter(
	compose: ReturnType<typeof createMarkdownCompose<Receipt>>,
	capabilities: () => Capabilities,
): DomainAdapter {
	return {
		ref: MARKDOWN_COMPOSE_ADAPTER,
		describe: describeMarkdownComposeAdapter,
		availableInTransaction: compose.available,
		artifactAvailableInTransaction: () => false,
		task: {
			startInTransaction(db, input) {
				const { source, toolchainRevisionId, bindingRevisionId } = input;
				if (
					!isStandardExecutionSource(source) ||
					source.origin ||
					!source.conversationId ||
					!source.messageId ||
					!toolchainRevisionId
				)
					throw new Error("markdown_compose_requires_user");
				const set = capabilities().toolchainSetInTransaction(
					db,
					toolchainRevisionId,
				);
				const fixed = set.binding;
				const binding = set.binding?.document;
				if (
					!fixed ||
					binding?.execution !== "task" ||
					binding.adapterRef !== MARKDOWN_COMPOSE_ADAPTER ||
					set.binding?.revisionId !== bindingRevisionId ||
					!binding.limits.materials
				)
					throw new Error("markdown_compose_binding_invalid");
				return compose.startInTransaction(db, {
					source: {
						conversationId: source.conversationId,
						messageId: source.messageId,
						runId: source.runId,
						request: source.request,
						digest: source.digest,
					},
					request: input.request,
					toolchainRevisionId,
					bindingRevisionId: fixed.revisionId,
					profile: set.profile,
					skills: set.skills,
					deadline: Math.min(
						input.deadline ?? Infinity,
						Date.now() + binding.timeLimits.runMs,
					),
					attemptMs: binding.timeLimits.inferenceMs,
					modelCalls: binding.limits.modelCalls,
					searches: binding.limits.searches,
					materials: binding.limits.materials,
				});
			},
			controlInTransaction: (db, conversationId, raw, messageId) =>
				compose.controlInTransaction(
					db,
					conversationId,
					executionControl.parse(raw),
					messageId,
				),
			viewInTransaction: compose.viewInTransaction,
			cancelInTransaction: compose.cancelInTransaction,
			forgetInTransaction: compose.forgetInTransaction,
		},
		invokeInTransaction() {
			throw new Error("task_lifecycle_required");
		},
		snapshotInTransaction: () => null,
		readInTransaction: () => null,
		sourceInTransaction: () => null,
		targetInput: () => ({}),
	};
}

export function registeredCompose(
	store: SqliteStore,
	queue: QueueService,
	markdown: MarkdownService | undefined,
	capabilities: () => Capabilities,
) {
	if (!markdown) return undefined;
	const service = createMarkdownCompose<Receipt>({
		store,
		queue,
		generated: markdown.generated,
		bindingCurrentInTransaction(db, work) {
			return (
				capabilities().toolchainBindingInTransaction(
					db,
					work.toolchainRevisionId,
					{ retained: true },
				)?.binding.revisionId === work.bindingRevisionId
			);
		},
	});
	return {
		service,
		adapter: createMarkdownComposeAdapter(service, capabilities),
	};
}
