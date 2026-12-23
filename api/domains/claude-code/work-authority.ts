import type { Database } from "bun:sqlite";
import {
	isGoalExecutionSource,
	isStandardExecutionSource,
	isSupervisedExecutionSource,
} from "../tool-runtime";
import { codingCanonicalJSON } from "../coding";
import type { Host, SupervisedAuthority, Work } from "./contracts";

export function supervisedAuthority(
	host: Host,
	db: Database,
	work: Work,
	action: SupervisedAuthority["action"],
	input: Pick<
		SupervisedAuthority,
		"operationId" | "questionId" | "parentQuestionId" | "messageId"
	> = {},
) {
	if (
		work.works &&
		work.supervision &&
		isStandardExecutionSource(work.source)
	) {
		return action === "stop" ||
			action === "view" ||
			(host.validSourceInTransaction(db, work.source) &&
				host.works?.current(work.works))
			? work.supervision.authorization
			: null;
	}
	if (!work.supervision || !isSupervisedExecutionSource(work.source))
		return null;
	return (
		host.supervised?.authorizeInTransaction(db, {
			source: work.source,
			workId: work.id,
			bindingRevisionId: work.binding,
			toolchainRevisionId: work.supervision.toolchainRevisionId,
			request: work.request,
			action,
			...(input.operationId ? { operationId: input.operationId } : {}),
			...(input.questionId ? { questionId: input.questionId } : {}),
			...(input.parentQuestionId
				? { parentQuestionId: input.parentQuestionId }
				: {}),
			...(input.messageId ? { messageId: input.messageId } : {}),
		}) ?? null
	);
}

export function authorityCurrent(
	host: Host,
	db: Database,
	work: Work,
	action: "continue" | "inspect" = "continue",
) {
	if (isGoalExecutionSource(work.source))
		return host.goal?.modeInTransaction(db, work.source) === work.mode;
	const valid = work.supervision
		? codingCanonicalJSON(supervisedAuthority(host, db, work, action)) ===
			codingCanonicalJSON(work.supervision.authorization)
		: isStandardExecutionSource(work.source) &&
			host.validSourceInTransaction(db, work.source);
	return (
		valid &&
		(!work.image ||
			(typeof work.source.conversationId === "string" &&
				codingCanonicalJSON(
					host.imageInTransaction?.(
						db,
						work.source.conversationId,
						work.references[0]!,
					) ?? null,
				) === codingCanonicalJSON(work.image))) &&
		work.references.every(
			(reference) =>
				typeof work.source.conversationId === "string" &&
				host.validReferenceInTransaction(db, work.source, reference),
		)
	);
}
