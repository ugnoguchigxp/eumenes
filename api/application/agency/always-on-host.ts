import { controlFor } from "./initiative-control";
import { bindLogContext } from "../../infrastructure/logger";
import type { Database } from "bun:sqlite";
import type {
	AgencyActivity,
	AgencyThought,
} from "../../domains/dialogue/contracts/agency-status";
import { createAgendaCheckpoints } from "./always-on-checkpoint";
import { collectAgendaResults, runAgendaStep } from "./always-on-cycle";
import { prepareNoteDisplay } from "./always-on-flow";
import { createAgendaPorts } from "./always-on-ports";
import { createAgendaPresence } from "./always-on-presence";
import { curiosityConversations } from "./curiosity-input";
import { createAgendaAttention } from "./always-on-busy";
import { createTargetQueue } from "./always-on-target";
import {
	type AgendaHostState,
	armAgendaScope,
	waitForIdle,
	attendAgendaScope,
	closeAgendaHost,
	createAgendaPumpScheduler,
	createAgendaScopeStore,
	disposeAgendaScope,
	inspectScope,
	drainConversationOutbox,
	invalidateAgendaScope,
	recoverAgendaRecords,
	runGoalStepIfDue,
	startAgendaHost,
	syncAgendaBusy,
} from "./always-on-runtime";
import { type AgendaScope, agendaReady } from "./always-on-scope";
import { agendaSettingsKey, agendaRecordKey } from "./always-on-settings";
import { createGoalAgenda } from "./goal-agenda";
import type { AgencyHostDeps } from "./host-types";
import { configureNoteSearch } from "./note-provenance";
import { think } from "./always-on-thoughts";

/**
 * The always-on runtime: the agenda agent (eumenes-agency/agenda) of each conversation, and what Eumenes runs around
 * it. Host orchestration only: the agent keeps the list of things to do and decides when and which; the host feeds it
 * the conversation, hands its tickets to the toolchains and the speech path, and saves what it owes across a restart.
 */
/** The host's clock and timers: the deps' own (tests), else the real ones. */
function hostTimers(deps: AgencyHostDeps) {
	return {
		now: deps.nowMs ?? Date.now,
		setTimer:
			deps.setTimer ??
			((fn: () => void, ms: number): unknown => setTimeout(fn, ms)),
		clearTimer:
			deps.clearTimer ??
			((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>)),
	};
}

function createRuntimeState() {
	const convs = new Map<string, AgendaScope>();
	const persisted = new Map<string, number>();
	const recovering = new Set<string>();
	const stoppers: Array<() => void> = [];
	const inflight = new Set<Promise<unknown>>();
	const state: AgendaHostState = {
		started: false,
		closed: false,
		cursor: 0,
		savedCursor: -1,
		activeId: null,
		goalStep: null,
		display: null,
	};
	const track = <T>(p: Promise<T>): Promise<T> => {
		inflight.add(p);
		void p.finally(() => inflight.delete(p)).catch(() => {});
		return p;
	};
	return { convs, persisted, recovering, stoppers, inflight, state, track };
}

function connectCuriosity(
	runtime: ReturnType<typeof createRuntimeState>,
	deps: AgencyHostDeps,
	on: () => boolean,
	watch: Pick<ReturnType<typeof createAgendaAttention>, "busy" | "paused">,
) {
	const curiosity = deps.curiosity;
	if (!curiosity) return;
	const now = deps.nowMs ?? Date.now;
	const { state, convs, recovering, stoppers, track } = runtime;
	const { busy, paused } = watch;
	const attention = () => {
		if (
			!on() ||
			recovering.size ||
			state.goalStep ||
			deps.inference.foregroundBusy()
		)
			return "unknown" as const;
		if ([...convs.values()].some((c) => c.stepping || c.reply))
			return "foreground" as const;
		const goalWaiting = curiosity.goalWaitingInTransaction;
		return curiosityConversations(convs.values(), {
			busy,
			paused,
			...(goalWaiting && {
				goalWaiting: (goal) => deps.store.read((db) => goalWaiting(db, goal)),
			}),
		});
	};
	const inquiry = curiosity.connect(attention, (ids, kind, text) => {
		if (!on()) return;
		for (const id of ids) {
			const c = convs.get(id);
			if (c) think(c, now(), kind, text);
		}
	});
	let waiting = false;
	let scheduled: ReturnType<typeof setImmediate> | undefined;
	const explore = () => {
		if (!on() || scheduled) return;
		// Commit listeners also run during settings saves. Leave material reads to the next turn.
		scheduled = setImmediate(() => {
			scheduled = undefined;
			if (!on()) return;
			waiting = attention() !== "clear";
			if (waiting) inquiry.interrupt();
			else void track(inquiry.step().catch(() => {}));
		});
	};
	stoppers.push(() => {
		if (scheduled) clearImmediate(scheduled);
		inquiry.close();
	});
	return {
		afterStep(c: AgendaScope) {
			if (
				state.activeId === c.id &&
				convs.get(c.id) === c &&
				!controlFor(deps, c.id, now()).experience
			)
				explore();
		},
		sync() {
			if (attention() !== "clear") {
				waiting = true;
				inquiry.interrupt();
			} else if (waiting) explore();
		},
		start() {
			if (on()) {
				stoppers.push(inquiry.subscribe(explore));
				explore();
			}
		},
	};
}

function hasPendingAssignment(c: AgendaScope) {
	return (
		c.assignments.size > 0 &&
		c.agent
			.view()
			.items.some(
				(item) =>
					c.assignments.has(item.id) &&
					(item.status === "open" || item.status === "doing"),
			)
	);
}
export function createAlwaysOnHost(deps: AgencyHostDeps) {
	configureNoteSearch(deps);
	const { now, setTimer, clearTimer } = hostTimers(deps);
	const runtime = createRuntimeState();
	const { convs, persisted, recovering, stoppers, inflight, state, track } =
		runtime;
	const digest = () => agendaSettingsKey(deps.settings.get());
	const hostDigest = agendaRecordKey(deps.settings.get());
	const { activity, hearing, busy, paused } = createAgendaAttention({
		deps,
		now,
		setTimer,
		clearTimer,
		wake: () => syncBusy(),
	});
	/** Steps that hold a line until the user is free again. */
	const idleWaiters = new Set<() => void>();
	const on = () => state.started && !state.closed && agendaReady(deps);
	const goalAgenda = createGoalAgenda({
		deps,
		now,
		active: () =>
			on() && state.activeId ? convs.get(state.activeId) : undefined,
		scope: (id) => convs.get(id),
		idle: (c) => !recovering.has(c.id) && !busy(c) && !paused(c),
	});
	const prepareDisplay = prepareNoteDisplay.bind(null, deps, {
		now,
		setTimer,
		clearTimer,
		goalNoteInTransaction: goalAgenda?.displayNoteInTransaction,
	});
	const inquiry = connectCuriosity(runtime, deps, on, { busy, paused });
	const { make, conv, records } = createAgendaScopeStore({
		visible: activity.visible,
		deps,
		convs,
		persisted,
		recovering,
		now,
		track,
		changed: () => schedule(),
		saveScope: (db, c) => saveScopeInTransaction(db, c),
		kick: (scope) => {
			void kickScope(scope);
		},
	});
	const cycleHost = () => ({
		deps,
		convs,
		on,
		now,
		busy,
		paused,
		digest,
		save: () => save(),
		active: () => state.activeId,
		lastSign: () => presence.last(),
		refresh: (c: AgendaScope) => refresh(c),
		hearing,
		idle,
	});
	const idle = (c: AgendaScope) =>
		waitForIdle({ state, convs, on, busy, idleWaiters }, c);
	const arm = (c: AgendaScope) =>
		armAgendaScope(
			{
				state,
				cycleHost: cycleHost(),
				busy,
				goalAgenda,
				now,
				setTimer,
				clearTimer,
				kick: (scope) => {
					void kickScope(scope);
				},
			},
			c,
		);
	/** A timer may be armed from any request. Charge background calls to the host, never to that voice or text run. */
	const kickScope = bindLogContext((c: AgendaScope) => {
		return track(
			runAgendaStep(cycleHost(), c)
				.then(() =>
					controlFor(deps, c.id, now()).all
						? undefined
						: runGoalStepIfDue({ state, goalAgenda, on, busy, now }, c),
				)
				.then(() => inquiry?.afterStep(c))
				.finally(() => {
					if (convs.get(c.id) === c) arm(c);
				}),
		);
	});
	/** The scope of a conversation the agenda serves now (made when it has none). */
	const serving = (id: string) => {
		if (!on()) return undefined;
		try {
			return conv(id);
		} catch {
			return undefined;
		}
	};
	const targets = createTargetQueue({
		deps,
		scope: serving,
		now,
		forget: (c, refs) => forgetRefs(c, refs),
		track,
	});
	const syncBusy = () => {
		targets.drain();
		inquiry?.sync();
		syncAgendaBusy({
			state,
			convs,
			recovering,
			hearing,
			idleWaiters,
			on,
			busy,
			arm,
			schedule,
			records,
			foreground: () => deps.inference.foregroundBusy(),
		});
	};
	const dispose = (c: AgendaScope) =>
		disposeAgendaScope(hearing, clearTimer, c);
	const invalidate = (c: AgendaScope) =>
		invalidateAgendaScope(state, idleWaiters, c);
	const {
		save,
		nextValidityEnd,
		saveInTransaction,
		saveScopeInTransaction,
		refresh,
		forgetInTransaction,
		forgetRefs,
		excludeRefs,
	} = createAgendaCheckpoints({
		deps,
		convs,
		now,
		hostDigest,
		invalidate,
		persisted,
		feed: () => ({ cursor: state.cursor, activeId: state.activeId }),
		saved(rows, value) {
			for (const row of rows) persisted.set(row.id, row.revision);
			state.savedCursor = value;
		},
	});
	/** The user's signs: a return after a while brings the welcome back of the agent in charge. */
	const presence = createAgendaPresence({
		deps,
		now,
		active: () =>
			on() && state.activeId ? convs.get(state.activeId) : undefined,
		feed: () =>
			state.savedCursor < 0
				? null
				: { cursor: state.savedCursor, activeId: state.activeId },
		kick: (c) => {
			schedule();
			void kickScope(c);
		},
		track,
	});
	/** The outbox up to its head, into the agents. Synchronous: the cursor and the agents move together. */
	const feedEvents = () =>
		drainConversationOutbox({
			deps,
			state,
			now,
			hearing,
			goalAgenda,
			prepareDisplay,
			conv,
			forgetRefs,
			track,
			schedule,
			setTimer,
			clearTimer,
			records,
			signed: (at) => presence.sign(at, "words"),
		});
	const collect = () =>
		collectAgendaResults({
			deps,
			convs,
			now,
			conv,
			saveInTransaction,
			collected() {
				for (const c of convs.values()) persisted.set(c.id, c.revision);
				state.savedCursor = state.cursor;
			},
		});
	const { schedule, onCommit, stop } = createAgendaPumpScheduler({
		deps,
		state,
		convs,
		persisted,
		recovering,
		on,
		now,
		refresh,
		invalidate,
		feedEvents,
		collect,
		syncBusy,
		dispose,
		save,
		nextValidityEnd,
		track,
	});
	stoppers.push(stop);
	const { dialoguePort, conversationAgent, status } = createAgendaPorts({
		deps,
		convs,
		prepareDisplay,
		goalAgenda,
		serving: (id) => serving(id) ?? null,
		active: () => state.activeId,
		display: () => state.display,
		now,
		catchUp: () => {
			if (on()) feedEvents();
		},
		heard: (c) => hearing.flush(c, now()),
		changed: schedule,
		exclude: excludeRefs,
		save: () => save(),
		saveAssignment: saveScopeInTransaction,
	});
	return {
		recover: () => recoverAgendaRecords(deps, goalAgenda, hostDigest),
		start: () => {
			if (state.started || state.closed) return;
			startAgendaHost({
				deps,
				state,
				make,
				stoppers,
				schedule,
				onCommit,
				syncBusy,
				track,
				presence,
			});
			inquiry?.start();
		},
		close: () =>
			closeAgendaHost({
				deps,
				state,
				stoppers,
				activity,
				idleWaiters,
				convs,
				hearing,
				now,
				invalidate,
				dispose,
				inflight,
				goalAgenda,
				save,
			}),
		dialoguePort,
		conversationAgent,
		/** The resolution of a target named in words (see `always-on-target.ts`); the dialogue domain's port calls it. */
		memoryTargets: targets.port,
		forgetInTransaction,
		planForgetInTransaction: (
			db: Database,
			input: { messageIds: readonly string[]; itemIds: readonly string[] },
		) => deps.state?.planForgetInTransaction(db, input) ?? {},
		hasPendingAssignment: () => [...convs.values()].some(hasPendingAssignment),
		invalidateTopics: schedule,
		attend: (id: string, report?: AgencyActivity) =>
			attendAgendaScope(
				{ state, on, activity, conv, now, syncBusy, save, status },
				id,
				report,
			),
		status,
		thoughts: (id: string): AgencyThought[] => [
			...(convs.get(id)?.thoughts ?? []),
		],
		inspect: (id: string) => inspectScope(convs.get(id), now, status),
	};
}
