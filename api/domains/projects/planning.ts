import { ensureChanges } from "./repository/control";
import * as adopted from "./repository/adopted";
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
	type Present = (
		db: Database,
		request: ProjectRequest,
		plan: PlannedProject,
	) => void;
	type Ticket = {
		id: string;
		owner: string;
		projectId: string;
		requestId: string;
		key: string;
	};
	const flights = new Map<
		string,
		{
			work: Promise<PlannedProject>;
			controller: AbortController;
			listeners: Set<Present>;
		}
	>();
	function reserve(
		db: Database,
		owner: string,
		projectId: string,
		requestId: string,
		publication?: string,
	) {
		ensureChanges(db);
		const { request } = scope(db, owner, projectId, requestId);
		const key = digestOf([
			owner,
			projectId,
			requestId,
			request.versionId,
			request.contactGeneration,
			adopted.material(db, request).digest,
			folders.selected(db, owner, projectId, requestId)?.workspaceRef,
		]);
		const prior = db
			.query<{ id: string }, [string]>(
				"SELECT id FROM project_plan_jobs WHERE job_key=? AND status IN ('queued','running')",
			)
			.get(key);
		const id = prior?.id ?? crypto.randomUUID();
		if (!prior)
			db.run(
				"INSERT INTO project_plan_jobs VALUES(?,?,?,?,'queued',NULL,?,?)",
				[id, key, projectId, requestId, publication ?? null, time()],
			);
		return { id, owner, projectId, requestId, key };
	}
	function launch(ticket: Ticket, signal: AbortSignal, present?: Present) {
		let shared = flights.get(ticket.id);
		if (!shared) {
			const controller = new AbortController();
			const listeners = new Set<Present>();
			const work = execute(ticket, controller.signal, listeners)
				.catch(async (e) => {
					await store.write((db) => {
						db.run(
							"UPDATE project_plan_jobs SET status=? WHERE id=? AND status IN ('queued','running')",
							[controller.signal.aborted ? "cancelled" : "failed", ticket.id],
						);
					});
					throw e;
				})
				.finally(() => flights.delete(ticket.id));
			shared = { controller, listeners, work };
			flights.set(ticket.id, shared);
		}
		if (present) shared.listeners.add(present);
		const abort = () => shared.controller.abort();
		if (signal.aborted) abort();
		else signal.addEventListener("abort", abort, { once: true });
		return shared.work.finally(() =>
			signal.removeEventListener("abort", abort),
		);
	}
	async function plan(
		owner: string,
		projectId: string,
		requestId: string,
		signal: AbortSignal,
		present?: Present,
	) {
		signal.throwIfAborted();
		const ticket = await store.write((db) =>
			reserve(db, owner, projectId, requestId),
		);
		return launch(ticket, signal, present);
	}
	return Object.assign(plan, {
		reserve,
		launch,
		cancel: (id: string) => flights.get(id)?.controller.abort(),
	});
	async function execute(
		ticket: Ticket,
		signal: AbortSignal,
		listeners: Set<Present>,
	) {
		const { owner, projectId, requestId } = ticket;
		const captured = await store.write((db) => {
			signal.throwIfAborted();
			if (
				!db.run(
					"UPDATE project_plan_jobs SET status='running' WHERE id=? AND status='queued'",
					[ticket.id],
				).changes
			)
				throw stale();
			if (reserve(db, owner, projectId, requestId).key !== ticket.key)
				throw stale();
			const { project, request } = scope(db, owner, projectId, requestId);
			if (requirementsQuestionId(db, projectId, requestId))
				throw new Error("project_requirements_pending");
			const workspace = folders.selected(db, owner, projectId, requestId);
			if (folderHost && !workspace) throw new Error("project_folder_required");
			if (!planner?.verifiedInTransaction(db, workspace))
				throw new Error("project_planner_unverified");
			const { messages, digest, selected } = adopted.material(db, request);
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
				project: selected.length
					? { ...project, purpose: messages.map((m) => m.text).join("\n") }
					: project,
				request,
				digest,
				selected,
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
			await planner!.prepare(
				{
					project: captured.project,
					messages: captured.messages,
					previous: captured.previous,
					workspace: captured.workspace,
					previousOutcome: captured.previousOutcome,
					directoryDigest,
				},
				signal,
			),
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
			ensureChanges(db);
			const { request } = scope(db, owner, projectId, requestId);
			if (
				requirementsQuestionId(db, projectId, requestId) ||
				request.contactGeneration !== captured.request.contactGeneration ||
				request.versionId !== captured.request.versionId ||
				adopted.material(db, request).digest !== captured.digest ||
				!db
					.query(
						"SELECT 1 FROM project_plan_jobs WHERE id=? AND status='running'",
					)
					.get(ticket.id) ||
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
			db.run(
				"UPDATE project_document_versions SET adopted=? WHERE project_id=? AND id=?",
				[
					JSON.stringify({
						items: captured.selected,
						workspace: captured.workspace?.workspaceRef,
					}),
					projectId,
					version.id,
				],
			);
			db.run(
				"UPDATE project_plan_jobs SET status='completed',version_id=? WHERE id=?",
				[version.id, ticket.id],
			);
			const presentationId = crypto.randomUUID();
			rows.present(db, request, version.id, presentationId);
			rows.touchProject(db, projectId, time());
			const planned = {
				version,
				presentationId,
				workspaceName: captured.workspace?.name,
			};
			for (const present of listeners) present(db, request, planned);
			return planned;
		});
	}
}
