import type {
	ConsultationGate,
	ConsultationOrigin,
} from "./consultation-contracts";
import type { createProjectPlanning } from "./planning";
import type { ProjectStore } from "./ports";
import * as rows from "./repository";
import * as records from "./repository/consultations";
import { linkPreparation, preparationAnswer } from "./repository/preparation";
import type { createProjectTurns } from "./turns";
import type { createProjectToolOperations } from "./tool-operations";
import type { Database } from "bun:sqlite";
import type { ProjectRequest } from "./contracts";
import type { createProjectFolders } from "./folders";
import type { PlanningChoice } from "./preparation-contracts";

export function reserveConsultationPlan(
	{
		plan,
		folders,
		turns,
	}: {
		plan: ReturnType<typeof createProjectPlanning>;
		folders: ReturnType<typeof createProjectFolders>;
		turns: ReturnType<typeof createProjectTurns>;
	},
	db: Database,
	o: ConsultationOrigin,
	request: ProjectRequest,
	choice: PlanningChoice | null,
) {
	const { owner, intakeId, publication } = o;
	const { projectId, id: requestId } = request;
	if (o.conversationEntry && !folders.selected(db, owner, projectId, requestId))
		return {
			ticket: undefined,
			answer: turns.respondInTransaction(
				db,
				owner,
				intakeId,
				"開発の目標を受け取りました。対象の登録済み作業フォルダーを教えてください。",
			),
		};
	return {
		ticket: plan.reserve(
			db,
			owner,
			projectId,
			requestId,
			publication,
			choice ?? undefined,
		),
		answer: o.conversationEntry
			? turns.respondInTransaction(
					db,
					owner,
					intakeId,
					"開発の目標を受け取りました。事前調査から進めます。",
				)
			: null,
	};
}

export function consultationPlan({
	store,
	time,
	plan,
	tools,
	turns,
}: {
	store: ProjectStore;
	time(): string;
	plan: ReturnType<typeof createProjectPlanning>;
	tools: ReturnType<typeof createProjectToolOperations>;
	turns: ReturnType<typeof createProjectTurns>;
}) {
	return async function launch(
		origin: ConsultationOrigin,
		gate: ConsultationGate,
		ticket: ReturnType<typeof plan.reserve>,
		signal: AbortSignal,
	) {
		const { owner, intakeId, conversationId } = origin;
		const current = () =>
			store.read((db) => gate.publication(db) === origin.publication);
		try {
			await plan.launch(
				ticket,
				signal,
				(db, request, planned) => {
					const receipt = records.active(db, origin);
					if (
						receipt.planId !== ticket.id ||
						gate.publication(db) !== origin.publication
					)
						return records.stale();
					const notice = !!receipt.background;
					const answer = planned.version
						? tools.presentInTransaction(
								db,
								owner,
								{
									intakeId,
									conversationId,
									messageId: receipt.inputId ?? records.stale(),
								},
								planned,
								notice,
							)
						: notice
							? turns.noticeInTransaction(
									db,
									request,
									ticket.id,
									preparationAnswer(planned.preparation),
								)
							: turns.respondInTransaction(
									db,
									owner,
									intakeId,
									preparationAnswer(planned.preparation),
								);
					if (!planned.version)
						linkPreparation(db, planned.preparation.id, answer.id);
					db.run(
						"UPDATE project_consultation_turns SET answer_id=?,version_id=? WHERE seq=?",
						[
							notice ? receipt.answerId : answer.id,
							planned.version?.id ?? null,
							receipt.seq,
						],
					);
					const presentation = notice
						? null
						: JSON.stringify({
								kind: planned.version ? "plan" : "preparation",
								ref: planned.version
									? planned.version.id
									: planned.preparation.id,
								revisionId: gate.artifact(db),
								sessionId: origin.screen?.sessionId,
								focus: origin.screen?.focus,
							});
					db.run(
						"UPDATE project_run_states SET status='completed',presentation=?,updated_at=? WHERE seq=?",
						[presentation, time(), receipt.seq],
					);
				},
				current,
			);
		} catch (error) {
			await store.write((db) => {
				const receipt = records.state(db, owner, intakeId);
				if (
					!receipt ||
					receipt.status !== "running" ||
					receipt.planId !== ticket.id
				)
					return;
				const request = rows.readRequest(
					db,
					ticket.projectId,
					ticket.requestId,
				);
				if (
					request?.conversationId !== conversationId ||
					gate.publication(db) !== origin.publication
				) {
					records.cancel(db, receipt, time(), "interrupted");
					return;
				}
				const text =
					error instanceof Error && error.message === "project_folder_required"
						? "要望を保存しました。計画には登録済みの作業フォルダーを指定してください。"
						: "要望は保存済みです。計画は確定せず、実装は始めていません。";
				if (receipt.background)
					turns.noticeInTransaction(db, request, ticket.id, text);
				else {
					const answer = turns.respondInTransaction(db, owner, intakeId, text);
					db.run(
						"UPDATE project_consultation_turns SET answer_id=? WHERE seq=?",
						[answer.id, receipt.seq],
					);
				}
				db.run(
					"UPDATE project_run_states SET status='failed',updated_at=? WHERE seq=?",
					[time(), receipt.seq],
				);
			});
		}
	};
}
