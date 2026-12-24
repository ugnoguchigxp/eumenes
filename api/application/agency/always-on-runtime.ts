import { planningClock } from "./always-on-follow-up";
import { cancelThinking } from "./always-on-thinking";
import {
	disposeAgendaScope,
	invalidateAgendaScope,
	syncAgendaBusy,
} from "./always-on-lifecycle";
export { disposeAgendaScope, invalidateAgendaScope, syncAgendaBusy };
import { retireInactiveChecks } from "./curiosity-checks";
import { controlFor } from "./initiative-control";
import { initiativeGeneration } from "../../domains/dialogue";
import type { Database } from "bun:sqlite";
import { type AgencyRecord, isAgendaSnapshot } from "../../domains/dialogue";
import type { AgencyActivity } from "../../domains/dialogue/contracts/agency-status";
import { toErrorCode } from "../../infrastructure/error-code";
import { getLogger } from "../../infrastructure/logger";
import type { createAgencyActivity } from "./always-on-activity";
import { mayStep, stepsPromisedOnly } from "./always-on-cycle";
import { feedAgenda, pumpAgendaHost } from "./always-on-feed";
import {
	logChipLinkFailure,
	logNoteDisplayFailure,
	restoreNoteDocuments,
} from "./always-on-flow";
import type { createAgendaHearing } from "./always-on-heard";
import { recallConversation } from "./always-on-recovery";
import { keepPosition } from "./always-on-position";
import { memoryGeneration, withheldIds } from "./always-on-recall";
import { changedPlanMemory, notifyPlanMemory } from "./always-on-plan-memory";
import { scheduleRecords } from "./always-on-records";
import {
	type AgendaScope,
	agendaEnvelope,
	createAgendaScope,
	positionOf,
} from "./always-on-scope";
import type { createGoalAgenda } from "./goal-agenda";
import type { AgencyHostDeps } from "./host-types";
import type { createAgendaPresence } from "./always-on-presence";
import type { LookPass } from "./always-on-looks";
import { workObservation, workVersionReader } from "./work-observation";
import { recoverNoteSearch } from "./note-provenance";

const log = getLogger("agency");

export type GoalAgenda = ReturnType<typeof createGoalAgenda>;
export type GoalStepRef = {
	scope: AgendaScope;
	controller: AbortController;
} | null;
export type PrepareDisplay = (
	scope: AgendaScope,
	note: AgendaScope["notes"][number],
	runId: string,
) => Promise<(db: Database) => void>;

export interface AgendaHostState {
	started: boolean;
	closed: boolean;
	cursor: number;
	savedCursor: number;
	activeId: string | null;
	goalStep: GoalStepRef;
	display: { id: string; until: number } | null;
}

export function readUserMessageText(deps: AgencyHostDeps, messageId: string) {
	return deps.store.read((db) => {
		const source = deps.conversation.sourceInTransaction(db, messageId);
		return source.state === "available" &&
			source.message.role === "user" &&
			withheldIds(deps, db, [messageId]).size === 0 &&
			!deps.sessionMessagesInTransaction?.(db, [messageId]).size
			? source.message.text
			: null;
	});
}

export function createAgendaScopeStore(ctx: {
	visible(id: string): boolean;
	deps: AgencyHostDeps;
	convs: Map<string, AgendaScope>;
	persisted: Map<string, number>;
	recovering: Set<string>;
	now(): number;
	track<T>(p: Promise<T>): Promise<T>;
	kick(scope: AgendaScope): void;
	/** The pump runs (what the records writer kept is saved). */
	changed(): void;
	/** Saves a scope's checkpoint inside the caller's transaction (the records writer's position goes with its writes). */
	saveScope(db: Database, c: AgendaScope): void;
}) {
	/** The records writer's pass of a scope: at once when none runs, else right after the one that does. */
	const records = (c: AgendaScope) =>
		scheduleRecords({
			deps: ctx.deps,
			c,
			now: ctx.now,
			changed: ctx.changed,
			track: ctx.track,
			save: ctx.saveScope,
		});
	function make(
		id: string,
		previous?: AgencyRecord,
		options?: { deferNoteDocuments?: boolean },
	) {
		const c = createAgendaScope({
			deps: ctx.deps,
			id,
			epoch:
				previous?.epoch ??
				ctx.deps.store.read((db) => ctx.deps.state!.epochInTransaction(db, id)),
			...(previous ? { previous } : {}),
			visible: () => ctx.visible(id),
			now: ctx.now,
			text: (messageId) => readUserMessageText(ctx.deps, messageId),
			kick: ctx.kick,
		});
		// The scope joins a conversation that may be under way (a restart is not a new one for the user).
		recallConversation(ctx.deps, c, ctx.now());
		ctx.convs.set(id, c);
		if (previous) {
			ctx.persisted.set(id, c.revision);
			ctx.recovering.add(id);
			// The notes a restart brought back are kept as documents too (one made before is not made again).
			if (!options?.deferNoteDocuments && c.notes.length)
				void ctx.track(
					restoreNoteDocuments(
						ctx.deps,
						c.notes.map((note) => ({ scope: c, note })),
					),
				);
			records(c);
		}
		return c;
	}
	function conv(id: string) {
		const current = ctx.convs.get(id);
		if (current) return current;
		const record = ctx.deps.store.read((db) =>
			ctx.deps
				.state!.recordsInTransaction(db)
				.find((r) => r.conversationId === id),
		);
		if (record && !isAgendaSnapshot(record.snapshot))
			throw new Error("agency_runtime_not_recovered");
		return make(id, record);
	}
	return { make, conv, records };
}

export async function recoverAgendaRecords(
	deps: AgencyHostDeps,
	goalAgenda: GoalAgenda | undefined,
	hostDigest: string,
) {
	if (!deps.state) return;
	// Nothing to prepare while no goal is registered: the goal host opens with the first reply that may register one.
	if (goalAgenda && goalAgenda.registered() > 0) await goalAgenda.init();
	await deps.store.write((db) => {
		deps.state!.quarantineLegacyInTransaction(db);
		deps.state!.recoverForgottenInTransaction(db);
		if (!deps.curiosity && deps.settings.inTransaction(db).agency.initiative)
			retireInactiveChecks(db, deps.cancelDiscoveryNote);
	});
	await recoverNoteSearch(deps);
	await deps.store.write((db) => {
		for (const r of deps.state!.recordsInTransaction(db)) {
			const agenda = isAgendaSnapshot(r.snapshot);
			if (agenda && r.settingsDigest === hostDigest) continue;
			// A change of the agency's settings is no reason to lose what the user asked toolchains for: their requests
			// (items, tickets, running works) stay in the record under the new digest.
			if (
				agenda &&
				deps.state!.carryAssignmentsInTransaction(
					db,
					r.conversationId,
					hostDigest,
				)
			)
				continue;
			// What the agency remembers goes; where reading the conversation stopped stays.
			keepPosition(deps, r.conversationId, positionOf(r));
			deps.state!.revokeInTransaction(db, r.conversationId);
		}
	});
}

export function drainConversationOutbox(ctx: {
	deps: AgencyHostDeps;
	state: AgendaHostState;
	now(): number;
	hearing: ReturnType<typeof createAgendaHearing>;
	goalAgenda: GoalAgenda | undefined;
	prepareDisplay: PrepareDisplay;
	conv(id: string): AgendaScope;
	forgetRefs(scope: AgendaScope, refs: readonly string[]): void;
	track<T>(p: Promise<T>): Promise<T>;
	schedule(): void;
	setTimer(fn: () => void, ms: number): unknown;
	clearTimer(id: unknown): void;
	records(scope: AgendaScope): void;
	/** The user's words are a sign they are there (at the time they were written). */
	signed?(at: number): void;
}) {
	for (;;) {
		const events = ctx.deps.store.read((db) =>
			ctx.deps.conversation.changesInTransaction(db, ctx.state.cursor, 200),
		);
		for (const event of events) {
			if (
				event.namespace === "conversation" &&
				event.sourceKind === "message"
			) {
				const c = ctx.conv(event.conversationId);
				feedAgenda({
					deps: ctx.deps,
					c,
					event,
					at: ctx.now(),
					hearing: ctx.hearing,
					forget: (scope, refs) => ctx.forgetRefs(scope, refs),
					exchanged: (scope) => ctx.records(scope),
					linked: (scope, messageId, workRefs) =>
						void ctx.track(
							ctx.deps.store
								.write((db) =>
									ctx.deps.state?.linkFindingsInTransaction(
										db,
										scope.id,
										messageId,
										workRefs,
									),
								)
								.catch((error) => logChipLinkFailure(scope.id, error)),
						),
					show: (scope, noteIds, runId) => {
						for (const id of noteIds) {
							const note =
								scope.notes.find((n) => n.id === id) ??
								ctx.goalAgenda?.noteForDisplay(id);
							if (note)
								void ctx.track(
									ctx
										.prepareDisplay(scope, note, runId)
										.then((publish) => ctx.deps.store.write(publish))
										.catch((error) => logNoteDisplayFailure(scope.id, error)),
								);
						}
					},
				});
				if (event.speaker === "user") {
					ctx.goalAgenda?.changed();
					if (ctx.state.goalStep?.scope === c)
						ctx.state.goalStep.controller.abort();
					if (!ctx.state.display || ctx.state.display.until <= ctx.now())
						ctx.state.activeId = c.id;
					ctx.signed?.(Date.parse(event.occurredAt));
				}
			}
			ctx.state.cursor = event.seq;
		}
		if (events.length < 200) break;
	}
}

export async function runGoalStepIfDue(
	ctx: {
		state: AgendaHostState;
		goalAgenda: GoalAgenda | undefined;
		on(): boolean;
		busy(c: AgendaScope): boolean;
		now(): number;
	},
	c: AgendaScope,
) {
	const at = ctx.goalAgenda?.nextAt();
	if (
		!ctx.goalAgenda ||
		ctx.state.goalStep ||
		c.stepping ||
		c.id !== ctx.state.activeId ||
		!ctx.on() ||
		ctx.busy(c) ||
		at == null ||
		at > ctx.now()
	)
		return;
	const controller = new AbortController();
	ctx.state.goalStep = { scope: c, controller };
	try {
		await ctx.goalAgenda.tick(controller.signal);
	} catch (error) {
		c.backoffUntil = ctx.now() + 10_000;
		log.warn("agency.goal_step_failed", {
			reason: toErrorCode(error, "goal_step_failed"),
		});
	} finally {
		ctx.state.goalStep = null;
	}
}

/** Optional and ephemeral. All durable evidence stays with the graph owner.
 * Absence of a source or withdrawal also invalidates a prepared utterance. */
function syncFinding(deps: AgencyHostDeps, c: AgendaScope, at: number) {
	const owner = deps.curiosity;
	if (!owner?.findingInTransaction) return;
	const next = deps.store.readSnapshot((db) =>
		owner.findingInTransaction!(db, c.id),
	);
	if (c.finding?.version === next?.version) return;
	if (c.finding) {
		c.agent.forget([c.finding.itemId]);
		delete c.finding;
	}
	if (!next?.refs.length) return;
	const itemId = c.agent.offerFinding(next.refs, at);
	if (itemId) c.finding = { itemId, version: next.version };
}

export function armAgendaScope(
	ctx: {
		state: AgendaHostState;
		cycleHost: Parameters<typeof mayStep>[0];
		busy(c: AgendaScope): boolean;
		goalAgenda: GoalAgenda | undefined;
		now(): number;
		setTimer(fn: () => void, ms: number): unknown;
		clearTimer(id: unknown): void;
		kick(c: AgendaScope): void;
	},
	c: AgendaScope,
) {
	if (c.timer !== undefined) ctx.clearTimer(c.timer);
	c.timer = undefined;
	if (ctx.state.closed) return;
	const now = ctx.now();
	if (c.id !== ctx.state.activeId) cancelThinking(c);
	if (c.stepping) return;
	const { deps } = ctx.cycleHost;
	const control = controlFor(deps, c.id, now);
	if (
		control.all ||
		(c.thinking.note && (c.agent.view().quiet.allUntil ?? 0) > now)
	)
		cancelThinking(c);
	const kick = () => {
		c.timer = undefined;
		ctx.kick(c);
	};
	if (control.nextAt !== null) {
		c.timer = ctx.setTimer(
			kick,
			Math.min(2147483647, Math.max(0, control.nextAt - ctx.now())),
		);
	}
	if (control.all || !mayStep(ctx.cycleHost, c)) return;
	const isBusy = ctx.busy(c);
	const goalAt =
		!isBusy && !ctx.state.goalStep && ctx.state.activeId === c.id
			? ctx.goalAgenda?.nextAt()
			: null;
	if (!isBusy && ctx.state.activeId === c.id) syncFinding(deps, c, ctx.now());
	// The agent's next time as the next step will see it: off screen a due plan is no reason to step.
	const next = isBusy
		? ctx.now()
		: Math.min(
				c.agent.nextAt(
					now,
					planningClock(c, now, {
						busy: false,
						speechStopped: control.speech,
						requestsOnly: control.experience,
						promisedOnly:
							control.experience ||
							stepsPromisedOnly(c, ctx.state.activeId, () =>
								deps.store.read((db) => workObservation(deps, db, c)),
							),
					}),
				) ?? Infinity,
				goalAt ?? Infinity,
			);
	if (!Number.isFinite(next)) return;
	const at = Math.max(next, c.backoffUntil);
	if (control.nextAt !== null && at >= control.nextAt) return;
	if (c.timer !== undefined) ctx.clearTimer(c.timer);
	c.timer = ctx.setTimer(kick, Math.max(0, at - ctx.now()));
}

export function createAgendaPumpScheduler(ctx: {
	deps: AgencyHostDeps;
	state: AgendaHostState;
	convs: Map<string, AgendaScope>;
	persisted: Map<string, number>;
	recovering: Set<string>;
	on(): boolean;
	now(): number;
	refresh(c: AgendaScope, pass?: LookPass): Promise<void>;
	invalidate(c: AgendaScope): void;
	feedEvents(): void;
	collect(): Promise<void>;
	syncBusy(): void;
	dispose(c: AgendaScope): void;
	save(opts: { refreshed: boolean }): Promise<unknown>;
	/** When the first validity end of what a scope cites comes (Infinity: none): a pump looks at its sources then. */
	nextValidityEnd(): number;
	track<T>(p: Promise<T>): Promise<T>;
}) {
	let pumping: Promise<void> | null = null;
	let requested = false;
	/** What the database held for the scopes when the last pump began (see `commitDue`); null: not known. */
	let observed: string | null = null;
	type GoalWorkView = ReturnType<
		NonNullable<AgencyHostDeps["goalWork"]>["viewsInTransaction"]
	>[number];
	/** Group registered goal views by conversation once per read so every commit does not re-parse settings per conversation. */
	const goalViewsByConversation = (db: Database) => {
		const grouped = new Map<string, GoalWorkView[]>();
		for (const view of ctx.deps.goalWork?.viewsInTransaction(db) ?? []) {
			const list = grouped.get(view.conversationId);
			if (list) list.push(view);
			else grouped.set(view.conversationId, [view]);
		}
		return grouped;
	};
	/** What the conversation's registered goals show (their progress, question and report): a change is news to it. */
	const goalSignature = (views: readonly GoalWorkView[]) =>
		JSON.stringify(
			views.map((view) => [
				view.goalId,
				view.revision,
				view.progress,
				view.question?.ref ?? null,
				view.report?.id ?? null,
			]),
		);
	/**
	 * What the database holds of every scope that a pump acts on, in one read whatever the number of scopes: its epoch,
	 * whether it is busy or paused, its assignments' status (read only for a scope that holds one) and its goals.
	 * `versions` receives each scope's assignments version.
	 */
	const dbSignature = (
		db: Database,
		memory: string,
		versions?: Map<AgendaScope, string>,
	) => {
		if (!ctx.convs.size) return "";
		const epochs = ctx.deps.state!.epochsInTransaction(db);
		const running = ctx.deps.busyConversations(db);
		const paused = ctx.deps.pausedConversations?.(db) ?? new Set<string>();
		const goalViews = goalViewsByConversation(db);
		const versionOf = workVersionReader(ctx.deps, db, ctx.convs);
		return JSON.stringify([
			initiativeGeneration(db),
			ctx.deps.curiosity?.sharingRevision?.(db),
			memory,
			[...ctx.convs.values()].map((c) => {
				const work = versionOf(c);
				versions?.set(c, work);
				return [
					c.id,
					epochs.get(c.id) ?? 0,
					running.has(c.id),
					paused.has(c.id),
					work,
					goalSignature(goalViews.get(c.id) ?? []),
				];
			}),
		]);
	};
	/** A goal question the goals' own quiet holds back is taken up when that quiet ends, with no commit to wake it. */
	let quietTimer: ReturnType<typeof setTimeout> | undefined;
	const armGoalQuiet = () => {
		const work = ctx.deps.goalWork;
		if (!work) return;
		let until: number | null;
		try {
			until = ctx.deps.store.read((db) => work.heldUntilInTransaction(db));
		} catch {
			return;
		}
		if (quietTimer) clearTimeout(quietTimer);
		quietTimer = undefined;
		if (until === null) return;
		quietTimer = setTimeout(
			() => {
				quietTimer = undefined;
				schedule();
			},
			Math.max(1_000, until - ctx.now()),
		);
		(quietTimer as { unref?: () => void }).unref?.();
	};
	/** A pump when the first validity end of what the scopes cite comes (no commit tells of time passing). */
	let expiryTimer: ReturnType<typeof setTimeout> | undefined;
	const armExpiry = () => {
		if (expiryTimer) clearTimeout(expiryTimer);
		expiryTimer = undefined;
		const at = ctx.nextValidityEnd();
		if (!Number.isFinite(at)) return;
		expiryTimer = setTimeout(
			() => {
				expiryTimer = undefined;
				schedule();
			},
			Math.min(Math.max(1_000, at - ctx.now()), 2 ** 31 - 1),
		);
		(expiryTimer as { unref?: () => void }).unref?.();
	};
	/**
	 * Whether a commit the host did not make itself may change what a pump does. A pump acts on: the outbox past the
	 * cursor, the results of the work ledger, a conversation whose epoch moved (a forget or a revoke), a
	 * conversation that is, or stopped being, busy or paused (the step waits for that), the scopes recovered after a
	 * restart, and what it owes the checkpoint. Everything else (inference attempts, usage, queue polling) is no
	 * reason to run the whole of it. One read answers it, whatever the number of scopes.
	 */
	function commitDue() {
		if (ctx.recovering.size) return true;
		if (
			!pumping &&
			(ctx.state.cursor !== ctx.state.savedCursor ||
				[...ctx.convs.values()].some(
					(c) => ctx.persisted.get(c.id) !== c.revision,
				))
		)
			return true;
		try {
			return ctx.deps.store.readSnapshot((db) => {
				if (
					ctx.deps.conversation.outboxHeadInTransaction(db) >
						ctx.state.cursor ||
					ctx.deps.state!.resultsInTransaction(db).length > 0
				)
					return true;
				if (!ctx.convs.size) return false;
				return observed !== dbSignature(db, memoryGeneration(ctx.deps, db));
			});
		} catch {
			// A read that fails says nothing: the pump itself reports what is wrong.
			return true;
		}
	}
	const pump = () => {
		try {
			const versions = new Map<AgendaScope, string>();
			const { signature, updatedMemory } = ctx.deps.store.readSnapshot((db) => {
				const memory = memoryGeneration(ctx.deps, db);
				const active = ctx.state.activeId
					? ctx.convs.get(ctx.state.activeId)
					: undefined;
				return {
					signature: dbSignature(db, memory, versions),
					updatedMemory: active
						? changedPlanMemory(ctx.deps, db, active, memory, ctx.now())
						: null,
				};
			});
			observed = signature;
			const memoryChanged = updatedMemory && notifyPlanMemory(updatedMemory);
			for (const [c, version] of versions) {
				if (
					c === memoryChanged ||
					(c.workVersion !== undefined && c.workVersion !== version)
				) {
					// Let the normal change notification handle the decision once.
					delete c.follow.pending;
					c.agent.infoChanged(ctx.now());
				}
				c.workVersion = version;
			}
		} catch {
			observed = null;
		}
		return pumpAgendaHost({
			deps: ctx.deps,
			convs: ctx.convs,
			persisted: ctx.persisted,
			recovering: ctx.recovering,
			on: ctx.on,
			now: ctx.now,
			refresh: ctx.refresh,
			invalidate: ctx.invalidate,
			feedEvents: ctx.feedEvents,
			collect: ctx.collect,
			syncBusy: ctx.syncBusy,
			dispose: ctx.dispose,
			async save() {
				if (
					ctx.state.cursor !== ctx.state.savedCursor ||
					[...ctx.convs.values()].some(
						(c) => ctx.persisted.get(c.id) !== c.revision,
					)
				)
					await ctx.save({ refreshed: true });
			},
		});
	};
	function schedule() {
		requested = true;
		if (pumping || !ctx.on()) return;
		pumping = ctx.track(
			(async () => {
				while (requested && ctx.on()) {
					requested = false;
					await pump();
				}
			})()
				.catch((error) =>
					log.warn("agency.feed_failed", {
						reason: toErrorCode(error, "feed_failed"),
					}),
				)
				.finally(() => {
					pumping = null;
					if (requested && ctx.on()) schedule();
					else if (ctx.on()) {
						armGoalQuiet();
						armExpiry();
					}
				}),
		);
	}
	return {
		schedule,
		/** The commit listener: a pump only when the commit may matter to it. */
		onCommit() {
			if (commitDue()) schedule();
		},
		/** The host closes: the timers that would wake a pump go. */
		stop() {
			clearTimeout(quietTimer);
			clearTimeout(expiryTimer);
			quietTimer = expiryTimer = undefined;
		},
	};
}

export function startAgendaHost(ctx: {
	deps: AgencyHostDeps;
	state: AgendaHostState;
	make(
		id: string,
		previous?: AgencyRecord,
		options?: { deferNoteDocuments?: boolean },
	): AgendaScope;
	stoppers: Array<() => void>;
	schedule(): void;
	/** A database commit: schedules a pump when it may matter (see `createAgendaPumpScheduler`). */
	onCommit(): void;
	syncBusy(): void;
	track<T>(p: Promise<T>): Promise<T>;
	presence: ReturnType<typeof createAgendaPresence>;
}) {
	if (ctx.state.started || ctx.state.closed) return;
	ctx.state.started = true;
	if (!ctx.deps.state) return;
	// A start goes on from the kept last sign: it is no return.
	ctx.presence.load();
	const presence = ctx.presence;
	const now = ctx.deps.nowMs ?? Date.now;
	if (ctx.deps.inference.onScreenGesture)
		ctx.stoppers.push(
			ctx.deps.inference.onScreenGesture((at) => presence.sign(at, "screen")),
		);
	if (ctx.deps.onVoiceInput)
		ctx.stoppers.push(
			ctx.deps.onVoiceInput(() => presence.sign(now(), "voice")),
		);
	const feed = ctx.deps.store.read((db) =>
		ctx.deps.state!.feedInTransaction(db),
	);
	ctx.state.cursor =
		feed?.cursor ??
		ctx.deps.store.read((db) =>
			ctx.deps.conversation.outboxHeadInTransaction(db),
		);
	ctx.state.savedCursor = ctx.state.cursor;
	ctx.state.activeId = feed?.activeId ?? null;
	const restoredNotes: Array<{
		scope: AgendaScope;
		note: AgendaScope["notes"][number];
	}> = [];
	for (const r of ctx.deps.store.read((db) =>
		ctx.deps.state!.recordsInTransaction(db),
	))
		if (isAgendaSnapshot(r.snapshot)) {
			const c = ctx.make(r.conversationId, r, { deferNoteDocuments: true });
			for (const note of c.notes) restoredNotes.push({ scope: c, note });
		}
	if (restoredNotes.length)
		void ctx.track(restoreNoteDocuments(ctx.deps, restoredNotes));
	ctx.stoppers.push(ctx.deps.store.onCommit(ctx.onCommit));
	if (ctx.deps.inference.onActivity)
		ctx.stoppers.push(ctx.deps.inference.onActivity(ctx.syncBusy));
	ctx.schedule();
}

export async function closeAgendaHost(ctx: {
	deps: AgencyHostDeps;
	state: AgendaHostState;
	stoppers: Array<() => void>;
	activity: ReturnType<typeof createAgencyActivity>;
	idleWaiters: Set<() => void>;
	convs: Map<string, AgendaScope>;
	hearing: ReturnType<typeof createAgendaHearing>;
	now(): number;
	invalidate(c: AgendaScope): void;
	dispose(c: AgendaScope): void;
	inflight: Set<Promise<unknown>>;
	goalAgenda: GoalAgenda | undefined;
	save(): Promise<unknown>;
}) {
	if (ctx.state.closed) return;
	ctx.state.closed = true;
	ctx.state.goalStep?.controller.abort();
	for (const stop of ctx.stoppers.splice(0)) stop();
	ctx.activity.close();
	for (const look of ctx.idleWaiters) look();
	for (const c of ctx.convs.values()) {
		// What was being read is said: the checkpoint does not owe it again.
		ctx.hearing.flush(c, ctx.now());
		ctx.invalidate(c);
		ctx.dispose(c);
	}
	await Promise.allSettled(ctx.inflight);
	await ctx.goalAgenda?.close();
	if (ctx.deps.state && ctx.deps.memory.referenceInputs) await ctx.save();
}

export async function attendAgendaScope<T>(
	ctx: {
		state: AgendaHostState;
		on(): boolean;
		activity: ReturnType<typeof createAgencyActivity>;
		conv(id: string): AgendaScope;
		now(): number;
		syncBusy(): void;
		save(): Promise<unknown>;
		status(id: string): T;
	},
	id: string,
	report?: AgencyActivity,
) {
	if (!ctx.on()) throw new Error("agency_unavailable");
	if (
		report &&
		(!ctx.activity.update(id, report) || !report.visible || report.leaving)
	)
		return ctx.status(id);
	const entering = ctx.state.activeId !== id;
	const c = ctx.conv(id);
	ctx.state.activeId = id;
	ctx.state.display = { id, until: ctx.now() + 45_000 };
	if (entering) c.revision++;
	ctx.syncBusy();
	if (entering) await ctx.save();
	return ctx.status(id);
}

/** What the agent of a conversation holds now, for a look from outside (null: it has no scope). */
export function inspectScope(
	c: AgendaScope | undefined,
	now: () => number,
	status: (id: string) => { idle: unknown },
) {
	return c
		? {
				snapshot: agendaEnvelope(c, now()),
				generation: c.generation,
				idle: status(c.id).idle,
			}
		: null;
}

/** Waits until the user is free again (false: the scope or the host is gone). The user's words end the wait early. */
export function waitForIdle(
	ctx: {
		state: AgendaHostState;
		convs: Map<string, AgendaScope>;
		on(): boolean;
		busy(c: AgendaScope): boolean;
		idleWaiters: Set<() => void>;
	},
	c: AgendaScope,
) {
	// The user's words (or a forget) make the held line stale: the wait ends, and the retry drops it.
	const generation = c.generation;
	return new Promise<boolean>((resolve) => {
		const look = () => {
			const gone = ctx.state.closed || ctx.convs.get(c.id) !== c || !ctx.on();
			if (!gone && c.generation === generation && ctx.busy(c)) return;
			ctx.idleWaiters.delete(look);
			resolve(!gone);
		};
		ctx.idleWaiters.add(look);
		look();
	});
}
