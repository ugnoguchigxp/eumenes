import type { Database } from "bun:sqlite";
import type { ProjectRequest } from "./contracts";
import type { ConsultationOrigin } from "./consultation-contracts";
import { conversationRequests, decisionByPresentation } from "./repository";
import { threads } from "./repository/consultations";
import { requirementsQuestionId } from "./repository/requirements";
import { pendingQuestion } from "./repository/results";
import { requestState } from "./repository/sources";
import { pendingFolder } from "./repository/pending-folder";

export function pendingRequest(
	db: Database,
	owner: string,
	r: ProjectRequest,
	now: Parameters<typeof pendingQuestion>[3],
	conversationEntry: boolean,
) {
	return pendingQuestion(db, r.projectId, r.id, now)
		? "answer"
		: requirementsQuestionId(db, r.projectId, r.id)
			? "requirements"
			: conversationEntry && pendingFolder(db, owner, r)
				? "folder"
				: r.presentationId && !decisionByPresentation(db, r.presentationId)
					? "decision"
					: undefined;
}

/** No private titles, documents, prior answers or destination aliases are needed for work intake. */
export function conversationIntake(
	db: Database,
	{ owner, conversationId }: ConsultationOrigin,
	now: Parameters<typeof pendingQuestion>[3],
) {
	let ongoing = false;
	for (const r of conversationRequests(db, owner, conversationId)) {
		if (requestState(db, r.projectId, r.id) !== "current") continue;
		ongoing = true;
		if (pendingRequest(db, owner, r, now, true))
			return { ongoing, awaitingAnswer: true };
	}
	return {
		ongoing: ongoing || threads(db, owner, conversationId).length > 0,
		awaitingAnswer: false,
	};
}
