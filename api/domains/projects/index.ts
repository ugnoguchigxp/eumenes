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
import * as sources from "./repository/sources";
import { createProjectSourceOperations } from "./source-operations";

export { migrations } from "./repository/migrations";
export { registerProjects } from "./controller";
export { createProjectOutput } from "./output";
export type { ActiveTask } from "./contracts";
export type {
	ApprovalInput,
	ProjectPlan,
	ProjectRequest,
	ProjectVersion,
} from "./contracts";
export { projectPlan } from "./contracts";
export type { ExecutionPort, PrivatePlanner } from "./ports";
export type { ProjectFolderHost } from "./folders";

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

export function createProjects({
	store,
	planner,
	execution,
	folderHost,
	output = createProjectOutput(),
	now = Date.now,
}: Options) {
	const time = () => new Date(now()).toISOString();
	const workflow = projectWorkflow(store, now);
	const folders = createProjectFolders(store, folderHost, execution);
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
	async function stage(owner: string, input: IntakeInput) {
		const value = intakeInput.parse(input);
		return store.write((db) => {
			const digest = digestOf(value);
			const prior = rows.intake(db, owner, value.requestId);
			if (prior?.route === "forgotten") throw missing();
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
	return {
		stage,
		folders,
		turns: createProjectTurns(store, now),
		workflow,
		settleProject(
			owner: string,
			intakeId: string,
			selection: {
				projectId?: string;
				title?: string;
				folderId?: string;
				replyTo?: IntakeInput["replyTo"];
				action?: unknown;
				revise?: boolean;
			} = {},
		) {
			return store.write((db) => {
				const row = rows.intake(db, owner, intakeId);
				if (row?.route === "project" && row.messageId) {
					const message = rows.message(db, owner, row.messageId);
					if (message) return message;
				}
				if (row?.route !== "pending" || row.body === null) throw stale();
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
								selection.title?.trim().slice(0, 100) || row.body.slice(0, 60),
							purpose: row.body,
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
					rows.saveTurnAction(db, owner, intakeId, selection.action);
				return message;
			});
		},
		plan: createProjectPlanning({
			store,
			planner,
			folders,
			folderHost,
			scope,
			time,
		}),
		decide: createDecision(store, scope, execution, now),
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
				if (request.conversationId === conversationId) return request;
				rows.moveContact(db, request, conversationId);
				const next: ProjectRequest = {
					...request,
					conversationId,
					contactGeneration: generation + 1,
					presentationId: null,
				};
				if (
					request.versionId &&
					request.presentationId &&
					!rows.decisionByPresentation(db, request.presentationId)
				) {
					next.presentationId = crypto.randomUUID();
					const message: ProjectMessage = {
						id: next.presentationId,
						projectId,
						requestId,
						conversationId,
						role: "assistant",
						text: "引き継いだ計画です。この内容で実装を始めていいですか？",
						createdAt: time(),
					};
					rows.insertMessage(db, message);
					rows.linkMessageDocument(db, message, request.versionId);
					rows.present(db, next, request.versionId, next.presentationId);
				}
				return next;
			});
		},
		...createProjectSourceOperations(store, execution, output, time),
		list(owner: string, query?: string) {
			return store.read((db) => rows.listProjects(db, owner, query));
		},
		detail(owner: string, projectId: string) {
			return store.read((db) => {
				const project = own(db, owner, projectId);
				return {
					project,
					requests: rows.requests(db, projectId).map((request) => ({
						...request,
						sourceState: sources.requestState(db, projectId, request.id),
					})),
					versions: rows.versions(db, projectId),
					messages: rows.projectMessages(db, projectId),
					reports: workflow.reports(db, projectId),
					available: {
						planner: (() => {
							const latest = rows.requests(db, projectId)[0];
							const target =
								latest && folders.selected(db, owner, projectId, latest.id);
							return (
								(!folderHost || !!target) &&
								(planner?.verifiedInTransaction(db, target) ?? false)
							);
						})(),
					},
				};
			});
		},
		conversation(owner: string, id: string) {
			return store.read((db) =>
				rows
					.conversationMessages(db, owner, id)
					.map((m) => rows.displayedMessage(db, m)),
			);
		},
		workspace(owner: string, query?: string) {
			return store.read((db) => {
				const projects = rows.listProjects(db, owner);
				const folderView = folders.view(db, owner);
				return {
					active: projects.flatMap(
						({ id }) => execution?.activeInTransaction(db, id) ?? [],
					),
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
			});
		},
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
