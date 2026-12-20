import { stopped } from "./repository/control";
import type { Database } from "bun:sqlite";
import type { Options, ExecutionPort } from "./ports";
import type { createProjectScreens } from "./screens";
import type { createProjectFolders } from "./folders";
import { digestOf } from "./plan";
import * as rows from "./repository";
import * as adopted from "./repository/adopted";
import * as records from "./repository/consultations";
import { stale } from "./repository/consultations";
import { requirementsQuestionId } from "./repository/requirements";
import * as results from "./repository/results";
import { requestState } from "./repository/sources";
import type {
	ConsultationAction,
	ConsultationOrigin,
	ConsultationGate,
	ConsultationRoute,
} from "./consultation-contracts";

type ContextOptions = {
	screens: ReturnType<typeof createProjectScreens>;
	folders: ReturnType<typeof createProjectFolders>;
	execution?: ExecutionPort;
	now: NonNullable<Options["now"]>;
};
type Candidate = {
	ref: string;
	title: string;
	projectId?: string;
	requestId?: string;
	thread?: records.Thread;
	selected?: boolean;
	order?: string;
	oldVersion?: string;
	contact?: boolean;
	last?: string;
	pending?: string;
	screenFolder?: string;
	task?: string;
};
const key = (value: unknown) => digestOf(value).slice(0, 20);
function routeCandidates({ screens, now }: ContextOptions) {
	return function candidates(
		db: Database,
		o: ConsultationOrigin,
		gate: ConsultationGate,
	) {
		const { owner, conversationId, screen } = o;
		const choices: Candidate[] = [];
		for (const t of records.threads(db, owner, conversationId)) {
			const last = records.recent(db, t.id).at(-1);
			const goal = records.sources(db, t.id).findLast((s) => s.kind === "goal");
			choices.push({
				ref:
					"thread-" +
					key([
						t,
						t.projectId && t.requestId
							? rows.readRequest(db, t.projectId, t.requestId)
							: null,
					]),
				title: (goal?.body ?? last?.input ?? "").slice(0, 100),
				last: last?.answer?.slice(0, 240),
				thread: t,
				projectId: t.projectId ?? undefined,
				requestId: t.requestId ?? undefined,
			});
		}
		for (const p of rows.listProjects(db, owner)) {
			for (const r of rows.requests(db, p.id)) {
				if (requestState(db, p.id, r.id) !== "current") continue;
				const pending = results.pendingQuestion(db, p.id, r.id, now())
					? "answer"
					: requirementsQuestionId(db, p.id, r.id)
						? "requirements"
						: r.presentationId &&
							  !rows.decisionByPresentation(db, r.presentationId)
							? "decision"
							: undefined;
				choices.push({
					ref: "request-" + key(r),
					title: p.title,
					projectId: p.id,
					requestId: r.id,
					contact: r.conversationId === conversationId,
					pending,
					last: adopted.effective(db, r)[0]?.body.slice(0, 100),
				});
			}
		}
		if (screen?.focus) {
			const live = gate.screen(conversationId, screen.sessionId);
			const resolve = (order: boolean) => {
				try {
					return screens.resolveInTransaction(
						db,
						owner,
						conversationId,
						screen,
						live,
						order,
					);
				} catch {
					return null;
				}
			};
			const target = resolve(false)?.target;
			if (target) {
				const pid =
					target.kind === "workspace" ? target.project?.id : target.projectId;
				const rid =
					target.kind === "workspace"
						? target.project?.requestId
						: target.requestId;
				const found = choices.find(
					(c) => !c.thread && c.projectId === pid && c.requestId === rid,
				);
				if (pid && rid)
					choices.unshift({
						...found,
						ref: "selected-" + key([target, found?.ref]),
						selected: true,
						title:
							found?.title ?? rows.readProject(db, owner, pid)?.title ?? "",
						projectId: pid,
						requestId: rid,
						...("state" in target && target.state !== "current"
							? { oldVersion: target.versionId }
							: {}),
						...("taskId" in target ? { task: target.taskId } : {}),
						...("folderId" in target && target.folderId
							? { screenFolder: target.folderId }
							: {}),
					});
				const order = resolve(true)?.order;
				if (order) {
					const add = (
						label: string,
						match: (c: Candidate) => boolean,
						task?: string,
					) => {
						const item = choices.find(
							(c) => !c.selected && !c.thread && !c.order && match(c),
						);
						if (item)
							choices.push({
								...item,
								ref: "order-" + key([order, label, item.ref]),
								order: label,
								task,
							});
					};
					order.history?.forEach((id, i) =>
						add("history " + (i + 1), (c) => c.projectId === id),
					);
					order.requirements.forEach((id, i) =>
						add("requirements " + (i + 1), (c) => c.requestId === id),
					);
					order.tasks.forEach((t, i) =>
						add(
							"tasks " + (i + 1),
							(c) => c.requestId === t.requestId,
							t.taskId,
						),
					);
				}
			}
		}
		return choices;
	};
}
export function consultationContext(deps: ContextOptions) {
	const { folders, execution, now } = deps;
	const candidates = routeCandidates(deps);
	function inspect(
		db: Database,
		o: ConsultationOrigin,
		gate: ConsultationGate,
		route: ConsultationRoute,
	) {
		const { owner, conversationId, intakeId } = o;
		const state = records.active(db, o);
		if (gate.publication(db) !== o.publication) return stale();
		const all = candidates(db, o, gate);
		const chosen = route.targetRefs.map(
			(ref) => all.find((c) => c.ref === ref) ?? stale(),
		);
		const clarify =
			route.route === "clarify" || route.consultation === "clarify";
		const thread = clarify ? undefined : chosen.find((c) => c.thread)?.thread;
		if (
			!clarify &&
			((route.consultation === "continue") !== !!thread ||
				chosen.length > (thread ? 2 : 1) ||
				chosen.filter((c) => !!c.thread).length > 1)
		)
			return stale();
		const target = clarify
			? undefined
			: (chosen.find((c) => !c.thread) ?? chosen[0]);
		if (
			thread?.projectId &&
			(target?.projectId !== thread.projectId ||
				target.requestId !== thread.requestId)
		)
			return stale();
		const project = target?.projectId
			? (rows.readProject(db, owner, target.projectId) ?? stale())
			: null;
		const request =
			project && target?.requestId
				? (rows.readRequest(db, project.id, target.requestId) ?? stale())
				: null;
		const old = target?.oldVersion;
		if (
			request &&
			!old &&
			requestState(db, request.projectId, request.id) !== "current"
		)
			return stale();
		const version = request
			? rows
					.versions(db, request.projectId)
					.find((v) => v.id === (old ?? request.versionId))
			: undefined;
		const items = request ? adopted.effective(db, request) : [];
		const workspace = request
			? folders.selected(db, owner, request.projectId, request.id)?.workspaceRef
			: undefined;
		const tasks = request
			? (execution
					?.activeInTransaction(db, request.projectId)
					.filter((t) => t.requestId === request.id) ?? [])
			: [];
		const changes =
			workspace && project
				? execution?.changesInTransaction?.(db, project.id, workspace)
				: undefined;
		const reports = request
			? results
					.reports(db, request.projectId)
					.filter(
						(r) => r.requestId === request.id && (!old || r.versionId === old),
					)
					.map((r) => ({
						...r,
						conditions: results.reportConditions(db, r.id),
					}))
			: [];
		const question = request
			? results.pendingQuestion(db, request.projectId, request.id, now())
			: null;
		const requirements = request
			? requirementsQuestionId(db, request.projectId, request.id)
			: null;
		const decision = request?.presentationId
			? rows.decisionByPresentation(db, request.presentationId)?.decision
			: null;
		const accepted = request && rows.executionAccepted(db, request);
		const planning = request
			? !!db
					.query(
						"SELECT id FROM project_plan_jobs WHERE project_id=? AND request_id=? AND status IN ('queued','running')",
					)
					.get(request.projectId, request.id)
			: false;
		const targetRef = target?.ref ?? "new";
		const actions: ConsultationAction[] = [];
		if (!clarify && !old) {
			if (request && request.conversationId !== conversationId)
				actions.push("move");
			else {
				if (!accepted) actions.push("save", "plan");
				if (request) {
					if (!accepted && !request.versionId) actions.push("link");
					if (request.versionId) actions.push("revise");
					if (question) actions.push("answer");
					if (accepted && tasks.length) actions.push("cancel");
					if (
						!accepted &&
						version &&
						request.presentationId &&
						adopted.current(db, request, workspace)
					) {
						if (decision === "hold") actions.push("present");
						if (
							!decision &&
							!planning &&
							!all.some((c) => c.selected && c.oldVersion)
						)
							actions.push("approve", "hold", "decline");
					}
				}
			}
		}
		const evidence = {
			project: project?.id,
			request,
			version: version?.hash,
			items,
			workspace,
			tasks,
			changes,
			reports: reports.map((r) => r.id),
			question,
			requirements,
			decision,
			accepted,
		};
		const digest = digestOf(evidence);
		const history = thread ? records.recent(db, thread.id) : [];
		const sources = thread
			? records.sources(db, thread.id).map((s) => ({
					...s,
					available: s.digest === digest && !!s.delivered,
				}))
			: [];
		const input = rows.intake(db, owner, intakeId)?.body ?? stale();
		const folderChoices = folders
			.view(db, owner)
			.folders.filter((f) => f.available)
			.map(({ id, name }) => ({
				ref: id,
				name,
				selected: target?.screenFolder === id,
			}));
		const operations = actions
			.filter((a) => a === "cancel" || !stopped(db))
			.map((action) => ({
				action,
				ref: action + "-" + key([state.seq, digest, action]),
			}));
		const displays = [
			...(project ? [{ kind: "project", ref: project.id }] : []),
			...(version ? [{ kind: "plan", ref: version.id }] : []),
			...reports.map((r) => ({ kind: "report", ref: r.id })),
			...tasks.map((t) => ({ kind: "task", ref: t.executionId ?? t.taskId })),
		];
		const documents = [
			...(version
				? [{ ref: version.id, type: "plan", body: version.payload }]
				: []),
			...reports.map((r) => ({ ref: r.id, type: "report", body: r })),
			...(request
				? [
						{
							ref: request.id,
							type: "answers",
							body: results.requestAnswers(db, request.projectId, request.id),
						},
					]
				: []),
		];
		const data = {
			input: { ref: intakeId, text: input },
			targetRef,
			clarify: clarify
				? chosen.map(({ ref, title, last }) => ({ ref, title, last }))
				: null,
			goal: project
				? { ref: project.id, text: project.purpose, title: project.title }
				: null,
			items,
			history: history.map(({ record, ...entry }) => ({
				...entry,
				decision: JSON.parse(record) as unknown,
			})),
			sources: sources.map(({ id, body, kind, available, ordinal, basis }) => ({
				ref: id,
				body,
				kind,
				available,
				ordinal,
				basis: kind === "observation" ? JSON.parse(basis) : undefined,
			})),
			version: version
				? {
						ref: version.id,
						conditions: version.payload.conditions,
						delegations: version.payload.delegations.filter(
							(d) => d.expiresAt > now(),
						),
						old: !!old,
					}
				: null,
			reports: reports.map(({ id, versionId, status, conditions }) => ({
				ref: id,
				versionId,
				status,
				conditions,
			})),
			decision,
			planning,
			accepted,
			workspace,
			changes,
			tasks,
			question,
			requirements: requirements ? rows.message(db, owner, requirements) : null,
			operations,
			displays,
			folders: folderChoices,
			documents: documents.map(({ ref, type }) => ({ ref, type })),
		};
		return {
			data,
			documents,
			request,
			version,
			items,
			sources,
			thread,
			state,
			digest,
			stamp: key([digest, data, documents]),
			evidence,
		};
	}
	return { candidates, inspect };
}
