import {
	rejectConsultation,
	repeatedRequest,
} from "./consultation-diagnostics";
import { stopped } from "./repository/control";
import {
	confirmation,
	viewOffers,
	type Reference,
} from "./repository/consultation-scope";
import type { Database } from "bun:sqlite";
import type { Options, ExecutionPort } from "./ports";
import type { createProjectScreens } from "./screens";
import type { createProjectFolders } from "./folders";
import { digestOf } from "./plan";
import { planningCanStart } from "./preparation";
import * as rows from "./repository";
import * as adopted from "./repository/adopted";
import * as records from "./repository/consultations";
import { stale } from "./repository/consultations";
import { requirementsQuestionId } from "./repository/requirements";
import * as results from "./repository/results";
import { requestState } from "./repository/sources";
import { preparationProgress, priorPreparationChoice } from "./repository/preparation-progress";
import { describePlan, describePreparation } from "./preparation-status";
import { pendingFolder } from "./repository/pending-folder";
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
	preparationEnabled?: boolean;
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
		const previous = confirmation(db, owner, conversationId, o);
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
				if (o.conversationEntry && r.conversationId !== conversationId)
					continue;
				const pending = results.pendingQuestion(db, p.id, r.id, now())
					? "answer"
					: requirementsQuestionId(db, p.id, r.id)
						? "requirements"
						: o.conversationEntry && pendingFolder(db, owner, r)
							? "folder"
							: r.presentationId &&
								  !rows.decisionByPresentation(db, r.presentationId)
								? "decision"
								: undefined;
				choices.push({
					ref:
						"request-" +
						key(
							o.conversationEntry
								? [r.projectId, r.id, r.contactGeneration]
								: r,
						),
					title: p.title,
					projectId: p.id,
					requestId: r.id,
					contact: r.conversationId === conversationId,
					pending,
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
					if (!order) rejectConsultation("screen_expired");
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
							? { oldVersion: target.versionId ?? undefined }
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
		// An alias is bound to one receipt. Changes outside the selected scope
		// must not renumber it. Recheck same-title collisions for a named target.
		const names = new Map<string, string[]>();
		for (const item of choices) {
			if (item.thread || item.selected || item.order || !item.requestId)
				continue;
			const group = names.get(item.title) ?? [];
			group.push(item.requestId);
			names.set(item.title, group);
		}
		const collisions = new Map(
			[...names].map(([title, ids]) => [title, key(ids.sort())]),
		);
		return choices.map((item) => {
			const peers =
				item.thread || item.selected || item.order
					? null
					: collisions.get(item.title);
			return {
				...item,
				...(peers && (names.get(item.title)?.length ?? 0) > 1
					? { ambiguous: true }
					: {}),
				...(previous?.targets.some((t) =>
					t.threadId
						? item.thread?.id === t.threadId
						: !!t.requestId && t.requestId === item.requestId,
				)
					? { asked: true }
					: {}),
				ref:
					item.ref.split("-")[0] +
					"-" +
					key([
						o.owner,
						o.intakeId,
						o.conversationId,
						o.publication,
						o.generation ?? 0,
						o.screen?.sessionId,
						o.screen?.contentRevision,
						item.ref,
						peers,
					]),
			};
		});
	};
}
function resolveDestination(
	deps: ContextOptions,
	candidates: ReturnType<typeof routeCandidates>,
	db: Database,
	o: ConsultationOrigin,
	gate: ConsultationGate,
	route: ConsultationRoute,
) {
	const { owner, conversationId, intakeId } = o;
	const state = records.active(db, o);
	if (gate.publication(db) !== o.publication)
		return rejectConsultation("publication_changed");
	const input = rows.intake(db, owner, intakeId)?.body ?? stale();
	const shown = o.screen?.focus
		? deps.screens.resolveInTransaction(
				db,
				owner,
				conversationId,
				o.screen,
				gate.screen(conversationId, o.screen.sessionId),
				false,
			).target
		: undefined;
	const all = candidates(db, o, gate);
	const chosen = route.targetRefs.map(
		(ref) =>
			all.find((c) => c.ref === ref) ?? rejectConsultation("unknown_reference"),
	);
	const prior = confirmation(db, owner, conversationId, o);
	if ((prior?.seq ?? null) !== state.confirmationSeq)
		rejectConsultation("confirmation_changed");
	const clarify =
		route.route === "clarify" ||
		route.consultation === "clarify" ||
		!!(prior && (!prior.valid || !chosen.length));
	const resolve = !!prior && !clarify;
	const targets: Reference[] = chosen.map((c) => {
		const r =
			c.projectId && c.requestId
				? rows.readRequest(db, c.projectId, c.requestId)
				: null;
		return {
			projectId: c.projectId,
			requestId: c.requestId,
			generation: r?.contactGeneration,
			versionId: r?.versionId,
			threadId: c.thread?.id,
			revision: c.thread?.revision,
		};
	});
	const thread = clarify ? undefined : chosen.find((c) => c.thread)?.thread;
	if (!clarify) {
		if (route.consultation === "continue" && !thread)
			rejectConsultation("thread_missing");
		if (route.consultation !== "continue" && thread)
			rejectConsultation("thread_unexpected");
		if (chosen.length > (thread ? 2 : 1)) {
			if (repeatedRequest(chosen)) rejectConsultation("duplicate_target");
			if (chosen.filter((c) => !!c.thread).length > 1)
				rejectConsultation("multiple_threads");
			rejectConsultation("target_ambiguous");
		}
		if (chosen.filter((c) => !!c.thread).length > 1)
			rejectConsultation("multiple_threads");
	}
	const target = clarify
		? undefined
		: (chosen.find((c) => !c.thread) ?? chosen[0]);
	if (
		thread?.projectId &&
		(target?.projectId !== thread.projectId ||
			target.requestId !== thread.requestId)
	)
		return rejectConsultation("thread_mismatch");
	if (target?.ambiguous) rejectConsultation("target_ambiguous");
	if (route.selectionOnly && (!target?.selected || thread))
		rejectConsultation("invalid_selection");
	if (
		route.progressOnly &&
		(!o.conversationEntry || !target?.contact || thread)
	)
		rejectConsultation("invalid_selection");
	if (
		!clarify &&
		target &&
		!target.thread &&
		!route.selectionOnly &&
		!route.progressOnly &&
		(!route.targetEvidence?.trim() || !input.includes(route.targetEvidence))
	)
		rejectConsultation("quote_mismatch");
	if (
		thread &&
		!thread.requestId &&
		target &&
		!target.thread &&
		(!target.contact || target.oldVersion)
	)
		rejectConsultation("wrong_contact");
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
	return {
		state,
		input,
		shown,
		all,
		chosen,
		clarify,
		resolve,
		targets,
		thread,
		target,
		project,
		request,
		old,
	};
}
function destinationReply(
	chosen: Candidate[],
	targets: Reference[],
	clarify: boolean,
	resolve: boolean,
	project: { title: string } | null,
	planState: string | null,
	active: boolean,
) {
	const labels = Array.from(
		new Set(chosen.map((c) => c.title.trim().slice(0, 38)).filter(Boolean)),
	);
	const ask =
		labels.length >= 2 && labels.length <= 4
			? "対象は" +
				labels.map((t) => "「" + t + "」").join("、") +
				"のどれですか？"
			: "どの案件や相談ですか。対象を選ぶか、目的を一つ教えてください。";
	const resolution =
		(project ? project.title + "。" : "対象の相談を確認しました。") +
		(planState ?? "") +
		"操作を行う場合は、対象を確認して改めてご指示ください。" +
		(active ? "作業を今すぐ止めるときは案件画面から停止できます。" : "");
	return clarify
		? { kind: "clarify" as const, targets, text: ask }
		: resolve
			? { kind: "resolve" as const, targets, text: resolution }
			: null;
}
function projectState(
	{ execution, folders, now }: ContextOptions,
	db: Database,
	owner: string,
	destination: ReturnType<typeof resolveDestination>,
) {
	const { all, project, request, old } = destination;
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
	const preparingJob = request
		? db
				.query<{ id: string }, [string, string]>(
					"SELECT id FROM project_plan_jobs WHERE project_id=? AND request_id=? AND status IN ('queued','running')",
				)
				.get(request.projectId, request.id)?.id
		: undefined;
	const planning = !!preparingJob;
	const currentPlan =
		!!request &&
		!!version &&
		!!request.presentationId &&
		adopted.current(db, request, workspace);
	const canDecide =
		currentPlan &&
		!decision &&
		!planning &&
		!all.some((c) => c.selected && c.oldVersion);
	const continuation = version?.payload.preparation;
	const canStart =
		canDecide &&
		!!request &&
		!!version &&
		planningCanStart(version.payload, now(), request.contactGeneration) &&
		(!continuation || !!execution?.sessionAvailable?.(continuation.sessionRef));
	return {
		version,
		items,
		workspace,
		tasks,
		changes,
		reports,
		question,
		requirements,
		decision,
		accepted,
		preparingJob,
		planning,
		currentPlan,
		canDecide,
		canStart,
	};
}

export function consultationContext(deps: ContextOptions) {
	const { folders, now } = deps;
	const candidates = routeCandidates(deps);
	function inspect(
		db: Database,
		o: ConsultationOrigin,
		gate: ConsultationGate,
		route: ConsultationRoute,
	) {
		const { owner, conversationId, intakeId } = o;
		const destination = resolveDestination(
			deps,
			candidates,
			db,
			o,
			gate,
			route,
		);
		const {
			state,
			input,
			shown,
			chosen,
			clarify,
			resolve,
			targets,
			thread,
			target,
			project,
			request,
			old,
		} = destination;
		const {
			version,
			items,
			workspace,
			tasks,
			changes,
			reports,
			question,
			requirements,
			decision,
			accepted,
			preparingJob,
			planning,
			currentPlan,
			canDecide,
			canStart,
		} = projectState(deps, db, owner, destination);
		const targetRef = target?.ref ?? "new";
		const folderWait =
			request && o.conversationEntry ? pendingFolder(db, owner, request) : null;
		const actions: ConsultationAction[] = [];
		if (
			!clarify &&
			!resolve &&
			!old &&
			!route.selectionOnly &&
			!route.progressOnly
		) {
			if (request && request.conversationId !== conversationId)
				actions.push("move");
			else {
				if (!accepted && !planning) actions.push("save", "plan");
				if (request) {
					if (!accepted && !request.versionId) actions.push("link");
					if (request.versionId && !planning) actions.push("revise");
					if (question) actions.push("answer");
					if (
						(accepted && tasks.length) ||
						((preparingJob || folderWait) && o.conversationEntry)
					)
						actions.push("cancel");
					if (!accepted && currentPlan) {
						if (decision === "hold") actions.push("present");
						if (canDecide) {
							if (canStart) actions.push("approve");
							actions.push("hold", "decline");
						}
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
		const sources: Array<
			records.Source & { available: boolean; fromView?: boolean }
		> = thread
			? records.sources(db, thread.id).map((s) => ({
					...s,
					available: s.digest === digest && !!s.delivered,
				}))
			: [];

		if (
			!thread &&
			request &&
			route.targetEvidence &&
			!old &&
			!clarify &&
			!resolve &&
			request.conversationId === conversationId
		)
			sources.push(
				...viewOffers(
					db,
					owner,
					conversationId,
					state.seq,
					request.projectId,
					request.id,
					digest,
				),
			);
		const folderChoices = folders
			.view(db, owner)
			.folders.filter((f) => f.available)
			.map(({ id, name }) => ({
				ref: id,
				name,
				selected:
					(shown?.kind === "workspace"
						? shown.folderId
						: target?.screenFolder) === id,
			}));
		const operations = actions
			.filter((a) => a !== "link" || folderChoices.length > 0)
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
		const progress =
			request && preparationProgress(db, owner, conversationId, request.id);
		const executionState = describePlan(db, request, conversationId, {
			old: !!old,
			planning,
			accepted: !!accepted,
			running: tasks.length > 0,
			reported: reports.length > 0,
			decision,
			canDecide: canStart,
			currentPlan,
		});
		const planState =
			progress && !old && !accepted && !decision
				? describePreparation(progress, executionState)
				: folderWait
					? "事前準備に使う登録済み作業フォルダーの指定を待っています。"
					: executionState;
		const control =
			route.progressOnly && planState
				? { kind: "view" as const, targets, text: planState }
				: destinationReply(
						chosen,
						targets,
						clarify,
						resolve,
						project,
						planState,
						tasks.length > 0,
					);
		const protectedView =
			!!route.selectionOnly ||
			!!route.progressOnly ||
			!!(request && request.conversationId !== conversationId);
		const registeredGoals =
			o.conversationEntry && !route.progressOnly ? gate.goals?.(o) : undefined;
		const data = {
			...(deps.preparationEnabled && { preparationEnabled: true }),
			...(o.conversationEntry && { conversationEntry: true }),
			...(registeredGoals && { registeredGoals }),
			...(deps.preparationEnabled && request && !route.progressOnly && {
				currentPlanning: folderWait ??
					priorPreparationChoice(db, request.projectId, request.id),
			}),
			planState,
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
			preparingJob,
			folderWait,
			documents,
			request,
			version,
			items,
			sources,
			thread,
			state,
			digest,
			control,
			protectedView,
			targets,
			stamp: key([
				digest,
				{ ...data, folders: undefined, registeredGoals: undefined },
				documents,
				shown,
				control,
				targets,
			]),
			issuedFolders: new Map(
				folderChoices.map((folder) => [folder.ref, key(folder)]),
			),
			evidence,
		};
	}
	return { candidates, inspect };
}
