import { ensureChanges } from "./repository/control";
import * as adopted from "./repository/adopted";
import type { Database } from "bun:sqlite";
import type {
	ProjectRequest,
	ProjectSummary,
	ProjectVersion,
} from "./contracts";
import type { Options, PreparationInput, PrivatePlanner } from "./ports";
import type { createProjectFolders } from "./folders";
import { digestOf, directoryBaselineDigest, validatePlan } from "./plan";
import * as rows from "./repository";
import { requirementsQuestionId } from "./repository/requirements";
import { reports, requestAnswers } from "./repository/results";
import { requestState } from "./repository/sources";
import {
	evaluation,
	reusablePreparation,
	saveEvaluation,
	savePreparation,
	storeSession,
} from "./repository/preparation";
import { validatePreparation, validatePreparedPlan } from "./preparation";
import { defaultPlanning, type PlanningChoice } from "./preparation-contracts";
import {
	currentPreparationChoice,
	finishPreparationStep,
	recordPreparationStep,
	reservePreparationProgress,
	setPreparationReason,
} from "./repository/preparation-progress";
export type PlannedProject = {
	version: ProjectVersion;
	presentationId: string;
	workspaceName?: string;
};
export type PreparationResult = {
	preparation: {
		id: string;
		design: string;
		reason: "requested" | "external_unconfirmed" | "worker_unavailable";
	};
	version?: undefined;
};
type Result = PlannedProject | PreparationResult;
const stale = () => new Error("project_revision_changed");

type Context = Pick<Options, "store" | "planner" | "folderHost"> & {
	folders: ReturnType<typeof createProjectFolders>;
	goalCurrent?: (db: Database, projectId: string, requestId: string) => boolean;
	scope(
		db: Database,
		owner: string,
		projectId: string,
		requestId: string,
	): { project: ProjectSummary; request: ProjectRequest };
	time(): string;
};
type Present = (db: Database, request: ProjectRequest, plan: Result) => void;
type Ticket = {
	id: string;
	owner: string;
	projectId: string;
	requestId: string;
	key: string;
	choice: PlanningChoice;
};
type Reserve = (
	db: Database,
	owner: string,
	project: string,
	request: string,
	publication?: string,
	choice?: PlanningChoice,
	locked?: boolean,
) => Ticket;

export function createProjectPlanning(context: Context) {
	const { store, planner, folders, time, scope } = context;
	const flights = new Map<
		string,
		{
			work: Promise<Result>;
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
		requested?: PlanningChoice,
		locked = false,
	) {
		ensureChanges(db);
		const { request } = scope(db, owner, projectId, requestId);
		const saved =
			!requested && planner?.research
				? currentPreparationChoice(db, owner, request)
				: null;
		const selected = requested ?? saved ?? defaultPlanning;
		const resolved = locked
			? selected
			: (planner?.select?.(selected) ?? selected);
		const choice: PlanningChoice = planner?.research
			? {
					goal: resolved.goal,
					assignee: resolved.assignee,
					externalResearch: resolved.externalResearch ?? "when_needed",
				}
			: resolved;
		const key = digestOf([
			owner,
			projectId,
			requestId,
			request.versionId,
			request.contactGeneration,
			adopted.material(db, request).digest,
			folders.selected(db, owner, projectId, requestId)?.workspaceRef,
			choice,
		]);
		const prior = db
			.query<{ id: string }, [string]>(
				"SELECT id FROM project_plan_jobs WHERE job_key=? AND status IN ('queued','running')",
			)
			.get(key);
		const id = prior?.id ?? crypto.randomUUID();
		if (!prior) {
			db.run(
				"INSERT INTO project_plan_jobs VALUES(?,?,?,?,'queued',NULL,?,?)",
				[id, key, projectId, requestId, publication ?? null, time()],
			);
			if (planner?.research) reservePreparationProgress(db, id, choice);
		}
		return { id, owner, projectId, requestId, key, choice };
	}
	function launch(
		ticket: Ticket,
		signal: AbortSignal,
		present?: Present,
		valid = () => true,
	) {
		let shared = flights.get(ticket.id);
		if (!shared) {
			const controller = new AbortController();
			const listeners = new Set<Present>();
			const work = executePlan(
				context,
				reserve,
				ticket,
				controller.signal,
				listeners,
				valid,
			)
				.catch(async (e) => {
					planner?.failed?.(e);
					await planner?.release?.(ticket.id).catch(() => {});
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
		present?: (
			db: Database,
			request: ProjectRequest,
			plan: PlannedProject,
		) => void,
		choice?: PlanningChoice,
	) {
		signal.throwIfAborted();
		const ticket = await store.write((db) =>
			reserve(db, owner, projectId, requestId, undefined, choice),
		);
		const result = await launch(
			ticket,
			signal,
			present &&
				((db, request, value) => {
					if (value.version) present(db, request, value);
				}),
		);
		if (!result.version) throw new Error("project_preparation_only");
		return result;
	}
	return Object.assign(plan, {
		reserve,
		launch,
		cancel: (id: string) => flights.get(id)?.controller.abort(),
		preparationEnabled: !!planner?.research,
	});
}

function capturePlan(
	{ planner, folders, folderHost, scope, goalCurrent }: Context,
	reserve: Reserve,
	db: Database,
	ticket: Ticket,
	signal: AbortSignal,
) {
	const { owner, projectId, requestId } = ticket;
	signal.throwIfAborted();
	if (goalCurrent?.(db, projectId, requestId) === false) throw stale();
	if (
		!db.run(
			"UPDATE project_plan_jobs SET status='running' WHERE id=? AND status='queued'",
			[ticket.id],
		).changes
	)
		throw stale();
	if (
		reserve(db, owner, projectId, requestId, undefined, ticket.choice, true)
			.key !== ticket.key
	)
		throw stale();
	const { project, request } = scope(db, owner, projectId, requestId);
	if (requirementsQuestionId(db, projectId, requestId))
		throw new Error("project_requirements_pending");
	const workspace = folders.selected(db, owner, projectId, requestId);
	if (folderHost && !workspace) throw new Error("project_folder_required");
	if (
		!planner ||
		(!planner.research && !planner.verifiedInTransaction(db, workspace))
	)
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
			.find((v) => v.id === (request.versionId ?? prior?.versionId)) ?? null;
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
		original: rows
			.projectMessages(db, projectId)
			.find((row) => row.requestId === requestId && row.role === "user"),
		digest,
		selected,
		messages,
		previous,
		workspace,
		evaluation:
			planner.research && workspace
				? evaluation(db, projectId, workspace.workspaceRef)
				: null,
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
}

function preparationSteps(
	store: Context["store"],
	job: string,
	generation: number,
	time: Context["time"],
	current: (db: Database) => void,
): NonNullable<PreparationInput["steps"]> {
	return {
		async run(role, input, work, evidence) {
			const id = crypto.randomUUID();
			await store.write((db) => {
				current(db);
				recordPreparationStep(db, {
					id,
					job,
					role,
					generation,
					input,
					at: time(),
				});
			});
			try {
				const result = await work(id);
				const facts = evidence(result);
				await store.write((db) => {
					current(db);
					finishPreparationStep(db, { id, job, at: time(), result: facts });
				});
				return result;
			} catch (error) {
				await store
					.write((db) => {
						current(db);
						finishPreparationStep(db, { id, job, at: time(), failed: true });
					})
					.catch(() => {});
				throw error;
			}
		},
		async skip(role, status, reason) {
			await store.write((db) => {
				current(db);
				recordPreparationStep(db, {
					id: crypto.randomUUID(),
					job,
					role,
					generation,
					input: reason,
					at: time(),
					skip: { status, reason },
				});
			});
		},
	};
}

async function collectPreparation(
	store: Context["store"],
	planner: PrivatePlanner,
	ticket: Ticket,
	input: PreparationInput,
	signal: AbortSignal,
) {
	const prior = store.read((db) =>
		reusablePreparation(
			db,
			ticket.id,
			ticket.key,
			input.workspace.workspaceRef,
		),
	);
	if (!prior || planner.currentBasis?.(input.workspace) !== prior.basis) {
		const result = await planner.research!(input, signal);
		return { ...result, body: validatePreparation(result.body) };
	}
	for (const role of ["internal", "evaluation", "external", "design"] as const)
		await input.steps.skip(role, "reused", "adopted_material_current");
	return { body: validatePreparation(prior), evaluation: null, ready: true };
}

async function executePlan(
	{ store, planner, folders, folderHost, scope, time, goalCurrent }: Context,
	reserve: Reserve,
	ticket: Ticket,
	signal: AbortSignal,
	listeners: Set<Present>,
	valid: () => boolean,
): Promise<Result> {
	const { owner, projectId, requestId } = ticket;
	const captured = await store.write((db) =>
		capturePlan(
			{ store, planner, folders, folderHost, scope, time, goalCurrent },
			reserve,
			db,
			ticket,
			signal,
		),
	);
	const directoryBaseline = captured.workspace?.directory
		? folderHost?.snapshotDirectory?.(captured.workspace.root, signal)
		: undefined;
	if (captured.workspace?.directory && !directoryBaseline)
		throw new Error("project_directory_unavailable");
	const directoryDigest =
		directoryBaseline && directoryBaselineDigest(directoryBaseline);
	function current(db: Database) {
		const { request } = scope(db, owner, projectId, requestId);
		const workspace = folders.selected(db, owner, projectId, requestId);
		return (
			!signal.aborted &&
			valid() &&
			goalCurrent?.(db, projectId, requestId) !== false &&
			!requirementsQuestionId(db, projectId, requestId) &&
			requestState(db, projectId, requestId) === "current" &&
			request.contactGeneration === captured.request.contactGeneration &&
			request.versionId === captured.request.versionId &&
			adopted.material(db, request).digest === captured.digest &&
			workspace?.workspaceRef === captured.workspace?.workspaceRef &&
			workspace?.root === captured.workspace?.root &&
			!rows.executionAccepted(db, request) &&
			!!db
				.query(
					"SELECT 1 FROM project_plan_jobs WHERE id=? AND status='running'",
				)
				.get(ticket.id)
		);
	}
	const assertCurrent = (db: Database) => {
		ensureChanges(db);
		if (!current(db)) throw stale();
	};
	const preparationInput = captured.workspace && {
		...captured,
		workspace: captured.workspace,
		jobId: ticket.id,
		choice: ticket.choice,
		current: () => store.read(current),
		steps: preparationSteps(
			store,
			ticket.id,
			captured.request.contactGeneration,
			time,
			assertCurrent,
		),
	};
	const preparation =
		planner?.research && preparationInput
			? await collectPreparation(
					store,
					planner,
					ticket,
					preparationInput,
					signal,
				)
			: undefined;
	const body = preparation?.body;
	const saved =
		body &&
		preparationInput &&
		(await store.write((db) => {
			assertCurrent(db);
			if (planner!.currentBasis?.(preparationInput.workspace) !== body.basis)
				throw stale();
			if (preparation?.evaluation)
				saveEvaluation(
					db,
					projectId,
					requestId,
					preparationInput.workspace.workspaceRef,
					preparation.evaluation,
				);
			return savePreparation(db, {
				id: ticket.id,
				projectId,
				requestId,
				workspace: preparationInput.workspace.workspaceRef,
				goal: ticket.choice.goal,
				body,
				createdAt: time(),
			});
		}));
	async function only(
		reason: PreparationResult["preparation"]["reason"],
	): Promise<PreparationResult> {
		await planner!.release?.(ticket.id);
		return store.write((db) => {
			assertCurrent(db);
			setPreparationReason(db, ticket.id, reason);
			db.run("UPDATE project_plan_jobs SET status='completed' WHERE id=?", [
				ticket.id,
			]);
			const result: PreparationResult = {
				preparation: { id: ticket.id, design: body!.design, reason },
			};
			for (const present of listeners) present(db, captured.request, result);
			return result;
		});
	}
	let session:
		| Awaited<ReturnType<NonNullable<PrivatePlanner["planPrepared"]>>>
		| undefined;
	let plannedPayload: ProjectVersion["payload"];
	if (planner!.research) {
		if (!saved || !preparationInput || !body || !planner!.planPrepared)
			throw stale();
		if (ticket.choice.goal === "prepare") return only("requested");
		if (!preparation?.ready) return only("external_unconfirmed");
		try {
			const accepted = await preparationInput.steps.run(
				"planner",
				{
					basis: body.basis,
					materials: saved,
					assignee: ticket.choice.assignee,
				},
				async () => {
					const result = await planner!.planPrepared!(
						preparationInput,
						body,
						signal,
					);
					return {
						...result,
						payload: validatePreparedPlan(
							result.payload,
							body,
							result.assignee,
						),
					};
				},
				({ sessionId, turnId }) => [sessionId, turnId],
			);
			session = accepted;
			plannedPayload = accepted.payload;
		} catch (error) {
			if (!preparationInput.current()) throw error;
			return only("worker_unavailable");
		}
	} else {
		plannedPayload = validatePlan(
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
	}
	if (
		plannedPayload.sourceDirectory ||
		(directoryDigest && plannedPayload.sourceCommit) ||
		(captured.workspace &&
			plannedPayload.tasks.some(
				({ workspaceRef }) => workspaceRef !== captured.workspace?.workspaceRef,
			))
	)
		throw new Error("project_plan_invalid");
	const payload = {
		...plannedPayload,
		...(directoryDigest && { sourceDirectory: directoryDigest }),
		...(session &&
			saved && {
				preparation: {
					id: ticket.id,
					digest: saved,
					goal: ticket.choice.goal,
					assignee: session.assignee,
					sessionRef: ticket.id,
					expiresAt: session.expiresAt,
					contactGeneration: captured.request.contactGeneration,
				},
			}),
	};
	const result = await store.write((db) => {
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
			(!planner!.research &&
				!planner!.verifiedInTransaction(db, captured.workspace))
		)
			throw stale();
		assertCurrent(db);
		if (
			session &&
			(!planner!.availableSession?.(ticket.id) ||
				!preparationInput ||
				planner!.currentBasis?.(preparationInput.workspace) !== body?.basis)
		)
			throw stale();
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
		if (session)
			storeSession(db, {
				ref: ticket.id,
				version: version.id,
				project: projectId,
				request: requestId,
				nativeId: session.sessionId,
				generation: request.contactGeneration,
				end: session.expiresAt,
				firstTurn: session.turnId,
			});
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
	if (session) {
		planner!.bindSession?.(ticket.id);
		if (ticket.choice.goal === "plan") await planner!.release?.(ticket.id);
	}
	return result;
}
