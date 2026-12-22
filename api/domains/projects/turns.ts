import { ensureChanges } from "./repository/control";
import type { Database } from "bun:sqlite";
import * as rows from "./repository";
import type { ProjectStore } from "./ports";
import type { ProjectMessage, ProjectRequest } from "./contracts";
import {
	requirementsQuestionId,
	setRequirementsQuestion,
} from "./repository/requirements";
import { pendingQuestion } from "./repository/results";

export function createProjectTurns(store: ProjectStore, now: () => number) {
	function read(db: Database, owner: string, inputId: string) {
		const receipt = rows.intake(db, owner, inputId);
		if (receipt?.route !== "project" || !receipt.messageId) return null;
		const input = rows.message(db, owner, receipt.messageId);
		return input ? { input, answer: rows.response(db, owner, inputId) } : null;
	}
	function respondInTransaction(
		db: Database,
		owner: string,
		inputId: string,
		text: string,
		versionId?: string,
	) {
		const turn = read(db, owner, inputId);
		if (!turn) throw new Error("project_not_found");
		if (turn.answer) return turn.answer;
		const request = rows.readRequest(
			db,
			turn.input.projectId,
			turn.input.requestId,
		);
		if (!request || request.conversationId !== turn.input.conversationId)
			throw new Error("project_revision_changed");
		const message: ProjectMessage = {
			...turn.input,
			id: crypto.randomUUID(),
			role: "assistant",
			text: text.slice(0, 16_000),
			createdAt: new Date(now()).toISOString(),
		};
		rows.sendResponse(db, owner, inputId, message);
		if (versionId) rows.linkMessageDocument(db, message, versionId);
		return message;
	}

	function requirements(db: Database, owner: string, request: ProjectRequest) {
		const id = requirementsQuestionId(db, request.projectId, request.id);
		const question = id && rows.message(db, owner, id);
		if (!question) return null;
		const [initial, ...exchanges] = rows
			.projectMessages(db, request.projectId)
			.filter((m) => m.requestId === request.id && m.id !== question.id);
		return {
			question,
			history: [...(initial ? [initial] : []), ...exchanges.slice(-12)],
		};
	}

	return {
		noticeInTransaction(
			db: Database,
			request: ProjectRequest,
			id: string,
			text: string,
			versionId?: string,
		) {
			const message: ProjectMessage = {
				id,
				projectId: request.projectId,
				requestId: request.id,
				conversationId: request.conversationId,
				role: "assistant",
				text,
				createdAt: new Date(now()).toISOString(),
			};
			rows.insertMessage(db, message);
			if (versionId) rows.linkMessageDocument(db, message, versionId);
			return message;
		},
		moveContactInTransaction(
			db: Database,
			owner: string,
			request: ProjectRequest,
			conversationId: string,
		) {
			ensureChanges(db);
			if (request.conversationId === conversationId) return request;
			rows.moveContact(db, request, conversationId);
			const { projectId, id: requestId, versionId, presentationId } = request;
			const next: ProjectRequest = {
				...request,
				conversationId,
				contactGeneration: request.contactGeneration + 1,
				presentationId: null,
			};
			const id = requirementsQuestionId(db, projectId, requestId);
			const question = id && rows.message(db, owner, id);
			const createdAt = new Date(now()).toISOString();
			if (question) {
				const delivered = {
					...question,
					id: crypto.randomUUID(),
					conversationId,
					createdAt,
				};
				rows.insertMessage(db, delivered);
				setRequirementsQuestion(db, next, delivered.id);
			}
			if (
				versionId &&
				presentationId &&
				!rows.decisionByPresentation(db, presentationId)
			) {
				next.presentationId = crypto.randomUUID();
				const message: ProjectMessage = {
					id: next.presentationId,
					projectId,
					requestId,
					conversationId,
					role: "assistant",
					text: "引き継いだ計画です。この内容で実装を始めていいですか？",
					createdAt,
				};
				rows.insertMessage(db, message);
				rows.linkMessageDocument(db, message, versionId);
				rows.present(db, next, versionId, next.presentationId);
			}
			return next;
		},
		context(owner: string, conversationId: string) {
			return store.read((db) =>
				rows.contexts(db, owner, conversationId).map((request) => ({
					request,
					title: rows.readProject(db, owner, request.projectId)!.title,
					version:
						rows
							.versions(db, request.projectId)
							.find((version) => version.id === request.versionId) ?? null,
					decision: request.presentationId
						? (rows.decisionByPresentation(db, request.presentationId)
								?.decision ?? null)
						: null,
					question: pendingQuestion(db, request.projectId, request.id, now()),
					requirements: requirements(db, owner, request),
				})),
			);
		},
		generalInTransaction: rows.resolveGeneral,
		action(owner: string, id: string) {
			return store.read((db) => rows.turnAction(db, owner, id));
		},
		read(owner: string, inputId: string) {
			return store.read((db) => read(db, owner, inputId));
		},
		list(owner: string, conversationId: string) {
			return store.read((db) =>
				rows.turnIds(db, owner, conversationId).flatMap((id) => {
					const turn = read(db, owner, id);
					return turn ? [{ id, ...turn }] : [];
				}),
			);
		},
		readInTransaction: read,
		respondInTransaction,
		respond: (
			owner: string,
			inputId: string,
			text: string,
			versionId?: string,
		) =>
			store.write((db) =>
				respondInTransaction(db, owner, inputId, text, versionId),
			),
	};
}
