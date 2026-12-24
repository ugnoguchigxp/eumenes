import type { Database } from "bun:sqlite";
import type {
	GoalAttempt,
	GoalProgress,
	GoalStore,
} from "eumenes-agency/agenda/runtime";
import { goalAccess, type prepareGoalSnapshot } from "./goal-progress-context";
import { cycleOf, freshGoalCycle, withCycle } from "./goal-deliberation";
import type { GoalProgressPorts } from "./goal-progress";
import { goalHasParkedWork, goalSlotBusy } from "./goal-receipts";
import {
	isLegacyThoughtQuestion,
	progressDigestOf,
	thoughtLimitReached,
} from "./goal-thought-budget";
import { goalTerminal } from "./goal-phase";

export const openJob = (state: string | undefined) =>
	state === "queued" || state === "running" || state === "retry_wait";
export const scheduled = (row: GoalProgress) =>
	!goalTerminal(row) &&
	((row.phase !== "waiting" && row.phase !== "needs_user") ||
		row.dueAtMs !== null);

const awaitingRead = (row: GoalProgress) =>
	row.phase === "waiting" &&
	!row.currentWorkId &&
	row.dueAtMs === null &&
	(row.state.problem === thoughtLimitReached ||
		row.state.problem === "goal_action_hold_configuration");

// A new option resets the thinking limit. It changes neither the inputs
// of the last reservation nor which result the goal has already seen.
function reopenedReadCycle(row: GoalProgress, progressDigest: string) {
	const {
		progressDigest: prior,
		lastWork,
		workInputs,
		consumed,
	} = cycleOf(row);
	if (progressDigest === prior) return;
	return {
		...freshGoalCycle(row),
		progressDigest,
		lastWork,
		workInputs,
		consumed,
	};
}

export function createGoalRecovery(
	ports: GoalProgressPorts,
	ops: {
		observer: ReturnType<
			typeof import("./goal-memory").createGoalMemoryObserver
		>;
		advance(
			db: Database,
			row: GoalProgress,
			next: Parameters<GoalStore["transitionProgressInTransaction"]>[4],
		): GoalProgress | null;
		snapshot(
			db: Database,
			row: GoalProgress,
		): ReturnType<typeof prepareGoalSnapshot> | undefined;
		scopeAllowed(db: Database, row: GoalProgress): boolean;
		slotTurn(db: Database, row: GoalProgress): boolean;
		stopped(db: Database, row: GoalProgress): boolean;
		submit(db: Database, row: GoalProgress): void;
		wake(): void;
		now(): number;
		scope: string;
		deferReceipt(db: Database, row: GoalProgress, claimId: string): void;
		pendingParkedReceipt(db: Database, row: GoalProgress): GoalAttempt | null;
		recoverParked(db: Database, row: GoalProgress): void;
		resumeDesignFailure(db: Database, row: GoalProgress): boolean;
	},
) {
	const { store, goals, queue } = ports;
	const {
		advance,
		scopeAllowed,
		slotTurn,
		stopped,
		submit,
		wake,
		now,
		scope,
		deferReceipt,
		pendingParkedReceipt,
		recoverParked,
		resumeDesignFailure,
	} = ops;
	function needsRecovery(db: Database, row: GoalProgress) {
		const active = goals.activeProgressInTransaction(db, goalAccess(row), row);
		const job = row.jobId ? queue.getInTransaction(db, row.jobId) : null;
		const receipt = row.currentWorkId || pendingParkedReceipt(db, row);
		if (!active && !goalTerminal(row)) return true;
		if (!active && !receipt) return openJob(job?.state);
		if (
			row.phase === "needs_user" &&
			row.currentWorkId !== null &&
			!stopped(db, row)
		)
			return false;
		if (
			row.state.problem === goalSlotBusy &&
			!stopped(db, row) &&
			goals.goalWorkSlotOpenInTransaction(db, row.principal) &&
			slotTurn(db, row) &&
			(row.dueAtMs ?? 0) > now()
		)
			return true;
		return (
			(!!receipt ||
				(ports.enabled(db) && scopeAllowed(db, row) && scheduled(row))) &&
			(row.needsEnqueue || !openJob(job?.state)) &&
			queue.hasCapacityInTransaction(db, scope, "background")
		);
	}
	const hasLegacy = (db: Database) =>
		!!ports.legacyAccess &&
		ports.enabled(db) &&
		goals.hasActivatableLegacyGoalsInTransaction(db, ports.legacyAccess);
	function recoverDelivery(db: Database, row: GoalProgress) {
		const source = row.state.sourceRef;
		if (
			!source ||
			row.deliveryConversationId !== null ||
			!scopeAllowed(db, row)
		)
			return;
		const conversation = ports.deliveryConversationOf?.(db, source);
		if (conversation)
			goals.recoverGoalDeliveryInTransaction(
				db,
				goalAccess(row),
				row,
				source,
				conversation,
			);
	}
	function recoverInTransaction(db: Database) {
		if (ops.observer.pending(db)) ops.observer.notifyMemoryInTransaction(db);
		if (ports.legacyAccess && hasLegacy(db))
			for (const adopted of goals.activateLegacyGoalsInTransaction(
				db,
				ports.legacyAccess,
				now(),
				ports.sourceText,
			)) {
				recoverDelivery(db, adopted);
				submit(
					db,
					ports.reconcileConfiguration?.(db, adopted) ??
						ports.legacyReadPolicy?.(db, adopted) ??
						adopted,
				);
			}
		for (const row of goals.progressRowsInTransaction(db)) {
			if (!needsRecovery(db, row)) continue;
			const access = goalAccess(row);
			if (!goals.activeProgressInTransaction(db, access, row)) {
				const retired = goalTerminal(row)
					? row
					: goals.retireProgressInTransaction(db, access, row, "superseded");
				if (
					retired &&
					!retired.needsEnqueue &&
					(retired.currentWorkId || pendingParkedReceipt(db, retired))
				)
					deferReceipt(db, retired, "");
				else if (retired) submit(db, retired);
				continue;
			}
			if (
				row.state.problem === goalSlotBusy &&
				goals.goalWorkSlotOpenInTransaction(db, row.principal) &&
				slotTurn(db, row)
			)
				advance(db, row, (current) => ({
					phase: current.phase,
					dueAtMs: now(),
					state: current.state,
				}));
			else if (row.needsEnqueue) submit(db, row);
			else
				advance(db, row, (current) => ({
					phase:
						current.phase === "needs_user" && current.currentWorkId
							? "observing"
							: current.phase,
					dueAtMs:
						current.dueAtMs ??
						(pendingParkedReceipt(db, current) ? now() : null),
					state: current.state,
				}));
		}
	}
	async function recover() {
		await store.write((db) => {
			for (const row of goals.progressRowsInTransaction(db))
				recoverParked(db, row);
			configurationChangedInTransaction(db);
			recoverInTransaction(db);
		});
		wake();
	}
	function configurationChangedInTransaction(db: Database) {
		for (const row of goals.progressRowsInTransaction(db)) {
			if (!ports.enabled(db) && goalHasParkedWork(db, goals, row)) {
				advance(db, row, (current) => ({
					phase: current.phase,
					state: current.state,
					dueAtMs: now(),
				}));
				continue;
			}
			if (
				scopeAllowed(db, row) &&
				goals.activeProgressInTransaction(db, goalAccess(row), row)
			) {
				recoverDelivery(db, row);
				if (!ports.enabled(db)) continue;
				const configured = ports.reconcileConfiguration?.(db, row) ?? row;
				const changed = configured.progressVersion !== row.progressVersion;
				if (
					(!changed && resumeAvailableRead(db, configured)) ||
					resumeAfterThoughtStop(db, row, configured, changed) ||
					resumeDesignFailure(db, configured)
				)
					continue;
				if (changed) submit(db, configured);
				if (ports.reconcileConfiguration) continue;
			}
			if (
				row.phase !== "waiting" ||
				row.state.problem === thoughtLimitReached ||
				row.state.problem === "goal_action_hold_configuration" ||
				stopped(db, row) ||
				row.state.watch?.producer !== "goal-configuration" ||
				!goals.activeProgressInTransaction(db, goalAccess(row), row) ||
				!scopeAllowed(db, row)
			)
				continue;
			advance(db, row, (current) => ({
				phase: "ready",
				state: { ...current.state, watch: null, problem: null },
			}));
		}
	}
	// Only a newly usable read on an independent criterion reopens an unchanged, indefinitely parked goal.
	function resumeAvailableRead(db: Database, row: GoalProgress) {
		if (
			!awaitingRead(row) ||
			stopped(db, row) ||
			pendingParkedReceipt(db, row) ||
			(row.jobId && openJob(queue.getInTransaction(db, row.jobId)?.state))
		)
			return false;
		const state = ops.snapshot(db, row);
		if (
			!state?.readRevision ||
			!state.capabilities.some((capability) => capability.untried?.length)
		)
			return false;
		const cycle = reopenedReadCycle(
			row,
			progressDigestOf(state.context, state.readRevision),
		);
		if (!cycle) return false;
		return !!advance(db, row, (current) => ({
			phase: "ready",
			dueAtMs: null,
			state: withCycle(
				{ ...current.state, problem: null, next: null, watch: null },
				cycle,
			),
		}));
	}
	function resumeAfterThoughtStop(
		db: Database,
		before: GoalProgress,
		row: GoalProgress,
		changed: boolean,
	) {
		const open = row.state.questions.filter(
			(question) => !question.answeredBy && !question.resolution,
		);
		const legacy = new Set(
			open.filter(isLegacyThoughtQuestion).map(({ ref }) => ref),
		);
		const recoverable =
			before.state.problem === thoughtLimitReached ||
			before.state.problem === "goal_cycle_stage_llm_failed" ||
			before.state.problem === "goal_action_hold_configuration";
		if (!legacy.size && !(changed && recoverable)) return false;
		return (
			advance(db, row, (current) => {
				const preserve =
					current.currentWorkId !== null || current.phase === "verifying";
				return {
					phase: preserve
						? current.phase
						: legacy.size && open.some(({ ref }) => !legacy.has(ref))
							? "needs_user"
							: "ready",
					dueAtMs: preserve ? current.dueAtMs : null,
					state: withCycle(
						{
							...current.state,
							...(!preserve && { problem: null, next: null, watch: null }),
							questions: current.state.questions.map((question) =>
								legacy.has(question.ref)
									? {
											...question,
											resolution: {
												observationRef: question.ref,
												contextId: question.ref,
												progressVersion: current.progressVersion,
												reason: "思考回数の上限を進捗として扱う。",
											},
										}
									: question,
							),
						},
						preserve ? cycleOf(current) : freshGoalCycle(current),
					),
				};
			}) !== null
		);
	}
	const subscription = goalRecoverySubscription(
		ports,
		ops,
		hasLegacy,
		needsRecovery,
		configurationChangedInTransaction,
		resumeAvailableRead,
		recoverInTransaction,
	);
	return {
		recover,
		configurationChangedInTransaction,
		...subscription,
	};
}

/** Commit notifications and expiry deadlines share a single listener lifecycle. */
function goalRecoverySubscription(
	ports: GoalProgressPorts,
	ops: Parameters<typeof createGoalRecovery>[1],
	hasLegacy: (db: Database) => boolean,
	needsRecovery: (db: Database, row: GoalProgress) => boolean,
	configurationChangedInTransaction: (db: Database) => void,
	resumeAvailableRead: (db: Database, row: GoalProgress) => boolean,
	recoverInTransaction: (db: Database) => void,
) {
	const { store, goals } = ports;
	const { now, wake, advance } = ops;
	let unsubscribe: (() => void) | undefined;
	let stopConfiguration: (() => void) | undefined;
	let deadline: ReturnType<typeof setTimeout> | undefined;
	let draining = false;
	const listen = () => {
		if (unsubscribe) return;
		const versions = new Map<string, string>();
		let due = Infinity;
		let recheck = false;
		function arm(at: number) {
			if (at === due) return;
			if (deadline) clearTimeout(deadline);
			deadline = undefined;
			due = at;
			if (!Number.isFinite(at)) return;
			deadline = setTimeout(
				() => {
					deadline = undefined;
					due = Infinity;
					if (unsubscribe) check();
				},
				Math.min(2147483647, Math.max(1, at - now())),
			);
			deadline.unref?.();
		}
		// The next source or stop expiry is an event even on a completely idle server.
		function check() {
			let next = Infinity;
			const pending = store.readSnapshot((db) => {
				const changed: GoalProgress[] = [];
				const active = new Set<string>();
				const rows = goals.progressRowsInTransaction(db);
				const at = now();
				for (const row of rows) {
					if (goalTerminal(row)) continue;
					const parked = awaitingRead(row);
					if (!ports.initiative && !parked) continue;
					const key = JSON.stringify([
						row.principal,
						row.ledgerScope,
						row.goalId,
						row.goalRevision,
					]);
					active.add(key);
					const control = ports.initiative?.(db, row);
					if (control?.nextAt != null && control.nextAt > at)
						next = Math.min(next, control.nextAt);
					// An indefinite hold has no job to wake when the agenda's own stop expires.
					const until = parked
						? goals.goalScopeControlInTransaction(
								db,
								goalAccess(row),
								row.ledgerScope,
							)?.allUntilMs
						: null;
					const paused = until != null && until > at;
					if (paused) next = Math.min(next, until);
					const version = JSON.stringify([control?.version, paused]);
					const old = versions.get(key);
					if (!draining) versions.set(key, version);
					if (old !== undefined && version !== old) changed.push(row);
				}
				for (const k of versions.keys()) if (!active.has(k)) versions.delete(k);
				const memoryAt = ops.observer.nextAt(db);
				if (memoryAt !== null && memoryAt > now())
					next = Math.min(next, memoryAt);
				return changed.length ||
					ops.observer.pending(db) ||
					hasLegacy(db) ||
					rows.some((row) => needsRecovery(db, row))
					? changed
					: null;
			});
			arm(next);
			if (!pending || !unsubscribe) return;
			if (draining) {
				if (pending.length) recheck = true;
				return;
			}
			recheck = false;
			draining = true;
			void store
				.write((db) => {
					for (const r of pending) {
						const current = goals.activeProgressInTransaction(
							db,
							goalAccess(r),
							r,
						);
						if (
							current &&
							ops.scopeAllowed(db, current) &&
							resumeAvailableRead(db, current)
						)
							continue;
						if (current && !current.currentWorkId && scheduled(current))
							advance(db, current, (row) => ({
								phase: row.phase,
								state: row.state,
								dueAtMs: row.dueAtMs,
							}));
					}
					recoverInTransaction(db);
				})
				.then(
					() => {
						draining = false;
						wake();
						if (recheck && unsubscribe) check();
					},
					() => {
						draining = false;
					},
				);
		}
		stopConfiguration = ports.onConfigurationChange?.(() => {
			void store.write(configurationChangedInTransaction).then(wake, () => {});
		});
		unsubscribe = store.onCommit(check);
		check();
	};
	return {
		listen,

		close() {
			unsubscribe?.();
			stopConfiguration?.();
			if (deadline) clearTimeout(deadline);
			deadline = undefined;
			unsubscribe = undefined;
		},
	};
}
