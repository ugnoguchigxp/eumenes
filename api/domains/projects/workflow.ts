import { ensureChanges } from "./repository/control";
import { frozen } from "./repository/adopted";
import type { Database } from "bun:sqlite";
import * as rows from "./repository";
import * as results from "./repository/results";
import type { ProjectStore } from "./ports";
import { requestState } from "./repository/sources";
import { invalidateCompletedFindings } from "./repository/preparation";

export function projectWorkflow(
	store: ProjectStore,
	now: () => number,
	goalCurrent: (
		db: Database,
		projectId: string,
		requestId: string,
	) => boolean = () => true,
) {
	function material(
		db: Database,
		ref: { projectId: string; requestId: string; versionId: string },
	) {
		const request = rows.readRequest(db, ref.projectId, ref.requestId);
		if (
			!request ||
			request.versionId !== ref.versionId ||
			requestState(db, ref.projectId, ref.requestId) !== "current" ||
			!goalCurrent(db, ref.projectId, ref.requestId)
		)
			return null;
		const version = rows
			.versions(db, ref.projectId)
			.find((v) => v.id === ref.versionId && v.requestId === request.id);
		const original = rows
			.projectMessages(db, ref.projectId)
			.find((m) => m.requestId === request.id && m.role === "user");
		const items = frozen(db, ref.projectId, ref.versionId)?.items;
		return version && original
			? {
					request,
					version,
					original: items?.length
						? { ...original, text: items.map((i) => i.body).join("\n") }
						: original,
				}
			: null;
	}
	return {
		material,
		directoryBaseline: rows.directoryBaseline,
		earlierCompletedRequest(
			db: Database,
			request: Parameters<typeof results.saveReport>[1],
		) {
			const prior = request.previousId;
			if (!prior || requestState(db, request.projectId, prior) !== "current")
				return undefined;
			return results
				.reports(db, request.projectId)
				.find(
					(report) =>
						report.requestId === prior && report.status === "completed",
				)?.requestId;
		},
		questionInTransaction: results.saveQuestion,
		pendingInTransaction: results.pendingQuestion,
		questionForExecution: results.questionForExecution,
		questionCountInTransaction: results.questionCount,
		closeQuestionInTransaction: results.closeQuestion,
		deliveredAnswersInTransaction: results.deliveredAnswers,
		recordEvidenceInTransaction: results.resultEvidence,
		evidenceInTransaction: results.evidenceOf,
		approvedDelegationsInTransaction: rows.approvedDelegations,
		repairForExecution: results.repairForExecution,
		linkRepairExecution: results.linkRepairExecution,
		reserveRepairInTransaction: results.reserveRepair,
		automaticAnswersInTransaction: results.automaticAnswers,
		answerInTransaction: (
			db: Database,
			owner: string,
			input: Parameters<typeof results.answerQuestion>[2],
		) => {
			ensureChanges(db);
			return results.answerQuestion(db, owner, input, now());
		},
		cancelInTransaction(
			db: Database,
			owner: string,
			input: Omit<Parameters<typeof results.answerQuestion>[2], "questionId">,
			stop: (db: Database, projectId: string, requestId: string) => boolean,
		) {
			const request = rows.readRequest(db, input.projectId, input.requestId);
			const reply = rows.message(db, owner, input.replyId);
			if (
				!request ||
				!reply ||
				reply.requestId !== request.id ||
				reply.conversationId !== request.conversationId ||
				input.conversationId !== request.conversationId ||
				input.contactGeneration !== request.contactGeneration
			)
				return false;
			return stop(db, request.projectId, request.id);
		},
		finishInTransaction(
			db: Database,
			ref: Parameters<typeof material>[1],
			data: {
				complete: boolean;
				body: string;
				conditions?: results.ReportCondition[];
				changed?: string[];
			},
		) {
			const current = material(db, ref);
			if (!current) return false;
			invalidateCompletedFindings(db, current.version, data.changed ?? []);
			results.saveReport(
				db,
				current.request,
				ref.versionId,
				data.complete ? "completed" : "remaining",
				data.body,
				new Date(now()).toISOString(),
				data.conditions,
			);
			return true;
		},
		reports: (db: Database, projectId: string) =>
			results.reports(db, projectId),
		conversationReports: (owner: string, conversationId: string) =>
			store.read((db) =>
				results.conversationReports(db, owner, conversationId),
			),
	};
}
