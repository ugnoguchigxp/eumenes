import type { Database } from "bun:sqlite";
import * as rows from "./repository";
import type { ProjectStore } from "./ports";
import type { ProjectMessage } from "./contracts";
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

	return {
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
