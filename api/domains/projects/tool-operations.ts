import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { createDecision } from "./decision";
import type { PlannedProject } from "./planning";
import type { ExecutionPort } from "./ports";
import * as rows from "./repository";
import { requestState } from "./repository/sources";
import type { createProjectTurns } from "./turns";
import type { projectWorkflow } from "./workflow";

export const projectOperations = {
	new: "projects.plan",
	continue: "projects.plan",
	requirements: "projects.plan",
	revise: "projects.plan",
	approve: "projects.decide",
	decline: "projects.decide",
	hold: "projects.decide",
	status: "projects.status",
	answer: "projects.answer",
	cancel: "projects.cancel",
} as const;

export const projectTurnGuard = z.strictObject({
	contactGeneration: z.number().int().nonnegative(),
	presentationId: z.uuid().nullable(),
	versionHash: z.string().nullable(),
});
const selection = z.object({
	action: z.enum([
		"new",
		"continue",
		"requirements",
		"revise",
		"approve",
		"decline",
		"hold",
		"status",
		"answer",
		"cancel",
	]),
	guard: projectTurnGuard,
	questionId: z.uuid().optional(),
	delegations: z.array(z.string()),
});

export const projectToolResult = z.strictObject({
	state: z.enum([
		"available",
		"planning",
		"planned",
		"status",
		"approved",
		"recorded",
		"answered",
		"cancelled",
		"unavailable",
	]),
	projectId: z.uuid().optional(),
	requestId: z.uuid().optional(),
	versionId: z.uuid().optional(),
});
type ToolResult = z.infer<typeof projectToolResult>;

export type ProjectToolOrigin = {
	intakeId: string;
	messageId: string;
	conversationId: string;
};

function readResult(db: Database, owner: string, operationId: string) {
	const record = db
		.query<{ result: string | null }, [string, string]>(
			"SELECT result FROM project_turn_actions WHERE owner=? AND intake_id=?",
		)
		.get(owner, operationId);
	return record?.result
		? projectToolResult.parse(JSON.parse(record.result))
		: null;
}

function saveResult(
	db: Database,
	owner: string,
	operationId: string,
	result: ToolResult,
) {
	db.run(
		"UPDATE project_turn_actions SET result=? WHERE owner=? AND intake_id=?",
		[JSON.stringify(result), owner, operationId],
	);
	return result;
}

export function createProjectToolOperations({
	decision,
	workflow,
	execution,
	turns,
}: {
	decision: ReturnType<typeof createDecision>;
	workflow: ReturnType<typeof projectWorkflow>;
	execution: ExecutionPort | undefined;
	turns: ReturnType<typeof createProjectTurns>;
}) {
	function boundTurn(
		db: Database,
		owner: string,
		origin: ProjectToolOrigin,
		operation: string,
	) {
		const turn = turns.readInTransaction(db, owner, origin.intakeId);
		const saved = selection.safeParse(
			rows.turnAction(db, owner, origin.intakeId),
		);
		if (
			!turn ||
			!saved.success ||
			turn.input.id !== origin.messageId ||
			turn.input.conversationId !== origin.conversationId ||
			projectOperations[saved.data.action] !== operation
		)
			throw new Error("project_operation_unavailable");
		const { projectId, requestId } = turn.input;
		const { contactGeneration } = saved.data.guard;
		const request = rows.readRequest(db, projectId, requestId);
		if (
			!request ||
			request.conversationId !== origin.conversationId ||
			request.contactGeneration !== contactGeneration ||
			requestState(db, projectId, requestId) !== "current"
		)
			throw new Error("project_revision_changed");
		return { ...saved.data, projectId, requestId, contactGeneration };
	}

	return {
		readInTransaction: readResult,
		invokeInTransaction(
			db: Database,
			owner: string,
			origin: ProjectToolOrigin,
			operation: string,
		) {
			const turn = boundTurn(db, owner, origin, operation);
			const previous = readResult(db, owner, origin.intakeId);
			if (previous) return { result: previous, replay: true };
			const { projectId, requestId, contactGeneration } = turn;
			const reference = { projectId, requestId };
			if (operation === "projects.plan")
				return {
					result: { state: "planning", ...reference } satisfies ToolResult,
					replay: false,
				};
			const input = {
				...reference,
				conversationId: origin.conversationId,
				contactGeneration,
				replyId: origin.messageId,
			};
			const outcome = runOperation(db, owner, origin.intakeId, input, turn);
			turns.respondInTransaction(db, owner, origin.intakeId, outcome.text);
			const result = saveResult(db, owner, origin.intakeId, {
				state: outcome.state,
				...reference,
			});
			return { result, replay: false };
		},
		presentInTransaction(
			db: Database,
			owner: string,
			origin: ProjectToolOrigin,
			planned: PlannedProject,
			asNotice = false,
		) {
			const { projectId, requestId } = boundTurn(
				db,
				owner,
				origin,
				"projects.plan",
			);
			if (
				planned.version.projectId !== projectId ||
				planned.version.requestId !== requestId
			)
				throw new Error("project_revision_changed");
			const text =
				planned.version.payload.preparation?.goal === "plan"
					? "設計・実装計画書ができました。"
					: planned.workspaceName
						? `作業フォルダーは「${planned.workspaceName}」です。この計画で実装を始めていいですか？`
						: "この計画で実装を始めていいですか？";
			const answer = asNotice
				? turns.noticeInTransaction(
						db,
						rows.readRequest(db, projectId, requestId)!,
						planned.presentationId,
						text,
						planned.version.id,
					)
				: turns.respondInTransaction(
						db,
						owner,
						origin.intakeId,
						text,
						planned.version.id,
					);
			saveResult(db, owner, origin.intakeId, {
				state: "planned",
				projectId,
				requestId,
				versionId: planned.version.id,
			});
			return answer;
		},
	};

	function runOperation(
		db: Database,
		owner: string,
		intakeId: string,
		input: Parameters<typeof workflow.cancelInTransaction>[2],
		turn: z.infer<typeof selection>,
	): { state: ToolResult["state"]; text: string } {
		switch (turn.action) {
			case "status": {
				const active =
					execution
						?.activeInTransaction(db, input.projectId)
						.filter(({ requestId }) => requestId === input.requestId) ?? [];
				return {
					state: "status",
					text: active.length
						? active.map((task) => `${task.label} · ${task.status}`).join("\n")
						: "実行中のタスクはありません。計画と過去の結果はプロジェクトから確認できます。",
				};
			}
			case "answer": {
				const sent =
					turn.questionId &&
					workflow.answerInTransaction(db, owner, {
						...input,
						questionId: turn.questionId,
					});
				return sent
					? {
							state: "answered",
							text: "回答を担当に渡すために受け付けました。",
						}
					: {
							state: "unavailable",
							text: "回答を送れる有効な質問がありません。",
						};
			}
			case "cancel": {
				const stopped =
					execution?.cancelInTransaction &&
					workflow.cancelInTransaction(
						db,
						owner,
						input,
						execution.cancelInTransaction,
					);
				return stopped
					? {
							state: "cancelled",
							text: "停止を依頼しました。作業場所は担当の停止を確認してから解放します。",
						}
					: { state: "unavailable", text: "停止できる実行はありません。" };
			}
			case "approve":
			case "decline":
			case "hold": {
				const { presentationId, versionHash } = turn.guard;
				if (!presentationId || !versionHash)
					throw new Error("project_revision_changed");
				const result = decision.decideInTransaction(db, owner, {
					...input,
					operationId: intakeId,
					presentationId,
					versionHash,
					decision: turn.action,
					delegations: turn.delegations,
				});
				return result.executionRef
					? { state: "approved", text: "了承を記録し、実装を受け付けました。" }
					: { state: "recorded", text: "実装を開始せず、判断を保存しました。" };
			}
			default:
				throw new Error("project_operation_unavailable");
		}
	}
}
