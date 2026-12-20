import type { Database } from "bun:sqlite";
import type {
	ProjectRequest,
	ProjectSummary,
	ProjectVersion,
} from "./contracts";
import type { Options } from "./ports";
import type { createProjectFolders } from "./folders";
import { digestOf, directoryBaselineDigest, validatePlan } from "./plan";
import * as rows from "./repository";
import { requirementsQuestionId } from "./repository/requirements";
import { reports, requestAnswers } from "./repository/results";
import { requestState } from "./repository/sources";
export type PlannedProject = {
	version: ProjectVersion;
	presentationId: string;
	workspaceName?: string;
};
const stale = () => new Error("project_revision_changed");

export function createProjectPlanning({
	store,
	planner,
	folders,
	folderHost,
	scope,
	time,
}: Pick<Options, "store" | "planner" | "folderHost"> & {
	folders: ReturnType<typeof createProjectFolders>;
	scope(
		db: Database,
		owner: string,
		projectId: string,
		requestId: string,
	): { project: ProjectSummary; request: ProjectRequest };
	time(): string;
}) {
	return async function plan(
		owner: string,
		projectId: string,
		requestId: string,
		signal: AbortSignal,
		present?: (
			db: Database,
			request: ProjectRequest,
			plan: PlannedProject,
		) => void,
	) {
		const captured = store.read((db) => {
			const { project, request } = scope(db, owner, projectId, requestId);
			if (requirementsQuestionId(db, projectId, requestId))
				throw new Error("project_requirements_pending");
			const workspace = folders.selected(db, owner, projectId, requestId);
			if (folderHost && !workspace) throw new Error("project_folder_required");
			if (!planner?.verifiedInTransaction(db, workspace))
				throw new Error("project_planner_unverified");
			const messages = rows
				.projectMessages(db, projectId)
				.filter((message) => message.requestId === request.id);
			const prior =
				request.previousId &&
				requestState(db, projectId, request.previousId) !== "withdrawn"
					? rows.readRequest(db, projectId, request.previousId)
					: null;
			const previous =
				rows
					.versions(db, projectId)
					.find((v) => v.id === (request.versionId ?? prior?.versionId)) ??
				null;
			const report =
				prior &&
				reports(db, projectId).find(
					(entry) =>
						entry.requestId === prior.id && entry.versionId === prior.versionId,
				);
			return {
				project,
				request,
				messages,
				previous,
				workspace,
				previousOutcome: prior
					? {
							requestId: prior.id,
							answers: requestAnswers(db, projectId, prior.id),
							decision: prior.presentationId
								? (rows.decisionByPresentation(db, prior.presentationId)
										?.decision ?? null)
								: null,
							report: report
								? {
										versionId: report.versionId,
										status: report.status,
										body: report.body,
									}
								: null,
						}
					: null,
			};
		});
		const directoryBaseline = captured.workspace?.directory
			? folderHost?.snapshotDirectory?.(captured.workspace.root, signal)
			: undefined;
		if (captured.workspace?.directory && !directoryBaseline)
			throw new Error("project_directory_unavailable");
		const directoryDigest =
			directoryBaseline && directoryBaselineDigest(directoryBaseline);
		const plannedPayload = validatePlan(
			await planner!.prepare({ ...captured, directoryDigest }, signal),
		);
		if (
			plannedPayload.sourceDirectory ||
			(directoryDigest && plannedPayload.sourceCommit) ||
			(captured.workspace &&
				plannedPayload.tasks.some(
					({ workspaceRef }) =>
						workspaceRef !== captured.workspace?.workspaceRef,
				))
		)
			throw new Error("project_plan_invalid");
		const payload = directoryDigest
			? { ...plannedPayload, sourceDirectory: directoryDigest }
			: plannedPayload;
		return store.write((db) => {
			signal.throwIfAborted();
			const { request } = scope(db, owner, projectId, requestId);
			if (
				requirementsQuestionId(db, projectId, requestId) ||
				request.contactGeneration !== captured.request.contactGeneration ||
				request.versionId !== captured.request.versionId ||
				rows
					.projectMessages(db, projectId)
					.filter((message) => message.requestId === request.id).length !==
					captured.messages.length ||
				folders.selected(db, owner, projectId, requestId)?.workspaceRef !==
					captured.workspace?.workspaceRef ||
				!planner!.verifiedInTransaction(db, captured.workspace)
			)
				throw stale();
			if (rows.executionAccepted(db, request)) throw stale();
			if (
				captured.workspace?.directory &&
				directoryBaselineDigest(
					folderHost!.snapshotDirectory!(captured.workspace.root, signal),
				) !== directoryDigest
			)
				throw stale();
			const version: ProjectVersion = {
				id: crypto.randomUUID(),
				projectId,
				requestId,
				previousId: request.versionId ?? captured.previous?.id ?? null,
				hash: digestOf(payload),
				payload,
			};
			rows.insertVersion(db, version, directoryBaseline);
			const presentationId = crypto.randomUUID();
			rows.present(db, request, version.id, presentationId);
			rows.touchProject(db, projectId, time());
			const planned = {
				version,
				presentationId,
				workspaceName: captured.workspace?.name,
			};
			present?.(db, request, planned);
			return planned;
		});
	};
}
