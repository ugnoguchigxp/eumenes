import type { Database } from "bun:sqlite";
import {
	intakeInput,
	type IntakeInput,
	type ProjectMessage,
	type ProjectRequest,
	type ProjectSummary,
	type ProjectVersion,
} from "./contracts";
import { digestOf, validatePlan } from "./plan";
import { createProjectOutput, type Cursor, type OutputFrame } from "./output";
import { createDecision } from "./decision";
import type { Options } from "./ports";
import * as rows from "./repository";

export { migrations } from "./repository/migrations";
export { registerProjects } from "./controller";
export { createProjectOutput } from "./output";
export type { ActiveTask } from "./contracts";

const missing = () => new Error("project_not_found");
const stale = () => new Error("project_revision_changed");

export function createProjects({
	store,
	planner,
	execution,
	output = createProjectOutput(),
	now = Date.now,
}: Options) {
	const time = () => new Date(now()).toISOString();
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
	function newRequest(
		db: Database,
		project: ProjectSummary,
		input: {
			conversationId: string;
			intakeId: string;
		},
	) {
		const previousId = rows.requests(db, project.id)[0]?.id ?? null;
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
	return {
		stage,
		settleProject(
			owner: string,
			intakeId: string,
			selection: {
				projectId?: string;
				title?: string;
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
					: undefined;
				const request = reply
					? scope(db, owner, project.id, reply.requestId).request
					: newRequest(db, project, {
							conversationId: row.conversationId,
							intakeId,
						});
				if (
					request.conversationId !== row.conversationId ||
					(reply && request.contactGeneration !== reply.contactGeneration)
				)
					throw stale();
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
				return message;
			});
		},
		async plan(
			owner: string,
			projectId: string,
			requestId: string,
			signal: AbortSignal,
		) {
			const captured = store.read((db) => {
				const { project, request } = scope(db, owner, projectId, requestId);
				if (!planner?.verifiedInTransaction(db))
					throw new Error("project_planner_unverified");
				const messages = rows
					.conversationMessages(db, owner, request.conversationId)
					.filter((message) => message.requestId === request.id);
				const previous =
					rows
						.versions(db, projectId)
						.find((v) => v.id === request.versionId) ?? null;
				return { project, request, messages, previous };
			});
			const payload = validatePlan(await planner!.prepare(captured, signal));
			return store.write((db) => {
				signal.throwIfAborted();
				const { request } = scope(db, owner, projectId, requestId);
				if (
					request.contactGeneration !== captured.request.contactGeneration ||
					request.versionId !== captured.request.versionId ||
					rows
						.conversationMessages(db, owner, request.conversationId)
						.filter((message) => message.requestId === request.id).length !==
						captured.messages.length ||
					!planner!.verifiedInTransaction(db)
				)
					throw stale();
				if (rows.executionAccepted(db, request)) throw stale();
				const version: ProjectVersion = {
					id: crypto.randomUUID(),
					projectId,
					requestId,
					previousId: request.versionId,
					hash: digestOf(payload),
					payload,
				};
				rows.insertVersion(db, version);
				const presentationId = crypto.randomUUID();
				rows.present(db, request, version.id, presentationId);
				rows.touchProject(db, projectId, time());
				return { version, presentationId };
			});
		},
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
					rows.present(db, next, request.versionId, next.presentationId);
				}
				return next;
			});
		},
		forget(owner: string, projectId: string) {
			return store.write((db) => {
				own(db, owner, projectId);
				execution?.forgetInTransaction(db, projectId);
				rows.eraseProject(db, projectId);
			});
		},
		list(owner: string, query?: string) {
			return store.read((db) => rows.listProjects(db, owner, query));
		},
		detail(owner: string, projectId: string) {
			return store.read((db) => {
				const project = own(db, owner, projectId);
				return {
					project,
					requests: rows.requests(db, projectId),
					versions: rows.versions(db, projectId),
					messages: rows.projectMessages(db, projectId),
					available: { planner: planner?.verifiedInTransaction(db) ?? false },
				};
			});
		},
		conversation(owner: string, id: string) {
			return store.read((db) => rows.conversationMessages(db, owner, id));
		},
		workspace(owner: string, query?: string) {
			return store.read((db) => {
				const projects = rows.listProjects(db, owner);
				return {
					active: projects.flatMap(
						({ id }) => execution?.activeInTransaction(db, id) ?? [],
					),
					projects: query ? rows.listProjects(db, owner, query) : projects,
					plannerAvailable: planner?.verifiedInTransaction(db) ?? false,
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
			const stopOutput = output.subscribe(executionId, cursor, (frame) =>
				listener(allowed() ? frame : { type: "ended" }),
			);
			const stopCommit = store.onCommit(() => {
				if (allowed()) return;
				output.drop(executionId);
				listener({ type: "ended" });
			});
			return () => {
				stopOutput();
				stopCommit();
			};
		},
	};
}

export type Projects = ReturnType<typeof createProjects>;
