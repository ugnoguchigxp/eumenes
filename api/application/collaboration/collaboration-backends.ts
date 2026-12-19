import type { Database } from "bun:sqlite";
import { z } from "zod";
import { withinJsonLimits } from "../../infrastructure/json-limits";
import type { AgentRuntime } from "../../domains/agent-runtime";
import type { BrowserInteractService } from "../../domains/browser";
import type { ChildView, Ports, Source } from "../../domains/collaboration";
import { CONVERSATION_DEFAULT_PRINCIPAL } from "../../domains/conversation/contracts";
import type { DialogueService } from "../../domains/dialogue";
import type {
	ExecutionSource,
	ExecutionView,
	ToolchainExecutionPort,
} from "../../domains/tool-runtime";
import type { collaborationBrave } from "./collaboration-brave";

export type CollaborationInteract = BrowserInteractService & {
	setCollaborationSourceGuard(
		guard: (db: Database, source: unknown) => boolean,
	): void;
};
type InteractView = ReturnType<BrowserInteractService["statusInTransaction"]>;
const owner = CONVERSATION_DEFAULT_PRINCIPAL;
const sourceWithHistory = (
	source: Source,
	history: Source[],
): ExecutionSource => ({
	...source,
	responses: history
		.filter((item) => item.messageId !== source.messageId)
		.map(({ messageId, request, digest }) => ({ messageId, request, digest })),
});
export function executionChildView(view: ExecutionView): ChildView {
	const status =
		view.status === "queued" ||
		view.status === "deciding" ||
		view.status === "waiting_child" ||
		view.status === "stopping"
			? "running"
			: view.status === "waiting_user"
				? "waiting_user"
				: view.status === "interrupted"
					? "failed"
					: view.status;
	return {
		id: view.id,
		status,
		revision: view.revision,
		...(view.result?.summary !== undefined
			? { summary: view.result.summary }
			: {}),
		...(view.question
			? {
					question: {
						id: view.question.id,
						prompt: view.question.prompt,
						approval: false,
						revision: view.revision,
						...(view.question.expiresAt !== undefined
							? { expiresAt: view.question.expiresAt }
							: {}),
					},
					inputSchema: view.question.inputSchema,
				}
			: {}),
	};
}
function interactView(view: InteractView): ChildView {
	const status =
		view.state === "needs_input"
			? "waiting_user"
			: view.state === "queued" || view.state === "running"
				? "running"
				: view.state === "expired"
					? "failed"
					: view.state;
	return {
		id: view.runId,
		status,
		revision: view.revision,
		...(view.answer !== null || view.code !== null
			? { summary: view.answer ?? view.code! }
			: {}),
		...(view.question
			? {
					question: {
						id: view.question.id,
						prompt: view.question.text,
						approval: view.question.kind !== "text",
						revision: view.revision,
						generation: view.generation,
						...(view.question.deadline !== null
							? { expiresAt: view.question.deadline }
							: {}),
					},
				}
			: {}),
	};
}

/** Public execution operations only: no domain tables or independent execution loop. */
export function collaborationBackends(deps: {
	dialogue: DialogueService;
	agents: AgentRuntime;
	execution: ToolchainExecutionPort;
	interact?: CollaborationInteract;
	brave?: ReturnType<typeof collaborationBrave>;
	task: ReturnType<typeof import("./collaboration-task").collaborationTask>;
	interactAvailable(db: Database): boolean;
}): Ports {
	const { dialogue, agents, execution, interact, brave, task } = deps;
	interact?.setCollaborationSourceGuard((db, source) => {
		try {
			return (
				source !== null &&
				typeof source === "object" &&
				withinJsonLimits(source) &&
				execution.validSourceInTransaction(db, source as ExecutionSource)
			);
		} catch {
			return false;
		}
	});
	const browser = () => {
		if (!interact) throw new Error("collaboration_unavailable");
		return interact;
	};
	return {
		report: (db, sessionId, childId) =>
			dialogue.specialistResultTextInTransaction(db, sessionId, childId),
		source: (db, runId) =>
			dialogue.specialistExecutionSourceInTransaction(db, runId),
		closingSource: dialogue.specialistClosingSourceInTransaction,
		contributingSource: dialogue.specialistContributionInTransaction,
		authority: dialogue.specialistAuthorityInTransaction,
		continuation: task.continuation,
		amend: task.amend,
		available: (db, kind) =>
			kind === "task"
				? true
				: kind === "brave"
					? (brave?.available(db) ?? false)
					: !!interact && deps.interactAvailable(db),
		context(db, kind, source) {
			if (kind === "task")
				return {
					...task.context(db, source),
					brave: brave?.context(db, source),
				};
			if (kind === "brave") return brave?.context(db, source);
			return { available: deps.interactAvailable(db) };
		},
		check(_db, kind, value) {
			if (kind === "task") return { ok: true, value };
			if (kind === "brave") return brave!.check(value);
			const parsed = z
				.strictObject({ startUrl: z.url().max(2048) })
				.safeParse(value);
			return parsed.success
				? { ok: true, value: parsed.data }
				: { ok: false, issues: [{ path: "startUrl", rule: "url_required" }] };
		},
		start(db, kind, input) {
			if (
				kind === "task" &&
				input.value &&
				typeof input.value === "object" &&
				"brave" in input.value
			) {
				if (!brave) throw new Error("browser_disconnected");
				return brave.start(
					db,
					{
						...input,
						value: input.value.brave,
						previousChildId:
							input.previousChildId &&
							brave.owns(db, input.source, input.previousChildId)
								? input.previousChildId
								: undefined,
					},
					true,
				);
			}
			if (kind === "task") return task.start(db, input);
			if (kind === "brave") return brave!.start(db, input);
			const source = sourceWithHistory(input.source, input.history);
			if (
				!withinJsonLimits(source) ||
				!execution.validSourceInTransaction(db, source)
			)
				throw new Error("execution_source_invalid");
			if (!deps.interactAvailable(db))
				throw new Error("collaboration_unavailable");
			const { startUrl } = z
				.strictObject({ startUrl: z.url().max(2048) })
				.parse(input.value);
			return interactView(
				browser().startInTransaction(
					db,
					owner,
					input.requestId,
					{
						request: source.request,
						startUrl,
						conversationId: source.conversationId,
					},
					{
						source: { kind: "collaboration", source },
						executionId: input.workRef,
					},
				),
			);
		},
		view(db, kind, source, id) {
			if (kind === "task" && brave?.owns(db, source, id))
				return brave.view(db, source, id);
			if (kind === "task") return task.view(db, source, id);
			if (kind === "brave") return brave?.view(db, source, id) ?? null;
			return interactView(
				browser().statusInTransaction(db, owner, source.conversationId, id),
			);
		},
		answer(db, kind, source, response, child, input, history, workRef) {
			if (!child.question) throw new Error("collaboration_question_closed");
			if (
				kind === "brave" ||
				(kind === "task" && brave?.owns(db, source, child.id))
			)
				return brave!.answer(db, workRef, source, response, child, input);
			if (kind === "task") return task.answer(db, response, child, input);
			const value = child.question.approval
				? z.strictObject({ approved: z.boolean() }).parse(input)
				: z
						.strictObject({ text: z.string().trim().min(1).max(4000) })
						.parse(input);
			return interactView(
				browser().answerInTransaction(
					db,
					owner,
					{
						...value,
						runId: child.id,
						conversationId: source.conversationId,
						questionId: child.question.id,
						generation: child.question.generation,
						expectedRevision: child.revision,
					},
					{ kind: "collaboration", source: sourceWithHistory(source, history) },
				),
			);
		},
		forget(db, kind, source, workRef) {
			if (source.specialistSessionId)
				dialogue.forgetSpecialistObservationsInTransaction(
					db,
					source.specialistSessionId,
				);
			if (kind === "brave" || kind === "task") brave?.forget(db, workRef);
			else if (kind === "interact")
				browser().purgeExecutionInTransaction(db, workRef);
		},
		cancel(db, kind, source, id) {
			if (
				kind === "brave" ||
				(kind === "task" && brave?.owns(db, source, id))
			) {
				brave?.cancel(db, source, id);
				return;
			}
			if (kind === "task") {
				agents.executions.cancelByUserInTransaction(
					db,
					source.conversationId,
					id,
				);
				return;
			}
			browser().cancelInTransaction(db, owner, source.conversationId, id);
		},
		notify: dialogue.notifySpecialistInTransaction,
	};
}
