import type { Database } from "bun:sqlite";
import {
	createGoalMemory,
	createGoalStore,
	openAgendaGoals,
	type GoalDocument,
	type GoalHost,
	type GoalMemoryGuard,
	type GoalReport,
	type GoalStore,
	type NoteDoc,
} from "eumenes-agency/agenda/runtime";
import {
	PRINCIPAL,
	PROFILE_SCOPE,
	type ForgetPurge,
} from "../../domains/memory/contracts";
import type { AgendaNote } from "../../domains/dialogue";
import type { GoalsService } from "../../domains/goals";
import type { createMemoryHostConnection } from "../memory-host";
import { currentInput, referencedInput } from "./input";
import { agendaClock, type AgendaScope } from "./always-on-scope";
import { slotGoals } from "./always-on-recall";
import { goalMockReportMessageId } from "./goal-assignments";
import type { AgencyHostDeps, NoteDocumentPort } from "./host-types";

const access = { principal: PRINCIPAL, scopeKeys: [PROFILE_SCOPE] };
export const goalScope = PROFILE_SCOPE;

/**
 * The goals in the agenda's slots, in slot order, for `## State`. A goal that stands on a message the memory withholds
 * (forgotten, or excluded while its forget is on its way) is not returned.
 */
export function goalSlots(deps: AgencyHostDeps, db: Database) {
	return slotGoals(deps, db).map(({ slot, text, state }) => ({
		slot,
		text,
		state,
	}));
}

/** The two compartments of the goals: the agenda's slots and the ledger of the agenda's goals. */
const goalCompartments = {
	principal: PRINCIPAL,
	scopeKeys: [goalScope, `${goalScope}:agenda-goals`],
};

/** What a forget needs of the goals: the goals it may name (both compartments), and their immediate exclusion. */
export function goalForgetDeps(goals: GoalsService) {
	return {
		// The messages a goal stands on, as the goals domain resolves them for a forget (read-only).
		sourceMessageIds: (db: Database, goalId: string) =>
			goals.resolveForgetInTransaction(db, { goalIds: [goalId], entityIds: [] })
				.messageIds,
		goalsInTransaction: (db: Database) =>
			goals.listForStewardInTransaction(db, goalCompartments).map((goal) => ({
				goalId: goal.goalId,
				text: goal.desiredState,
				status: goal.status,
				scopeKey: goal.scopeKey,
			})),
		excludeGoalsInTransaction: (db: Database, goalIds: readonly string[]) =>
			goals.excludeForForgetInTransaction(db, {
				goalIds: [...goalIds],
				entityIds: [],
			}),
	};
}

/** The agenda goals of the host: the slots' store, the goal host's directory, and what the goals read of the memory. */
export function agendaGoalDeps(input: {
	store: GoalStore;
	goals: GoalsService;
	mockDir: string;
	reply?: NonNullable<AgencyHostDeps["agendaGoals"]>["reply"];
	readDesign?: NonNullable<AgencyHostDeps["agendaGoals"]>["readDesign"];
	quiet?: NonNullable<AgencyHostDeps["agendaGoals"]>["quiet"];
	memoryHost: Pick<
		ReturnType<typeof createMemoryHostConnection>,
		"readForGoals" | "isGoalContextCurrent"
	>;
}): NonNullable<AgencyHostDeps["agendaGoals"]> {
	return {
		store: input.store,
		mockDir: input.mockDir,
		...(input.reply ? { reply: input.reply } : {}),
		...(input.quiet ? { quiet: input.quiet } : {}),
		...(input.readDesign ? { readDesign: input.readDesign } : {}),
		readMemory: input.memoryHost.readForGoals,
		isGoalContextCurrent: input.memoryHost.isGoalContextCurrent,
		...goalForgetDeps(input.goals),
	};
}

export function createAgendaGoalStore(
	store: Parameters<typeof createGoalStore>[0],
	goals: GoalsService,
) {
	return createGoalStore(store, goals, {
		agendaScopeKey: goalScope,
		ledgerScopeKey: goalCompartments.scopeKeys[1]!,
	});
}

export function forgetGoalDocuments(
	db: Database,
	store: GoalStore,
	documents: NoteDocumentPort,
	inputs: NonNullable<AgencyHostDeps["memory"]["referenceInputs"]>,
	purge: ForgetPurge,
) {
	const messages = new Set(purge.messageIds);
	const items = new Set(purge.itemIds);
	const goalIds = new Set(purge.derived.goalIds);
	for (const note of store.documentsInTransaction(
		db,
		PRINCIPAL,
		PROFILE_SCOPE,
	)) {
		if (
			!goalIds.has(note.goalId) &&
			store.hasAllResearchInputsInTransaction(db, note) &&
			inputs.isCurrentInTransaction(db, {
				complete: true,
				sources: note.inputs,
			}) &&
			!note.memory.some(
				(item) =>
					items.has(item.id) ||
					item.sources.some(
						(source) =>
							source.namespace === "conversation" && messages.has(source.id),
					),
			)
		)
			continue;
		store.forgetDocumentInTransaction(db, note.id);
		documents.forget(note.conversationId, [note.id]);
	}
}

export function createGoalAgenda(input: {
	deps: AgencyHostDeps;
	now(): number;
	active(): AgendaScope | undefined;
	scope(id: string): AgendaScope | undefined;
	idle(scope: AgendaScope): boolean;
}) {
	const { deps, now } = input;
	const goals = deps.agendaGoals;
	const documents = deps.noteDocuments;
	if (!goals || !documents) return null;
	const memory = createGoalMemory(
		goals.readMemory,
		undefined,
		goals.isGoalContextCurrent,
	);
	const goalStore = goals.store;
	const active = input.active;
	const activeRequired = () => {
		const scope = active();
		if (!scope) throw new Error("agenda_goal_conversation_unavailable");
		return scope;
	};
	const records = (db: Database) =>
		goalStore.documentsInTransaction(db, PRINCIPAL, PROFILE_SCOPE);
	const liveRecord = (db: Database, id: string) => {
		const record = records(db).find((entry) => entry.id === id);
		return record &&
			goalStore.hasAllResearchInputsInTransaction(db, record) &&
			goalStore.goal(access, record.goalId) &&
			currentInput(deps, db, { complete: true, sources: record.inputs })
			? record
			: null;
	};
	const readDocument = (db: Database, record: GoalDocument) => {
		const original = documents.readInTransaction(db, record.documentId);
		return original
			? {
					id: record.id,
					title: original.title,
					markdown: original.markdown,
					summary: record.summary,
					refs: record.refs,
					at: record.at,
				}
			: null;
	};
	const researchId = (c: AgendaScope, note: AgendaNote) =>
		JSON.stringify([c.id, note.id]);
	const research = (c: AgendaScope | undefined) =>
		c?.notes.map((note) => ({ ...note, id: researchId(c, note) })) ?? [];
	const read = (_scopeKey: string, id: string): NoteDoc | null =>
		deps.store.read((db) => {
			const design = goals.readDesign?.(db, id);
			if (design) return design;
			if (id.startsWith("goal-design-")) {
				const record = liveRecord(db, id);
				return record ? readDocument(db, record) : null;
			}
			let key: unknown;
			try {
				key = JSON.parse(id);
			} catch {
				return null;
			}
			if (
				!Array.isArray(key) ||
				key.length !== 2 ||
				typeof key[0] !== "string" ||
				typeof key[1] !== "string"
			)
				return null;
			const c = input.scope(key[0]);
			const note = c?.notes.find((entry) => entry.id === key[1]);
			if (!note) return null;
			const original = note.documentId
				? documents.readInTransaction(db, note.documentId)
				: note;
			return original ? { ...note, ...original, id } : null;
		});
	const displayNoteInTransaction = (
		db: Database,
		id: string,
	): (AgendaNote & { documentConversationId: string }) | undefined => {
		const design = goals.readDesign?.(db, id);
		const viewer = active();
		if (design && viewer)
			return {
				...design,
				documentId: id,
				documentConversationId: viewer.id,
				ticketId: id,
			};
		const record = liveRecord(db, id);
		const note = record && readDocument(db, record);
		return record && note
			? {
					...note,
					documentId: record.documentId,
					documentConversationId: record.conversationId,
					ticketId: id,
					refs: [...note.refs],
					inputs: [...record.inputs],
				}
			: undefined;
	};
	const noteForDisplay = (id: string) =>
		deps.store.read((db) => displayNoteInTransaction(db, id));
	const llm = deps.createLlm(() => {
		const scope = activeRequired();
		const cfg = deps.settings.get().agency;
		return {
			decisionId: crypto.randomUUID(),
			generation: scope.generation,
			conversationId: scope.id,
			independent: true,
			...(cfg.thinkResourceId ? { resourceId: cfg.thinkResourceId } : {}),
		};
	});
	let host: Awaited<ReturnType<typeof openAgendaGoals>> | undefined;
	let opening: Promise<GoalHost> | undefined;
	const init = () =>
		(opening ??= openAgendaGoals({
			dir: goals.mockDir,
			principal: PRINCIPAL,
			scopes: () => [PROFILE_SCOPE],
			now,
			clock: agendaClock,
			llm,
			judge: llm,
			workLimit: () => Number.POSITIVE_INFINITY,
			...(goals.trace ? { trace: goals.trace } : {}),
			...(goals.analysisMs !== undefined
				? { analysisMs: goals.analysisMs }
				: {}),
			...(goals.designer ? { designer: goals.designer } : {}),
			opportunity: () => {
				const c = active();
				return {
					active: !!c,
					busy: !c || !input.idle(c),
					scopeKey: PROFILE_SCOPE,
					conversationUntil: c?.agent.conversationUntil() ?? null,
				};
			},
			bindings: {
				store: goalStore,
				memory,
				quiet: () =>
					active()?.agent.view().quiet ?? { allUntil: null, speechUntil: null },
				documents: {
					list() {
						return [...research(active()), ...deps.store.read(records)];
					},
					read,
					save(db, scopeKey, note, evidence) {
						const c = activeRequired();
						const id = `goal-design-${crypto.randomUUID()}`;
						const retained = referencedInput(
							deps,
							db,
							research(c),
							note.refs.filter(
								(ref) =>
									ref.startsWith("note:") ||
									(ref.startsWith("memory:") &&
										!ref.startsWith("memory:agenda:")),
							),
						);
						if (!retained.complete)
							throw new Error("agenda_goal_sources_unavailable");
						const documentId = documents.startInTransaction(db, {
							conversationId: c.id,
							noteId: id,
							title: note.title,
							markdown: note.markdown,
							at: note.at,
						});
						goalStore.rememberDocumentInTransaction(db, PRINCIPAL, scopeKey, {
							id,
							documentId,
							conversationId: c.id,
							title: note.title,
							summary: note.summary,
							at: note.at,
							refs: note.refs,
							inputs: retained.sources,
							memory: evidence.memory,
							goalId: evidence.goal.goalId,
							allResearchInputs: true,
						});
						return { ...note, id };
					},
				},
			},
			reports: {
				lookupReport: (id) =>
					deps.store.read((db) =>
						deps.conversation.sourceInTransaction(
							db,
							goalMockReportMessageId(id),
						).state === "missing"
							? "absent"
							: "delivered",
					),
				async publish(
					report: GoalReport,
					at: number,
					stillCurrent: GoalMemoryGuard,
				) {
					const c = activeRequired();
					await deps.store.write((db) => {
						const id = goalMockReportMessageId(report.id);
						if (
							deps.conversation.sourceInTransaction(db, id).state !== "missing"
						)
							return;
						if (active() !== c || !stillCurrent(db))
							throw new Error("agenda_goal_opportunity_changed");
						const noteId = report.work.request.design?.id;
						const record = noteId && liveRecord(db, noteId);
						if (!record) throw new Error("agenda_goal_sources_unavailable");
						const createdAt = new Date(at).toISOString();
						deps.conversation.appendInTransaction(db, {
							id,
							conversationId: c.id,
							role: "assistant",
							text: report.text,
							createdAt,
							runId: null,
						});
						deps.memory.referenceInputs?.recordMessageInTransaction(db, id, {
							complete: true,
							sources: record.inputs,
						});
						deps.recordSpokeInTransaction(db, {
							conversationId: c.id,
							messageId: id,
							text: report.text,
							at: createdAt,
						});
					});
				},
			},
		}).then(
			(opened) => (host = opened),
			(error: unknown) => {
				opening = undefined;
				throw error;
			},
		));
	/** How many goals the user has registered (the slots in use). */
	const registered = () =>
		goalStore.list(access).filter((slot) => slot.goal).length;
	return {
		init,
		registered,
		// With no goal registered there is nothing to prepare or poll for: no step, and no host to open for one.
		nextAt: () => (host && registered() > 0 ? host.nextAt() : null),
		changed: () => host?.infoChanged(),
		tick: (signal: AbortSignal) =>
			registered() > 0 ? host?.tick(signal) : undefined,
		close: async () => {
			await opening?.catch(() => undefined);
			await host?.close();
		},
		noteForDisplay,
		displayNoteInTransaction,
		async validNote(id: string) {
			if (deps.store.read((db) => goals.readDesign?.(db, id))) return true;
			const record = deps.store.read((db) => liveRecord(db, id));
			return (
				!!record &&
				(await memory
					.withGoalMemory(
						PROFILE_SCOPE,
						record.memory,
						record.memory.map((item) => item.id),
						async (valid, guard) => valid && guard(),
						true,
					)
					.catch(() => false))
			);
		},
	};
}
