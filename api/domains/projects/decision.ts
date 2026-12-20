import { ensureChanges } from "./repository/control";
import type { createProjectFolders } from "./folders";
import { current } from "./repository/adopted";
import type { Database } from "bun:sqlite";
import {
	approvalInput,
	type ApprovalInput,
	type ProjectRequest,
} from "./contracts";
import { digestOf } from "./plan";
import * as rows from "./repository";
import type { ExecutionPort, ProjectStore } from "./ports";

type ResolveRequest = (
	db: Database,
	owner: string,
	projectId: string,
	requestId: string,
) => { request: ProjectRequest };

export function createDecision(
	store: ProjectStore,
	scope: ResolveRequest,
	execution: ExecutionPort | undefined,
	now: () => number,
	folders: ReturnType<typeof createProjectFolders>,
) {
	const stale = () => new Error("project_revision_changed");
	function decideInTransaction(
		db: Database,
		owner: string,
		input: ApprovalInput,
	) {
		const value = approvalInput.parse(input);
		const { request } = scope(db, owner, value.projectId, value.requestId);
		const digest = digestOf(value);
		const replay = rows.approval(db, value.operationId);
		if (replay) {
			if (replay.digest !== digest) throw new Error("request_conflict");
			return { executionRef: replay.executionRef };
		}
		ensureChanges(db);
		const version = rows
			.versions(db, request.projectId)
			.find((v) => v.id === request.versionId);
		const reply = rows.message(db, owner, value.replyId);
		if (
			request.presentationId !== value.presentationId ||
			request.conversationId !== value.conversationId ||
			request.contactGeneration !== value.contactGeneration ||
			!version ||
			!current(
				db,
				request,
				folders.selected(db, owner, request.projectId, request.id)
					?.workspaceRef,
			) ||
			version.hash !== value.versionHash ||
			reply?.role !== "user" ||
			reply.requestId !== request.id ||
			reply.conversationId !== request.conversationId ||
			!rows.replyFollowsPresentation(db, reply.id, value.presentationId) ||
			rows.decisionByPresentation(db, value.presentationId)
		)
			throw stale();
		const allowed = new Set(
			version.payload.delegations
				.filter((item) => item.expiresAt > now())
				.map((item) => item.id),
		);
		if (
			(value.decision !== "approve" && value.delegations.length > 0) ||
			new Set(value.delegations).size !== value.delegations.length ||
			value.delegations.some((id) => !allowed.has(id))
		)
			throw new Error("project_delegation_invalid");
		let executionRef: string | null = null;
		if (value.decision === "approve") {
			if (rows.executionAccepted(db, request)) throw stale();
			if (!execution?.verifiedInTransaction(db, version))
				throw new Error("project_execution_unverified");
			executionRef = execution.acceptInTransaction(db, {
				request,
				version,
				approval: value,
			});
			if (!executionRef) throw new Error("project_execution_unverified");
		}
		rows.insertApproval(db, value, digest, executionRef);
		return { executionRef };
	}
	return {
		decide: (owner: string, input: ApprovalInput) =>
			store.write((db) => decideInTransaction(db, owner, input)),
		decideInTransaction,
	};
}
