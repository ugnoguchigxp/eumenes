import type { Database } from "bun:sqlite";
import {
	isStandardExecutionSource,
	isSupervisedExecutionSource,
} from "../tool-runtime";
import type { Host, Work } from "./contracts";
import { codexCompletionMessage } from "./works-result";

export const newId = () => crypto.randomUUID();

const unavailableWorkspace: Host["workspace"] = {
	hold: () => false,
	release: () => {},
};

export function workWorkspace(
	host: Host,
	work: Pick<Work, "source" | "supervision" | "works" | "codexWorkspaceRef">,
) {
	if (work.works)
		return host.works?.workspace(work.works) ?? unavailableWorkspace;
	const authorization = work.supervision?.authorization;
	const sharedRef = work.codexWorkspaceRef ?? authorization?.workspaceRef;
	const shared = sharedRef ? host.codexWorkspace?.(sharedRef) : undefined;
	if (shared || work.codexWorkspaceRef) return shared ?? unavailableWorkspace;
	return authorization &&
		isSupervisedExecutionSource(work.source) &&
		work.source.goal
		? (host.goalWorkspace?.(authorization.workspaceRef) ?? host.workspace)
		: host.workspace;
}

export function closeQuestion(db: Database, host: Host, work: Work) {
	if (work.supervision) work.supervision.presentation = undefined;
	if (isStandardExecutionSource(work.source)) {
		if (work.notice) host.revokeInTransaction(db, work.notice);
		if (work.deliveredNotice)
			host.revokeInTransaction(db, work.deliveredNotice);
	}
	work.notice = null;
	work.deliveredNotice = undefined;
	work.question = null;
	work.questionFromRunner = false;
	work.pendingRunnerQuestion = null;
	delete work.parkedQuestionExecutionId;
}

export function finish(
	db: Database,
	host: Host,
	work: Work,
	status: NonNullable<Work["result"]>["status"],
	summary: string,
	result: Pick<
		NonNullable<Work["result"]>,
		"fulfilled" | "missing" | "refs" | "developmentSource"
	> = {
		fulfilled: [],
		missing: [],
		refs: [],
	},
) {
	closeQuestion(db, host, work);
	delete work.dependency;
	if (work.supervision?.answerDelivery?.state === "pending")
		work.supervision.answerDelivery.state = "failed";
	work.status = status;
	work.summary = summary;
	work.result = { status, summary, ...result };
	Object.assign(work.result, codexCompletionMessage(work, status, summary));
	work.notice = work.forgotten ? null : newId();
	work.effect = null;
	work.decisionId = null;
	if (work.holdsWorkspace) {
		const confirmed = !work.executionId || work.stop === "confirmed";
		workWorkspace(host, work).release(
			db,
			work.id,
			confirmed,
			work.supervision?.lease,
		);
		work.holdsWorkspace = false;
		if (work.works && work.executions > 0 && confirmed) work.idlePending = true;
	}
}
