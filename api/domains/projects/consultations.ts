import { rejectConsultation, type Rejection } from "./consultation-diagnostics";
import { consume } from "./repository/consultation-scope";
import { forgetLinkedTurns } from "./repository/consultation-links";
import type { Database } from "bun:sqlite";
import type { Options } from "./ports";
import type { createProjectPlanning } from "./planning";
import { consultationPlan, reserveConsultationPlan } from "./consultation-plan";
import { preparationProgress } from "./repository/preparation-progress";
import type { createProjectFolders } from "./folders";
import type { createProjectScreens } from "./screens";
import type { createProjectTurns } from "./turns";
import type { createProjectToolOperations } from "./tool-operations";
import type { ProjectMessage, IntakeInput } from "./contracts";
import { consultationContext } from "./consultation-context";
import {
	consultationDecision,
	consultationOperations,
	type ConsultationGate,
	type ConsultationOrigin,
	type ConsultationRoute,
	type ConsultationDecision,
	type ProjectGoalSelection,
} from "./consultation-contracts";
import type { ProjectGoalVersion, projectGoalLinks } from "./goal-links";
import * as rows from "./repository";
import * as records from "./repository/consultations";
import { stale } from "./repository/consultations";
import { adopt, items } from "./repository/adopted";
import { setRequirementsQuestion } from "./repository/requirements";
import { clearPendingFolder } from "./repository/pending-folder";
import { defaultPlanning } from "./preparation-contracts";

type Selected = {
	projectId?: string;
	adoptedText?: string;
	folderId?: string;
	replyTo?: IntakeInput["replyTo"];
	revise?: boolean;
	action?: {
		[key: string]: unknown;
		guard: { presentationId: string | null; versionHash: string | null };
	};
};
type Dependencies = Pick<Options, "store" | "execution"> & {
	now: () => number;
	time: () => string;
	screens: ReturnType<typeof createProjectScreens>;
	plan: ReturnType<typeof createProjectPlanning>;
	folders: ReturnType<typeof createProjectFolders>;
	turns: ReturnType<typeof createProjectTurns>;
	tools: ReturnType<typeof createProjectToolOperations>;
	goalLinks: ReturnType<typeof projectGoalLinks>;
	settle(
		db: Database,
		owner: string,
		id: string,
		selection: Selected,
	): ProjectMessage;
};
type Snapshot = ReturnType<ReturnType<typeof consultationContext>["inspect"]>;
type Ticket = ReturnType<Dependencies["plan"]["reserve"]>;
export type BindConsultationGoal = (
	message: ProjectMessage,
	selection: ProjectGoalSelection,
) => { version: ProjectGoalVersion; text?: string };
function validateReply(
	s: Snapshot,
	d: Extract<ConsultationDecision, { text: string }>,
) {
	const { data } = s;
	const goals = [
		data.goal?.ref,
		data.input.ref,
		...s.sources.filter((x) => x.kind === "goal").map((x) => x.id),
		...data.items.map((x) => x.id),
		...data.history.map((x) => x.inputId),
	];
	let cursor = 0;
	const conditions = data.version?.conditions.map((c) => c.id) ?? [];
	const refs = new Set([
		...goals,
		...conditions,
		...data.documents.map((x) => x.ref),
		...s.sources.map((x) => x.id),
		...data.history.flatMap((x) => [x.inputId, x.answerId]),
		...data.tasks.map((x) => x.executionId),
		data.question?.id,
		...data.reports.flatMap((r) =>
			r.conditions.flatMap((c) => c.proof.map((p) => p.ref)),
		),
	]);
	const invalid = (reason: Rejection) =>
		rejectConsultation(reason, "project_evidence_invalid");
	if (d.basis.some((ref) => !refs.has(ref))) invalid("unknown_reference");
	if (d.goalRef && !goals.includes(d.goalRef)) invalid("invalid_goal");
	if (d.recommended && d.recommended > d.options.length)
		invalid("invalid_recommendation");
	if (d.show && !data.displays.some((x) => x.ref === d.show))
		invalid("invalid_display");
	for (const option of d.options) {
		const at = d.text.indexOf(option.text, cursor);
		if (at < 0) invalid("option_order");
		cursor = at + option.text.length;
	}
	if (
		[...d.options, ...d.updates].some((x) =>
			x.conditions.some((c) => !conditions.includes(c)),
		)
	)
		invalid("condition_changed");
	for (const update of d.updates) {
		if (!data.input.text.includes(update.excerpt)) invalid("excerpt_mismatch");
		if (update.replaces.some((id) => !s.sources.some((src) => src.id === id)))
			invalid("unknown_reference");
	}
	if (
		data.clarify &&
		(d.kind !== "ask" || d.options.length || d.updates.length || d.show)
	)
		invalid("invalid_payload");
}

function offerPositions(d: Extract<ConsultationDecision, { text: string }>) {
	let cursor = 0;
	return d.options.map(({ text, conditions }) => {
		const start = d.text.indexOf(text, cursor);
		if (start < 0) rejectConsultation("option_order");
		cursor = start + text.length;
		return { id: crypto.randomUUID(), start, length: text.length, conditions };
	});
}

function persistTurn(
	db: Database,
	o: ConsultationOrigin,
	gate: ConsultationGate,
	s: Snapshot,
	d: ConsultationDecision,
	time: Dependencies["time"],
	{
		id,
		ticket,
		answer,
		message,
		request,
		show,
		action,
	}: {
		id: string;
		ticket?: Ticket;
		answer: ProjectMessage | null;
		message?: ProjectMessage;
		request: Snapshot["request"];
		show: string | null;
		action: string | null;
	},
) {
	const { owner, conversationId } = o;
	const { state, data } = s;
	const isolated = "text" in d && (s.control || s.protectedView);
	const thread = isolated ? undefined : s.thread;
	if (isolated) request = null;
	const revision = (thread?.revision ?? 0) + 1;
	const closed = Number(!!isolated || ("kind" in d && d.kind === "finish"));
	if (!thread)
		db.run("INSERT INTO project_consultations VALUES(?,?,?,?,?,?,?,?)", [
			id,
			owner,
			conversationId,
			request?.projectId ?? null,
			request?.id ?? null,
			request?.contactGeneration ?? null,
			revision,
			closed,
		]);
	else
		db.run(
			"UPDATE project_consultations SET project_id=?,request_id=?,generation=?,revision=?,closed=? WHERE id=?",
			[
				request?.projectId ?? null,
				request?.id ?? null,
				request?.contactGeneration ?? null,
				revision,
				closed,
				id,
			],
		);
	const display = data.displays.find((x) => x.ref === show);
	db.run(
		"UPDATE project_run_states SET consultation_id=?,plan_id=?,status=?,presentation=?,envelope=json_set(envelope,'$.effect',?,'$.background',?),updated_at=? WHERE seq=?",
		[
			id,
			ticket?.id ?? null,
			ticket ? "running" : "completed",
			display
				? JSON.stringify({
						...display,
						revisionId: gate.artifact(db),
						sessionId: o.screen?.sessionId,
						focus: o.screen?.focus,
					})
				: null,
			action ? "committed" : "none",
			Number(!!ticket && !!o.conversationEntry),
			time(),
			state.seq,
		],
	);
	const privateTurn = "text" in d;
	const record = privateTurn
		? {
				kind: d.kind,
				goalRef: d.goalRef,
				basis: d.basis,
				question: d.question,
				reconsiderWhen: d.reconsiderWhen,
				recommended: d.recommended,
			}
		: {
				action,
				instructionStart: data.input.text.indexOf(d.instruction),
				instructionLength: d.instruction.length,
				delegationRanges: d.delegationRanges,
			};
	db.run("INSERT INTO project_consultation_turns VALUES(?,?,?,?,?,?,?,?,?,?)", [
		state.seq,
		id,
		message?.id ?? crypto.randomUUID(),
		privateTurn ? data.input.text : null,
		answer?.id ?? (privateTurn ? crypto.randomUUID() : null),
		privateTurn && !isolated ? d.text : null,
		revision,
		JSON.stringify(
			isolated && privateTurn
				? {
						guard: {
							version: 1,
							kind: s.control?.kind ?? "view",
							text: d.text,
							targets: s.targets,
							consumed: false,
							publication: o.publication,
							session: o.screen?.sessionId,
							...(!s.control && d.options.length && !data.version?.old
								? { digest: s.digest, offers: offerPositions(d) }
								: {}),
						},
					}
				: record,
		),
		request?.versionId ?? null,
		0,
	]);
	if (privateTurn && !isolated) {
		let ordinal = 0;
		const save = (kind: string, body: string, conditions: string[]) =>
			db.run(
				"INSERT INTO project_consultation_sources VALUES(?,?,?,?,?,?,?,1)",
				[
					crypto.randomUUID(),
					state.seq,
					++ordinal,
					kind,
					body,
					s.digest,
					JSON.stringify({
						conditions,
						refs: d.basis,
						goal: d.goalRef,
						versionId: request?.versionId,
						workspace: data.workspace,
						tasks: data.tasks.map((t) => [t.executionId, t.status]),
						reports: data.reports.map((r) => r.ref),
						changes: data.changes,
					}),
				],
			);
		// Preserve options for independent conditions. Unscoped evidence affects the whole proposal.
		for (const src of s.sources) {
			if (src.kind !== "option") continue;
			const basis = JSON.parse(src.basis) as {
				conditions: string[];
				refs: string[];
				goal: string | null;
			};
			const superseded = d.updates.some(
				(u) =>
					u.kind !== "assumption" &&
					(u.kind === "goal" ||
						!u.conditions.length ||
						!basis.conditions.length ||
						u.conditions.some((id) => basis.conditions.includes(id)) ||
						u.replaces.some(
							(id) => basis.refs.includes(id) || id === basis.goal,
						)),
			);
			if (superseded)
				db.run("UPDATE project_consultation_sources SET valid=0 WHERE id=?", [
					src.id,
				]);
		}
		for (const option of d.options)
			save("option", option.text, option.conditions);
		for (const update of d.updates) {
			for (const ref of update.replaces)
				db.run("UPDATE project_consultation_sources SET valid=0 WHERE id=?", [
					ref,
				]);
			save(update.kind, update.excerpt, update.conditions);
		}
	}
}

function validateDelegations(
	data: Snapshot["data"],
	d: Extract<ConsultationDecision, { actionRef: string }>,
) {
	const ranges = d.delegationRanges ?? [];
	if (
		d.delegations.length !== ranges.length ||
		new Set(d.delegations).size !== ranges.length ||
		ranges.some((range, i) => {
			const proof = data.input.text.slice(
				range.start,
				range.start + range.length,
			);
			return (
				d.delegations[i] !== range.id ||
				proof.length !== range.length ||
				!proof.trim() ||
				data.input.text.indexOf(proof) !== range.start ||
				data.input.text.lastIndexOf(proof) !== range.start ||
				(range.start <
					data.input.text.indexOf(d.instruction) + d.instruction.length &&
					range.start + range.length >
						data.input.text.indexOf(d.instruction)) ||
				ranges
					.slice(0, i)
					.some(
						(r) =>
							r.start < range.start + range.length &&
							r.start + r.length > range.start,
					) ||
				!data.version?.delegations.some((x) => x.id === range.id)
			);
		})
	)
		rejectConsultation("invalid_delegation", "project_delegation_invalid");
}

function planningChoice(
	deps: Dependencies,
	s: Snapshot,
	d: Extract<ConsultationDecision, { actionRef: string }>,
	action: string,
) {
	if (action === "link") return s.folderWait;
	if (action !== "plan" && action !== "revise") return null;
	const version = s.version?.payload.preparation;
	const prior = s.data.currentPlanning ??
		(version && { goal: version.goal, assignee: version.assignee, externalResearch: "local_only" as const });
	const { evidence, ...choice } = d.planning ?? {};
	if (!prior)
		return d.planning ? {
			goal: d.planning.goal,
			assignee: d.planning.assignee,
			externalResearch: d.planning.externalResearch,
		} : deps.plan.preparationEnabled ? defaultPlanning : null;
	const quoted = (text: string | null | undefined) =>
		!!text && s.data.input.text.includes(text);
	return {
		goal: quoted(evidence?.goal) ? (choice.goal ?? prior.goal) : prior.goal,
		assignee: quoted(evidence?.assignee) ? (choice.assignee ?? prior.assignee) : prior.assignee,
		externalResearch:
			choice.externalResearch === "local_only" || quoted(evidence?.externalResearch)
				? (choice.externalResearch ?? prior.externalResearch)
				: prior.externalResearch,
	};
}

function commitTurn(
	deps: Dependencies,
	inspect: ReturnType<typeof consultationContext>["inspect"],
	db: Database,
	o: ConsultationOrigin,
	gate: ConsultationGate,
	route: ConsultationRoute,
	initial: Pick<Snapshot, "stamp" | "issuedFolders">,
	decision: ConsultationDecision,
	bindGoal?: BindConsultationGoal,
) {
	const { time, settle, folders, tools, turns } = deps;
	const { owner, conversationId, intakeId } = o;
	const s = inspect(db, o, gate, route);
	if (s.stamp !== initial.stamp) rejectConsultation("basis_changed");
	if (s.state.status !== "running" || s.state.consultationId) return stale();
	const { data, thread, version } = s;
	const d = consultationDecision.parse(decision);
	if (
		"folderRef" in d &&
		d.folderRef &&
		initial.issuedFolders.get(d.folderRef) !== s.issuedFolders.get(d.folderRef)
	)
		rejectConsultation("invalid_folder");
	const action =
		"actionRef" in d
			? (data.operations.find((x) => x.ref === d.actionRef)?.action ??
				rejectConsultation("operation_unavailable"))
			: null;
	const operation = action
		? consultationOperations[action]
		: "text" in d && d.show
			? "projects.show"
			: "projects.consult";
	return gate.invoke(db, o, operation, () => {
		consume(db, owner, conversationId, s.state.confirmationSeq);
		if (
			s.control &&
			(!("text" in d) ||
				d.text !== s.control.text ||
				d.updates.length ||
				d.options.length ||
				d.show)
		)
			rejectConsultation("invalid_payload");
		const id =
			s.control || (s.protectedView && "text" in d)
				? crypto.randomUUID()
				: (thread?.id ?? crypto.randomUUID());
		let request = s.request;
		let message: ProjectMessage | undefined;
		let answer: ProjectMessage | null = null;
		let ticket: Ticket | undefined;
		let cancelPlan: string | undefined;
		let show: string | null = null;
		if ("text" in d) {
			validateReply(s, d);
			show = d.show;
			db.run(
				"UPDATE project_intake SET route='project',body=NULL WHERE owner=? AND id=? AND route='pending'",
				[owner, intakeId],
			);
		} else {
			if (!action) return rejectConsultation("operation_unavailable");
			if (!data.input.text.includes(d.instruction))
				rejectConsultation("quote_mismatch");
			if (d.inputRef !== intakeId) rejectConsultation("input_mismatch");
			if (d.targetRef !== data.targetRef) rejectConsultation("target_changed");
			validateDelegations(data, d);
			const editing = ["save", "plan", "revise"].includes(action);
			if (
				d.registeredGoal &&
				(!bindGoal ||
					(action !== "plan" && action !== "revise") ||
					!data.input.text.includes(d.registeredGoal.evidence) ||
					(d.registeredGoal.kind === "register" &&
						!data.input.text.includes(d.registeredGoal.goal)))
			)
				rejectConsultation("invalid_payload");
			if (
				!editing &&
				(d.optionRefs.length ||
					d.excerpts.length ||
					d.replace.length ||
					d.question)
			)
				rejectConsultation("extra_evidence");
			if (action !== "approve" && d.delegations.length)
				rejectConsultation("extra_delegation");
			if (action !== "link" && !editing && d.folderRef)
				rejectConsultation("extra_folder");
			if (d.folderRef && !data.folders.some((f) => f.ref === d.folderRef))
				rejectConsultation("invalid_folder");
			if (new Set(d.optionRefs).size !== d.optionRefs.length)
				rejectConsultation("duplicate_option");
			if (d.excerpts.some((e) => !data.input.text.includes(e)))
				rejectConsultation("excerpt_mismatch");
			const additions = [
				...d.optionRefs.map((id) => {
					const source = s.sources.find(
						(x) => x.kind === "option" && x.id === id && x.available,
					);
					if (!source) return rejectConsultation("option_expired");
					if (source.fromView)
						db.run(
							"INSERT INTO project_consultation_sources VALUES(?,?,?,?,?,?,?,1)",
							[
								source.id,
								source.seq,
								source.ordinal,
								source.kind,
								source.body,
								source.digest,
								source.basis,
							],
						);
					return { sourceId: id, body: source.body };
				}),
				...d.excerpts.map((body) => ({ sourceId: null, body })),
			];
			const text = additions.map((a) => a.body).join("\n");
			if (
				(editing &&
					(!request || action !== "plan" || d.replace.length) &&
					!text) ||
				(d.question && (!text || action !== "save" || request?.versionId)) ||
				(action === "link" && !d.folderRef) ||
				(text && request?.versionId && action === "plan") ||
				(action === "plan" && data.requirements && !text)
			)
				return rejectConsultation("invalid_payload");
			if (action === "move" && request)
				request = turns.moveContactInTransaction(
					db,
					owner,
					request,
					conversationId,
				);
			const guard = {
				presentationId: request?.presentationId ?? null,
				versionHash: version?.hash ?? null,
			};
			const planning = action === "plan" || action === "revise";
			const choice = planningChoice(deps, s, d, action);
			const continuesPlan = action === "link" && !!choice;
			message = settle(db, owner, intakeId, {
				projectId: request?.projectId,
				adoptedText: text,
				folderId: !request ? (d.folderRef ?? undefined) : undefined,
				replyTo: request
					? {
							requestId: request.id,
							contactGeneration: request.contactGeneration,
						}
					: undefined,
				revise: action === "revise",
				action: {
					action:
						planning || continuesPlan
							? action === "revise"
								? "revise"
								: request
									? "continue"
									: "new"
							: action,
					guard,
					delegations: d.delegations,
					questionId: data.question?.id,
					...(o.conversationEntry &&
						planning &&
						!d.folderRef &&
						!data.workspace && { pendingFolder: choice ?? defaultPlanning }),
				},
			});
			const previous = request;
			request =
				rows.readRequest(db, message.projectId, message.requestId) ?? stale();
			const linked = d.registeredGoal && bindGoal?.(message, d.registeredGoal);
			if (linked) deps.goalLinks.link(db, linked.version, request, message.id);
			else if (action === "revise" && previous)
				deps.goalLinks.carry(db, previous, request, message.id);
			if (d.folderRef && previous)
				folders.bind(db, owner, request.projectId, request.id, d.folderRef);
			if (
				d.folderRef &&
				folders.selected(db, owner, request.projectId, request.id)
					?.workspaceRef !==
					"folder:" + d.folderRef
			)
				rejectConsultation("invalid_folder");
			if (text || linked?.text) {
				if (linked?.text && !additions.some(({ body }) => body === linked.text))
					additions.unshift({ body: linked.text, sourceId: null });
				adopt(
					db,
					request,
					s.items,
					d.replace,
					additions.map((item) => ({ ...item, messageId: message!.id })),
				);
				setRequirementsQuestion(db, request, null);
			}
			if (planning && !text && s.items.length && !items(db, request).length)
				adopt(db, request, [], [], s.items);
			if (planning || continuesPlan) {
				({ ticket, answer } = reserveConsultationPlan(
					deps,
					db,
					o,
					request,
					choice,
				));
				if (ticket && s.folderWait) clearPendingFolder(db, owner, request);
			} else if (action === "cancel" && (s.preparingJob || s.folderWait)) {
				cancelPlan = s.preparingJob;
				if (cancelPlan) records.cancelPlan(db, cancelPlan, time());
				if (s.folderWait) clearPendingFolder(db, owner, request);
				answer = turns.respondInTransaction(
					db,
					owner,
					intakeId,
					"事前準備の停止を受け付けました。",
				);
			} else if (
				action === "save" ||
				action === "link" ||
				action === "move" ||
				action === "present"
			) {
				if (action === "present") {
					if (!version) return stale();
					rows.present(db, request, version.id, crypto.randomUUID());
					show = version.id;
				}
				answer = turns.respondInTransaction(
					db,
					owner,
					intakeId,
					d.question ??
						{
							save:
								"要望を保存しました。" +
								(text ? "\n" + text : "") +
								"\n作業先は" +
								(folders.selected(db, owner, request.projectId, request.id)
									?.name ?? "未設定") +
								"です。",
							link: "作業先を関連付けました。",
							move: "この会話を依頼の窓口にしました。",
							present:
								"現在の計画をもう一度提示します。この内容で実装を始めていいですか？",
						}[action],
					show ?? undefined,
				);
				if (d.question) setRequirementsQuestion(db, request, answer.id);
			} else {
				const result = tools.invokeInTransaction(
					db,
					owner,
					{ intakeId, conversationId, messageId: message.id },
					operation,
				);
				if (result.result.state === "unavailable") return stale();
				answer = rows.response(db, owner, intakeId);
			}
		}
		persistTurn(db, o, gate, s, d, time, {
			id,
			ticket,
			answer,
			message,
			request,
			show,
			action,
		});
		return {
			ticket,
			cancelPlan,
			wake:
				action === "approve" ||
				action === "answer" ||
				action === "cancel" ||
				action === "revise",
		};
	});
}

export function createConsultations(deps: Dependencies) {
	const { store, time, plan } = deps;
	const { inspect, candidates } = consultationContext({
		...deps,
		preparationEnabled: plan.preparationEnabled,
	});
	function start(db: Database, o: ConsultationOrigin) {
		const s = records.active(db, o);
		if (s.status !== "queued") return stale();
		db.run(
			"UPDATE project_run_states SET run_id=intake_id,status='running',updated_at=? WHERE seq=?",
			[time(), s.seq],
		);
	}
	return {
		stage: (
			db: Database,
			o: ConsultationOrigin,
			text: string,
			digest: string,
		) => records.stage(db, o, text, digest, time()),
		candidates,
		inspect,
		commit: commitTurn.bind(null, deps, inspect),
		start,
		launch: consultationPlan(deps),
		stopPlan: plan.cancel,
		recover: () => store.write((db) => records.interrupt(db, time())),
		replayable: (owner: string, state: records.State) =>
			store.read((db) => records.replayable(db, owner, state)),
		state: (owner: string, id: string) =>
			store.read((db) => records.state(db, owner, id)),
		hasPrivateIntake: (owner: string, id: string) =>
			store.read((db) => {
				const receipt = rows.intake(db, owner, id);
				return !!receipt && receipt.route !== "general";
			}),
		list: (owner: string, id: string) =>
			store.read((db) => records.list(db, owner, id)),
		progress: (owner: string, cid: string, jobId: string) =>
			store.read((db) => {
				const job = db
					.query<{ requestId: string }, [string]>(
						"SELECT request_id AS requestId FROM project_plan_jobs WHERE id=?",
					)
					.get(jobId);
				return job && preparationProgress(db, owner, cid, job.requestId);
			}) ?? null,
		subscribe: store.onCommit,
		async displayed(owner: string, conversationId: string, ids: string[]) {
			if (
				ids.length &&
				store.read((db) =>
					records.recordDisplay(db, owner, conversationId, ids, false),
				)
			)
				await store.write((db) =>
					records.recordDisplay(db, owner, conversationId, ids, true),
				);
		},
		async cancel(
			owner: string,
			id: string,
			status = "cancelled",
			failure?: records.Failure,
			generation?: number,
			withdraw?: string,
		) {
			const s = await store.write((db) => {
				if (withdraw) return records.withdraw(db, owner, id, withdraw, time());
				const s = records.state(db, owner, id);
				if (
					!s ||
					s.route === "general" ||
					(generation !== undefined && generation !== s.generation)
				)
					return null;
				records.cancel(db, s, time(), status, failure);
				return records.state(db, owner, id);
			});
			if (s?.planId && s.status === "cancelled") plan.cancel(s.planId);
			return s;
		},
		general(db: Database, o: ConsultationOrigin, gate: ConsultationGate) {
			const s = records.active(db, o);
			if (s.status !== "queued" || gate.publication(db) !== o.publication)
				return stale();
			consume(db, o.owner, o.conversationId, s.confirmationSeq);
			rows.resolveGeneral(db, o.owner, o.intakeId);
			db.run(
				"UPDATE project_run_states SET status='completed',envelope=json_set(envelope,'$.effect','none'),updated_at=? WHERE seq=?",
				[time(), s.seq],
			);
		},
		generalRun: (db: Database, o: ConsultationOrigin, id: string) => {
			db.run(
				"UPDATE project_run_states SET run_id=? WHERE owner=? AND intake_id=? AND status='completed' AND run_id IS NULL",
				[id, o.owner, o.intakeId],
			);
		},
		heard(db: Database, owner: string, id: string, full: boolean) {
			const s = records.state(db, owner, id);
			if (!s || !s.voice || s.route !== "project") return false;
			if (s.status === "completed" && full)
				db.run(
					"UPDATE project_consultation_turns SET delivered=1 WHERE seq=?",
					[s.seq],
				);
			return true;
		},
		threads: (owner: string, cid: string) =>
			store.read((db) =>
				records
					.threads(db, owner, cid, true)
					.filter((c) => !c.projectId)
					.map((c) => ({
						id: c.id,
						revision: c.revision,
						summary: records.recent(db, c.id).at(-1)?.input.slice(0, 120),
					})),
			),
		discard: (owner: string, cid: string, id: string, revision: number) =>
			store.write((db) => {
				if (
					!db.run(
						"DELETE FROM project_consultations WHERE owner=? AND conversation_id=? AND id=? AND revision=? AND project_id IS NULL",
						[owner, cid, id, revision],
					).changes
				)
					return stale();
				forgetLinkedTurns(db, null, undefined, id);
			}),
	};
}
