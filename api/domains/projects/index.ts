export * from "./consultation-diagnostics";
import { ensureChanges, changeControl } from "./repository/control";
import { createConsultations } from "./consultations";
export type { BindConsultationGoal } from "./consultations";
export * from "./consultation-contracts";
import type { Database } from "bun:sqlite";
import {
	intakeInput,
	type IntakeInput,
	type ProjectMessage,
	type ProjectRequest,
	type ProjectSummary,
} from "./contracts";
import { digestOf } from "./plan";
import { createProjectPlanning } from "./planning";
import { createProjectOutput, type Cursor, type OutputFrame } from "./output";
import { createDecision } from "./decision";
import type { Options } from "./ports";
import { createProjectTurns } from "./turns";
import { projectWorkflow } from "./workflow";
import { createProjectFolders } from "./folders";
import * as rows from "./repository";
import {
	pendingRequirements,
	requirementsQuestionId,
	setRequirementsQuestion,
} from "./repository/requirements";
import * as sources from "./repository/sources";
import { createProjectToolOperations } from "./tool-operations";
import { conversationProjectDocuments } from "./documents";
import { createProjectSourceOperations } from "./source-operations";
import { createProjectScreens } from "./screens";
import { projectGoalLinks, readProjectGoalLinks } from "./goal-links";

export {
	legacyProjectMigrations as migrations,
	projectStoreMigrations,
	legacyProjectTables,
} from "./repository/storage";
export { workspaceLocks, type ProjectLock } from "./repository/workspace";
export { registerProjects } from "./controller";
export { createProjectOutput } from "./output";
export type { ActiveTask } from "./contracts";
export type {
	ApprovalInput,
	DirectoryBaseline,
	ProjectPlan,
	ProjectMessage,
	ProjectRequest,
	ProjectVersion,
} from "./contracts";
export { directoryBaselineDigest } from "./plan";
export {
	projectPlan,
	PROJECT_DOCUMENT_ADAPTER,
	PROJECT_DOCUMENT_QUERY,
} from "./contracts";
export {
	createProjectDocumentResource,
	projectDocumentInTransaction,
} from "./documents";
export {
	projectOperations,
	projectToolResult,
	projectTurnGuard,
	type ProjectToolOrigin,
} from "./tool-operations";
export type { ExecutionPort, PreparationInput, PrivatePlanner } from "./ports";
export type { ProjectFolderHost } from "./folders";
export type { ProjectGoalVersion } from "./goal-links";

const missing = () => new Error("project_not_found");
const stale = () => new Error("project_revision_changed");

function newRequest(
	db: Database,
	project: ProjectSummary,
	input: {
		conversationId: string;
		intakeId: string;
		previousId?: string;
	},
) {
	const previousId =
		input.previousId ?? rows.requests(db, project.id)[0]?.id ?? null;
	const request: ProjectRequest = {
		id: crypto.randomUUID(),
		projectId: project.id,
		conversationId: input.conversationId,
		inputId: input.intakeId,
		contactGeneration: 0,
		previousId,
		presentationId: null,
		versionId: null,
	};
	rows.insertRequest(db, request);
	return request;
}

function reviseRequest(
	db: Database,
	project: ProjectSummary,
	request: ProjectRequest,
	intakeId: string,
	execution: Options["execution"],
	folders: ReturnType<typeof createProjectFolders>,
) {
	execution?.cancelInTransaction?.(db, project.id, request.id);
	sources.closeSource(db, project.id, request.id, "superseded");
	const revision = newRequest(db, project, {
		conversationId: request.conversationId,
		intakeId,
		previousId: request.id,
	});
	folders.inherit(db, project.id, request.id, revision.id);
	return revision;
}

function projectDetail(
	db: Database,
	project: ProjectSummary,
	{
		owner,
		planner,
		folderHost,
		folders,
		workflow,
	}: Pick<Options, "planner" | "folderHost"> & {
		owner: string;
		folders: ReturnType<typeof createProjectFolders>;
		workflow: ReturnType<typeof projectWorkflow>;
	},
) {
	const requests = rows.requests(db, project.id);
	const latest = requests[0];
	const target = latest && folders.selected(db, owner, project.id, latest.id);
	return {
		project,
		requests: requests.map((request) => ({
			...request,
			sourceState: sources.requestState(db, project.id, request.id),
		})),
		versions: rows.versions(db, project.id),
		messages: rows.projectMessages(db, project.id),
		reports: workflow.reports(db, project.id),
		available: {
			planner:
				(!folderHost || !!target) &&
				(planner?.verifiedInTransaction(db, target) ?? false),
		},
	};
}

function projectWorkspace(
	db: Database,
	owner: string,
	query: string | undefined,
	{
		folders,
		execution,
		planner,
	}: Pick<Options, "execution" | "planner"> & {
		folders: ReturnType<typeof createProjectFolders>;
	},
) {
	const projects = rows.listProjects(db, owner);
	const folderView = folders.view(db, owner);
	return {
		active: projects.flatMap(
			({ id }) => execution?.activeInTransaction(db, id) ?? [],
		),
		requirementsPending: pendingRequirements(db, owner),
		projects: query ? rows.listProjects(db, owner, query) : projects,
		...folderView,
		plannerAvailable: folderView.folders.some(
			({ id, root, available }) =>
				available &&
				planner?.verifiedInTransaction(db, {
					workspaceRef: `folder:${id}`,
					root,
				}),
		),
	};
}

function own(db: Database, owner: string, projectId: string) {
	const project = rows.readProject(db, owner, projectId);
	if (!project) throw missing();
	return project;
}
function scope(
	db: Database,
	owner: string,
	projectId: string,
	requestId: string,
) {
	const project = own(db, owner, projectId);
	const request = rows.readRequest(db, projectId, requestId);
	if (!request) throw missing();
	if (sources.requestState(db, projectId, requestId) !== "current")
		throw stale();
	return { project, request };
}

async function stageProjectInput(
	store: Options["store"],
	time: () => string,
	owner: string,
	input: IntakeInput,
) {
	const value = intakeInput.parse(input);
	return store.write((db) => {
		const digest = digestOf(value);
		const prior = rows.intake(db, owner, value.requestId);
		if (prior?.route === "forgotten") throw missing();
		if (
			prior &&
			db
				.query("SELECT 1 FROM project_run_states WHERE owner=? AND intake_id=?")
				.get(owner, value.requestId)
		)
			throw new Error("request_conflict");
		if (prior && prior.digest !== digest) throw new Error("request_conflict");
		if (prior) return prior;
		if (value.replyTo) {
			if (!value.projectId) throw missing();
			const { request } = scope(
				db,
				owner,
				value.projectId,
				value.replyTo.requestId,
			);
			if (
				request.contactGeneration !== value.replyTo.contactGeneration ||
				request.conversationId !== value.conversationId
			)
				throw stale();
		} else if (value.projectId) own(db, owner, value.projectId);
		return rows.stage(db, owner, value, digest, time());
	});
}

export function createProjects({
	store,
	transactions = { writer: (db) => db, read: (db, operation) => operation(db) },
	planner,
	execution,
	folderHost,
	output = createProjectOutput(),
	goalCurrent,
	now = Date.now,
}: Options) {
	const time = () => new Date(now()).toISOString();
	const goalLinks = projectGoalLinks(goalCurrent);
	const workflow = projectWorkflow(store, now, goalLinks.current);
	const folders = createProjectFolders(store, folderHost, execution);
	const decision = createDecision(
		store,
		scope,
		execution,
		now,
		folders,
		goalLinks.current,
	);
	const turns = createProjectTurns(store, now);
	const tools = createProjectToolOperations({
		decision,
		workflow,
		execution,
		turns,
	});
	const canReadOutput = (
		owner: string,
		projectId: string,
		executionId: string,
	) =>
		store.read(
			(db) =>
				!!rows.readProject(db, owner, projectId) &&
				(execution
					?.activeInTransaction(db, projectId)
					.some((task) => task.executionId === executionId) ??
					false),
		);
	function settleInTransaction(
		db: Database,
		owner: string,
		intakeId: string,
		selection: {
			projectId?: string;
			title?: string;
			adoptedText?: string;
			folderId?: string;
			replyTo?: IntakeInput["replyTo"];
			action?: {
				[key: string]: unknown;
				guard: { presentationId: string | null; versionHash: string | null };
			};
			revise?: boolean;
			requirements?: { replyTo: string | null; question: string | null };
		} = {},
	) {
		const row = rows.intake(db, owner, intakeId);
		if (row?.route === "project" && row.messageId) {
			const message = rows.message(db, owner, row.messageId);
			if (message) return message;
		}
		if (row?.route !== "pending" || row.body === null) throw stale();
		if (!["cancel", "status"].includes(String(selection.action?.action)))
			ensureChanges(db);
		const at = time();
		if (
			row.requestedProjectId &&
			selection.projectId &&
			row.requestedProjectId !== selection.projectId
		)
			throw stale();
		const projectId = row.requestedProjectId ?? selection.projectId;
		const project = projectId
			? own(db, owner, projectId)
			: {
					id: crypto.randomUUID(),
					title:
						selection.title?.trim().slice(0, 100) ||
						(selection.adoptedText ?? row.body).slice(0, 60),
					purpose: selection.adoptedText ?? row.body,
					updatedAt: at,
				};
		if (!projectId) rows.insertProject(db, owner, project);
		const reply = row.replyTo
			? intakeInput.shape.replyTo.parse(JSON.parse(row.replyTo))
			: selection.replyTo;
		let request = reply
			? scope(db, owner, project.id, reply.requestId).request
			: newRequest(db, project, {
					conversationId: row.conversationId,
					intakeId,
				});
		if (!reply && selection.folderId)
			folders.use(
				db,
				owner,
				project.id,
				request.id,
				selection.folderId,
				!projectId,
			);
		if (
			request.conversationId !== row.conversationId ||
			(reply && request.contactGeneration !== reply.contactGeneration)
		)
			throw stale();
		const requirements = selection.requirements;
		if (
			requirements &&
			(requirements.replyTo !==
				requirementsQuestionId(db, project.id, request.id) ||
				!!reply !== !!requirements.replyTo ||
				request.versionId)
		)
			throw stale();
		if (reply && selection.revise && rows.executionAccepted(db, request))
			request = reviseRequest(
				db,
				project,
				request,
				intakeId,
				execution,
				folders,
			);
		const message: ProjectMessage = {
			id: crypto.randomUUID(),
			projectId: project.id,
			requestId: request.id,
			conversationId: row.conversationId,
			role: "user",
			text: row.body,
			createdAt: at,
		};
		rows.insertMessage(db, message);
		rows.touchProject(db, project.id, at);
		rows.resolveIntake(db, owner, intakeId, {
			projectId: project.id,
			messageId: message.id,
		});
		if (selection.action)
			rows.saveTurnAction(db, owner, intakeId, {
				...selection.action,
				guard: {
					...selection.action.guard,
					contactGeneration: request.contactGeneration,
				},
			});
		if (requirements) {
			const question = requirements.question
				? turns.respondInTransaction(db, owner, intakeId, requirements.question)
				: null;
			setRequirementsQuestion(db, request, question?.id ?? null);
		}
		return message;
	}
	const plan = createProjectPlanning({
		store,
		planner,
		folders,
		folderHost,
		scope,
		time,
		goalCurrent: goalLinks.current,
	});
	const screens = createProjectScreens(
		store,
		now,
		(db, owner, query) =>
			projectWorkspace(db, owner, query, { folders, execution }),
		execution,
	);
	const consultations = createConsultations({
		store,
		now,
		time,
		folders,
		plan,
		turns,
		tools,
		execution,
		screens,
		settle: settleInTransaction,
		goalLinks,
	});
	return {
		stage: stageProjectInput.bind(null, store, time),
		transactions,
		screens,
		consultations,
		goalLinks: readProjectGoalLinks(transactions, goalLinks),
		changes: changeControl(store),
		folders,
		turns,
		tools,
		workflow,
		settleProject(
			owner: string,
			intakeId: string,
			selection?: Parameters<typeof settleInTransaction>[3],
		) {
			return store.write((db) =>
				settleInTransaction(db, owner, intakeId, selection),
			);
		},
		plan,
		decide: decision.decide,
		moveContact(
			owner: string,
			projectId: string,
			requestId: string,
			conversationId: string,
			generation: number,
		) {
			return store.write((db) => {
				const { request } = scope(db, owner, projectId, requestId);
				if (request.contactGeneration !== generation) throw stale();
				return turns.moveContactInTransaction(
					db,
					owner,
					request,
					conversationId,
				);
			});
		},
		...createProjectSourceOperations(store, execution, output, time),
		list(owner: string, query?: string) {
			return store.read((db) => rows.listProjects(db, owner, query));
		},
		detail(owner: string, projectId: string) {
			return store.read((db) =>
				projectDetail(db, own(db, owner, projectId), {
					owner,
					planner,
					folderHost,
					folders,
					workflow,
				}),
			);
		},
		conversation(owner: string, id: string) {
			return store.read((db) =>
				rows
					.conversationMessages(db, owner, id)
					.map((m) => rows.displayedMessage(db, m)),
			);
		},
		workspace(owner: string, query?: string) {
			return store.read((db) =>
				projectWorkspace(db, owner, query, { folders, execution, planner }),
			);
		},
		documents: (owner: string, conversationId: string) =>
			conversationProjectDocuments(store, owner, conversationId),
		canReadOutput,
		subscribeOutput(
			owner: string,
			projectId: string,
			executionId: string,
			cursor: Cursor | null,
			listener: (frame: OutputFrame) => void,
		) {
			const allowed = () => canReadOutput(owner, projectId, executionId);
			if (!allowed()) throw missing();
			let ended = false;
			const end = () => {
				if (ended) return;
				ended = true;
				listener({ type: "ended" });
			};
			const stopOutput = output.subscribe(executionId, cursor, (frame) =>
				frame.type === "ended" || !allowed() ? end() : listener(frame),
			);
			const stopCommit = store.onCommit(() => {
				if (allowed()) return;
				output.drop(executionId);
				end();
			});
			return () => {
				stopOutput();
				stopCommit();
			};
		},
	};
}

export type Projects = ReturnType<typeof createProjects>;
export { preparationTables } from "./repository/storage";
export {
	closeSession as closeProjectSession,
	sessionClosed as projectSessionClosed,
	reserveSessionOperation as reserveProjectSessionOperation,
	recordSessionTurn as recordProjectSessionTurn,
	sessionMayRemain as projectSessionMayRemain,
} from "./repository/preparation";
export {
	validatePreparedPlan,
	changedEvaluationPaths,
	affectedByEvaluation,
	broadEvaluationPath,
	evaluateUpdate,
	finding,
	findingRecheck,
	preparationEvidenceVersion,
	requirement,
} from "./preparation";
export type {
	Evaluation,
	EvaluationSource,
	EvaluationUpdate,
	PreparationDocument,
	ProjectFinding,
} from "./preparation";
export { planningChoice, defaultPlanning } from "./preparation-contracts";
export type { PlanningChoice, PreparationRole } from "./preparation-contracts";
export { describePreparation } from "./preparation-status";
