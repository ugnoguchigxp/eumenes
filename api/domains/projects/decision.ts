import { rejectConsultation } from "./consultation-diagnostics";
import { ensureChanges } from "./repository/control";
import type { createProjectFolders } from "./folders";
import { current } from "./repository/adopted";
import type { Database } from "bun:sqlite";
import { planningCanStart } from "./preparation";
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
	goalCurrent: (
		db: Database,
		projectId: string,
		requestId: string,
	) => boolean = () => true,
) {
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
		if (
			value.decision === "approve" &&
			!goalCurrent(db, value.projectId, value.requestId)
		)
			rejectConsultation("basis_changed");
		const version = rows
			.versions(db, request.projectId)
			.find((v) => v.id === request.versionId);
		const reply = rows.message(db, owner, value.replyId);
		if (request.presentationId !== value.presentationId)
			rejectConsultation("presentation_changed");
		if (request.conversationId !== value.conversationId)
			rejectConsultation("wrong_contact");
		if (request.contactGeneration !== value.contactGeneration)
			rejectConsultation("authority_expired");
		if (!version) rejectConsultation("version_missing");
		if (
			!current(
				db,
				request,
				folders.selected(db, owner, request.projectId, request.id)
					?.workspaceRef,
			)
		)
			rejectConsultation("basis_changed");
		if (version.hash !== value.versionHash)
			rejectConsultation("version_changed");
		if (reply?.role !== "user") rejectConsultation("invalid_reply");
		if (reply.requestId !== request.id) rejectConsultation("wrong_request");
		if (reply.conversationId !== request.conversationId)
			rejectConsultation("wrong_contact");
		if (!rows.replyFollowsPresentation(db, reply.id, value.presentationId))
			rejectConsultation("earlier_reply");
		if (rows.decisionByPresentation(db, value.presentationId))
			rejectConsultation("already_decided");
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
			if (!planningCanStart(version.payload, now(), request.contactGeneration))
				rejectConsultation("authority_expired");
			if (rows.executionAccepted(db, request))
				rejectConsultation("already_started");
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
