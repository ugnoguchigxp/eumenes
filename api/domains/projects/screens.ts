import type { Database } from "bun:sqlite";
import {
	projectLists,
	taskReferenceOf,
	type ProjectScreenInput,
	type ProjectScreenReceipt,
	type ProjectView,
} from "./contracts";
import { digestOf } from "./plan";
import { projectDocumentSource } from "./documents";
import { readProject, requests } from "./repository";
import { requestState } from "./repository/sources";
import type { ExecutionPort, ProjectStore } from "./ports";
import { SCREEN_PRESENCE_TTL_MS } from "../../infrastructure/screen-lifetime";

type Screen = {
	sessionId: string;
	sequence: number;
	phase: string;
	selection?: string;
	focus?: string;
	contentRevision?: number;
};
type Issued = ProjectScreenInput &
	ProjectScreenReceipt & {
		owner: string;
		at: number;
		targetDigest: string;
		orderDigest: string;
	};
type Workspace = NonNullable<Parameters<typeof projectLists>[0]>;

function stale(): never {
	throw new Error("project_revision_changed");
}

/** Screen references resolve only inside the host. No task, message, file contents or path is cached. */
export function createProjectScreens(
	store: ProjectStore,
	now: () => number,
	workspace: (db: Database, owner: string, query: string) => Workspace,
	execution?: ExecutionPort,
) {
	const issued = new Map<string, Issued>();
	const sessions = new Map<string, Issued>();
	const sessionKey = (owner: string, conversation: string, session: string) =>
		JSON.stringify([owner, conversation, session]);
	function sweep() {
		const cutoff = now() - SCREEN_PRESENCE_TTL_MS;
		for (const [key, item] of issued) if (item.at < cutoff) issued.delete(key);
		for (const [key, item] of sessions)
			if (item.at < cutoff) sessions.delete(key);
	}
	function validate(
		db: Database,
		owner: string,
		view: ProjectView,
		checkOrder: boolean,
	) {
		if (view.kind === "document") {
			const source = projectDocumentSource(db, owner, view.target);
			if (
				!source ||
				source.state !== view.state ||
				source.state === "withdrawn"
			)
				return stale();
			return {
				kind: source.kind,
				projectId: source.projectId,
				requestId: source.requestId,
				id: source.id,
				versionId: source.versionId,
				state: source.state,
			};
		}
		if (view.kind === "execution") {
			if (!readProject(db, owner, view.task.projectId)) return stale();
			const task = execution
				?.activeInTransaction(db, view.task.projectId)
				.find(
					(t) =>
						t.executionId === view.task.executionId &&
						t.requestId === view.task.requestId &&
						t.taskId === view.task.taskId,
				);
			if (!task || task.status !== view.status) return stale();
			return { kind: view.kind, ...view.task, status: task.status };
		}
		const selected = view.project;
		const project = selected && readProject(db, owner, selected.id);
		if (selected && (!project || project.updatedAt !== selected.updatedAt))
			return stale();
		const current =
			project &&
			requests(db, project.id).find(
				(r) => requestState(db, project.id, r.id) === "current",
			);
		if (
			selected &&
			((current?.id ?? null) !== selected.requestId ||
				(current?.versionId ?? null) !== selected.versionId ||
				(current?.contactGeneration ?? null) !== selected.contactGeneration)
		)
			return stale();
		if (checkOrder || view.folderId) {
			const listed = projectLists(
				workspace(db, owner, view.query),
				view.folderId,
				project?.id ?? null,
			);
			if (view.folderId && !listed.folder) return stale();
			if (checkOrder) {
				if (
					view.history &&
					digestOf(view.history) !==
						digestOf(listed.visibleProjects.map((p) => p.id))
				)
					return stale();
				if (
					digestOf(view.requirements) !==
						digestOf(listed.visibleRequirements.map((r) => r.requestId)) ||
					digestOf(view.tasks) !==
						digestOf(listed.visibleTasks.map(taskReferenceOf))
				)
					return stale();
			}
		}
		return {
			kind: view.kind,
			project: selected,
			folderId: view.folderId,
			contactGeneration: current?.contactGeneration,
		};
	}
	return {
		issue(owner: string, input: ProjectScreenInput): ProjectScreenReceipt {
			sweep();
			const { conversationId, sessionId, generation, view } = input;
			const key = sessionKey(owner, conversationId, sessionId);
			const previous = sessions.get(key);
			if (previous && generation < previous.generation) return stale();
			const target = store.read((db) => validate(db, owner, view, true));
			const targetDigest = digestOf(target);
			const orderDigest = digestOf(view);
			if (previous && generation === previous.generation) {
				if (previous.targetDigest !== targetDigest) return stale();
				if (previous.orderDigest === orderDigest) {
					previous.at = now();
					return {
						focus: previous.focus,
						contentRevision: previous.contentRevision,
					};
				}
			}
			const focus = crypto.randomUUID().replaceAll("-", "");
			const contentRevision = Number.parseInt(targetDigest.slice(0, 12), 16);
			const value = {
				...structuredClone(input),
				owner,
				at: now(),
				focus,
				contentRevision,
				targetDigest,
				orderDigest,
			};
			sessions.set(key, value);
			issued.set(focus, value);
			return { focus, contentRevision };
		},
		/** The caller supplies its own current observation for this sender. Resolve again inside a committing writer. */
		resolveInTransaction(
			db: Database,
			owner: string,
			conversationId: string,
			sent: Screen,
			live: Screen | undefined,
			byOrder: boolean,
		) {
			sweep();
			const previous = sent.focus && issued.get(sent.focus);
			const current = sessions.get(
				sessionKey(owner, conversationId, sent.sessionId),
			);
			if (
				!previous ||
				!current ||
				!live ||
				sent.phase !== "ready" ||
				live.phase !== "ready" ||
				!["none", "selected"].includes(sent.selection ?? "") ||
				sent.selection !== live.selection ||
				previous.owner !== owner ||
				previous.conversationId !== conversationId ||
				previous.sessionId !== sent.sessionId ||
				sent.sessionId !== live.sessionId ||
				live.sequence < sent.sequence ||
				current.focus !== live.focus ||
				sent.contentRevision !== previous.contentRevision ||
				live.contentRevision !== current.contentRevision ||
				current.generation !== previous.generation ||
				current.targetDigest !== previous.targetDigest ||
				(byOrder && previous.orderDigest !== current.orderDigest)
			)
				return stale();
			const target = validate(db, owner, previous.view, byOrder);
			if (digestOf(target) !== previous.targetDigest) return stale();
			return {
				target,
				order:
					byOrder && previous.view.kind === "workspace"
						? structuredClone(previous.view)
						: null,
			};
		},
	};
}
