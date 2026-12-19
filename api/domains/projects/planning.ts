import type { Database } from "bun:sqlite";
import type {
	ProjectRequest,
	ProjectSummary,
	ProjectVersion,
} from "./contracts";
import type { Options } from "./ports";
import type { createProjectFolders } from "./folders";
import { digestOf, validatePlan } from "./plan";
import * as rows from "./repository";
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
		const payload = validatePlan(await planner!.prepare(captured, signal));
		if (
			captured.workspace &&
			payload.tasks.some(
				({ workspaceRef }) => workspaceRef !== captured.workspace?.workspaceRef,
			)
		)
			throw new Error("project_plan_invalid");
		return store.write((db) => {
			signal.throwIfAborted();
			const { request } = scope(db, owner, projectId, requestId);
			if (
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
			const version: ProjectVersion = {
				id: crypto.randomUUID(),
				projectId,
				requestId,
				previousId: request.versionId ?? captured.previous?.id ?? null,
				hash: digestOf(payload),
				payload,
			};
			rows.insertVersion(db, version);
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
