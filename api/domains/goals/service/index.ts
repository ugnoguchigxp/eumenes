import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
	MAX_ADOPTED_GOALS,
	MAX_PROPOSED_GOALS,
	adoptGoalSchema,
	adoptProposalSchema,
	forgetGoalsSchema,
	goalAccessSchema,
	goalStatuses,
	goalTransitionSchema,
	updateGoalSchema,
} from "../contracts";
import type {
	AdoptGoal,
	AdoptProposal,
	ContextGoal,
	ForgetGoalsInput,
	ForgetGoalsResult,
	Goal,
	GoalAccess,
	GoalOp,
	GoalOpResult,
	GoalRef,
	GoalRevision,
	GoalSnapshot,
	GoalSource,
	GoalStatus,
	GoalTransition,
	ProposeGoal,
	StewardGoal,
	UpdateGoal,
} from "../contracts";
import {
	bumpScopeEpoch,
	countGoals,
	deleteGoals,
	excludeGoals,
	forgetClosure,
	getGoal,
	getGoalByOperation,
	goalsOfMessage,
	insertGoal,
	isExcluded,
	listAdoptedByPriority,
	listAdoptedGoals,
	listGoals,
	listProposedGoals,
	messageIdsOfGoals,
	recordGoalLinks,
	replaceGoal,
	scopeEpoch,
	scopesOfGoals,
} from "../repository";
import { applyGoalOps } from "./ops";

function parse<T>(
	schema: { safeParse(v: unknown): { success: boolean; data?: T } },
	value: unknown,
	code: string,
): T {
	const result = schema.safeParse(value);
	if (!result.success) throw new Error(code);
	return result.data as T;
}

function parseAccess(access: GoalAccess): {
	principal: string;
	scopeKeys: string[];
} {
	const parsed = parse<GoalAccess>(
		goalAccessSchema,
		{ principal: access.principal, scopeKeys: [...access.scopeKeys] },
		"invalid_goal_access",
	);
	return {
		principal: parsed.principal,
		scopeKeys: [...new Set(parsed.scopeKeys)].sort(),
	};
}

function ref(goal: Goal): GoalRef {
	return {
		goalId: goal.id,
		scopeKey: goal.scopeKey,
		desiredState: goal.desiredState,
		priority: goal.priority,
		revision: goal.revision,
		source: goal.source,
	};
}

/**
 * One consistent read of the adopted goals of the access principal/scopes.
 * Pass the writer's `db` or a `readSnapshot` db: every query then sees the same
 * committed state. Never fabricates a goal; no adopted goal gives `absent`.
 */
export function goalSnapshot(db: Database, access: GoalAccess): GoalSnapshot {
	const { principal, scopeKeys } = parseAccess(access);
	const goals = listAdoptedGoals(db, principal, scopeKeys).map(ref);
	const scopeEpochs = scopeKeys.map((scopeKey) => ({
		scopeKey,
		epoch: scopeEpoch(db, principal, scopeKey),
	}));
	const digest = createHash("sha256")
		.update(
			JSON.stringify([
				"goal-snapshot/1",
				principal,
				scopeEpochs.map((e) => [e.scopeKey, e.epoch]),
				goals.map((g) => [
					g.goalId,
					g.revision,
					g.scopeKey,
					g.priority,
					g.desiredState,
				]),
			]),
		)
		.digest("hex");
	return {
		principal,
		scopeKeys,
		state: goals.length > 0 ? "present" : "absent",
		goals,
		scopeEpochs,
		revision: scopeEpochs.reduce((sum, e) => sum + e.epoch, 0),
		digest: `sha256:${digest}`,
	};
}

function revisionOf(db: Database, goal: Goal): GoalRevision {
	return {
		goalId: goal.id,
		principal: goal.principal,
		scopeKey: goal.scopeKey,
		status: goal.status,
		revision: goal.revision,
		scopeEpoch: scopeEpoch(db, goal.principal, goal.scopeKey),
	};
}

/**
 * Current revision, status and scope epoch of one goal. A goal outside the
 * access principal/scopes is reported as unknown (null), exactly like a missing
 * one. `access` is required: this is the World-facing export.
 * World compares this with the revision a usage receipt recorded.
 */
export function goalRevisionOf(
	db: Database,
	goalId: string,
	access: GoalAccess,
): GoalRevision | null {
	const goal = getGoal(db, goalId);
	if (!goal) return null;
	const { principal, scopeKeys } = parseAccess(access);
	if (goal.principal !== principal || !scopeKeys.includes(goal.scopeKey))
		return null;
	return revisionOf(db, goal);
}

const operationDigest = (
	status: string,
	value: {
		scopeKey: string;
		desiredState: string;
		priority: number;
		source: GoalSource;
		sourceMessageIds: readonly string[];
		entityIds: readonly string[];
	},
) =>
	createHash("sha256")
		.update(
			JSON.stringify([
				"goal-operation/2",
				status,
				value.scopeKey,
				value.desiredState,
				value.priority,
				[
					value.source.namespace,
					value.source.kind,
					value.source.id,
					value.source.revision ?? null,
					value.source.digest ?? null,
					value.source.representation ?? null,
				],
				[...new Set(value.sourceMessageIds)].sort(),
				[...new Set(value.entityIds)].sort(),
			]),
		)
		.digest("hex");

/** Every goal of the access in the given statuses (all by default), for the steward to review. */
function listGoalsForSteward(
	db: Database,
	access: GoalAccess,
	statuses: readonly GoalStatus[] = goalStatuses,
): StewardGoal[] {
	const own = parseAccess(access);
	return listGoals(db, own.principal, own.scopeKeys, statuses).map((g) => ({
		goalId: g.id,
		scopeKey: g.scopeKey,
		status: g.status,
		priority: g.priority,
		desiredState: g.desiredState,
		revision: g.revision,
		updatedAt: g.updatedAt,
	}));
}

/** Adopted goals for context: priority high first, then most recently revised. */
function adoptedGoalsForContext(
	db: Database,
	access: GoalAccess,
): ContextGoal[] {
	const own = parseAccess(access);
	return listAdoptedByPriority(db, own.principal, own.scopeKeys).map((g) => ({
		goalId: g.id,
		scopeKey: g.scopeKey,
		priority: g.priority,
		desiredState: g.desiredState,
		revision: g.revision,
		updatedAt: g.updatedAt,
	}));
}

/**
 * The goals a forget reaches and the messages their revisions cite. Read-only:
 * the steward calls it first to write the durable intent (block journal) and
 * to block the messages, then deletes in the same transaction.
 */
function resolveGoalForget(
	db: Database,
	input: ForgetGoalsInput,
): ForgetGoalsResult {
	const value = parse(forgetGoalsSchema, input, "invalid_goal_forget_input");
	const goalIds = forgetClosure(db, value.goalIds, value.entityIds);
	return { goalIds, messageIds: messageIdsOfGoals(db, goalIds) };
}

/**
 * The immediate stage of a forget (the redesign, section 9.2): the goals the forget reaches (the named ones and those
 * linked to the entities) leave every listing and take no further operation; the closure delete (`forgetGoals`)
 * removes them. Returns what the closure delete will remove, the same answer as the resolution. Idempotent. The goal
 * epoch of every affected scope moves, so anything built from the goals is invalidated.
 */
function excludeGoalsForForget(
	db: Database,
	input: ForgetGoalsInput,
	at: string,
): ForgetGoalsResult {
	const result = resolveGoalForget(db, input);
	if (result.goalIds.length === 0) return result;
	excludeGoals(db, result.goalIds, at);
	for (const scope of scopesOfGoals(db, result.goalIds))
		bumpScopeEpoch(db, scope.principal, scope.scopeKey);
	return result;
}

/**
 * F8: deletes the named goals and those linked to the given World entities
 * with every revision, history row and provenance row, whatever their status.
 * Idempotent: a repeat finds nothing and returns empty lists. The goal epoch
 * of every affected scope moves, so anything built from goals is invalidated.
 */
function forgetGoals(db: Database, input: ForgetGoalsInput): ForgetGoalsResult {
	const result = resolveGoalForget(db, input);
	if (result.goalIds.length === 0) return result;
	for (const scope of scopesOfGoals(db, result.goalIds))
		bumpScopeEpoch(db, scope.principal, scope.scopeKey);
	deleteGoals(db, result.goalIds);
	return result;
}

export function createGoalsService(
	clock: () => string = () => new Date().toISOString(),
	id: () => string = () => crypto.randomUUID(),
) {
	function assertScope(access: GoalAccess, scopeKey: string) {
		if (!access.scopeKeys.includes(scopeKey))
			throw new Error("goal_scope_forbidden");
	}
	/** Goals of other principals/scopes are indistinguishable from missing ones. */
	function ownGoal(db: Database, access: GoalAccess, goalId: string): Goal {
		const goal = getGoal(db, goalId);
		if (
			!goal ||
			goal.principal !== access.principal ||
			!access.scopeKeys.includes(goal.scopeKey) ||
			// A goal a forget excluded waits for its delete: it takes no operation.
			isExcluded(db, goalId)
		)
			throw new Error("invalid_goal");
		return goal;
	}
	function assertCapacity(db: Database, goal: Goal, status: GoalStatus) {
		const limit = status === "adopted" ? MAX_ADOPTED_GOALS : MAX_PROPOSED_GOALS;
		if (countGoals(db, goal.principal, goal.scopeKey, status) >= limit)
			throw new Error("goal_limit");
	}
	function create(
		db: Database,
		rawAccess: GoalAccess,
		input: unknown,
		status: "adopted" | "proposed",
	): { goal: Goal; replayed: boolean } {
		const access = parseAccess(rawAccess);
		const value = parse(adoptGoalSchema, input, "invalid_goal_input");
		assertScope(access, value.scopeKey);
		const operation = value.operationKey
			? {
					key: value.operationKey,
					digest: operationDigest(status, value),
				}
			: undefined;
		if (operation) {
			// Replay of the same operation returns the same goal; nothing is written.
			const done = getGoalByOperation(
				db,
				access.principal,
				value.scopeKey,
				operation.key,
			);
			if (done) {
				if (done.digest !== operation.digest)
					throw new Error("operation_conflict");
				return { goal: done.goal, replayed: true };
			}
		}
		const now = clock();
		const goal: Goal = {
			id: id(),
			principal: access.principal,
			scopeKey: value.scopeKey,
			desiredState: value.desiredState,
			priority: value.priority,
			status,
			source: value.source,
			proposedFrom: null,
			revision: 1,
			createdAt: now,
			updatedAt: now,
		};
		assertCapacity(db, goal, status);
		insertGoal(db, goal, operation);
		recordGoalLinks(db, goal.id, goal.revision, value);
		if (status === "adopted") bumpScopeEpoch(db, goal.principal, goal.scopeKey);
		return { goal, replayed: false };
	}
	/** Revision first, then state, then compare-and-swap; epoch moves with visibility. */
	function transition(
		db: Database,
		rawAccess: GoalAccess,
		goalId: string,
		expectedRevision: number,
		from: readonly GoalStatus[],
		links: {
			sourceMessageIds: readonly string[];
			entityIds: readonly string[];
		},
		build: (current: Goal, now: string) => Goal,
	): Goal {
		const access = parseAccess(rawAccess);
		const current = ownGoal(db, access, goalId);
		if (current.revision !== expectedRevision)
			throw new Error("revision_conflict");
		if (!from.includes(current.status)) throw new Error("goal_state_conflict");
		const next = build(current, clock());
		if (next.status === "adopted" && current.status !== "adopted")
			assertCapacity(db, current, "adopted");
		const saved = replaceGoal(db, next, expectedRevision, current.status);
		if (!saved) throw new Error("revision_conflict");
		recordGoalLinks(db, saved.id, saved.revision, links);
		if (current.status === "adopted" || next.status === "adopted")
			bumpScopeEpoch(db, saved.principal, saved.scopeKey);
		return saved;
	}

	const inTransaction = {
		/** Explicit adoption of a new goal. Only the host calls this. */
		adoptInTransaction(
			db: Database,
			access: GoalAccess,
			input: AdoptGoal,
		): Goal {
			return create(db, access, input, "adopted").goal;
		},
		/** Stores an inferred goal as a proposal. Never visible in snapshots. */
		proposeInTransaction(
			db: Database,
			access: GoalAccess,
			input: ProposeGoal,
		): Goal {
			return create(db, access, input, "proposed").goal;
		},
		/** Explicit adoption of an existing proposal. */
		adoptProposalInTransaction(
			db: Database,
			access: GoalAccess,
			goalId: string,
			input: AdoptProposal,
		): Goal {
			const value = parse(adoptProposalSchema, input, "invalid_goal_input");
			return transition(
				db,
				access,
				goalId,
				value.expectedRevision,
				["proposed"],
				value,
				(c, now) => ({
					...c,
					desiredState: value.desiredState ?? c.desiredState,
					priority: value.priority ?? c.priority,
					status: "adopted",
					source: value.source,
					proposedFrom: c.source,
					revision: c.revision + 1,
					updatedAt: now,
				}),
			);
		},
		updateInTransaction(
			db: Database,
			access: GoalAccess,
			goalId: string,
			input: UpdateGoal,
		): Goal {
			const value = parse(updateGoalSchema, input, "invalid_goal_input");
			return transition(
				db,
				access,
				goalId,
				value.expectedRevision,
				["adopted"],
				value,
				(c, now) => ({
					...c,
					desiredState: value.desiredState ?? c.desiredState,
					priority: value.priority ?? c.priority,
					source: value.source,
					revision: c.revision + 1,
					updatedAt: now,
				}),
			);
		},
		/** Withdraws an adopted goal, or rejects a proposal. */
		withdrawInTransaction(
			db: Database,
			access: GoalAccess,
			goalId: string,
			input: GoalTransition,
		): Goal {
			const value = parse(goalTransitionSchema, input, "invalid_goal_input");
			return transition(
				db,
				access,
				goalId,
				value.expectedRevision,
				["adopted", "proposed"],
				value,
				(c, now) => ({
					...c,
					status: "withdrawn",
					source: value.source,
					revision: c.revision + 1,
					updatedAt: now,
				}),
			);
		},
		completeInTransaction(
			db: Database,
			access: GoalAccess,
			goalId: string,
			input: GoalTransition,
		): Goal {
			const value = parse(goalTransitionSchema, input, "invalid_goal_input");
			return transition(
				db,
				access,
				goalId,
				value.expectedRevision,
				["adopted"],
				value,
				(c, now) => ({
					...c,
					status: "completed",
					source: value.source,
					revision: c.revision + 1,
					updatedAt: now,
				}),
			);
		},
		/** Open proposals of the access principal/scopes (host review list). */
		proposalsInTransaction(db: Database, access: GoalAccess): Goal[] {
			const own = parseAccess(access);
			return listProposedGoals(db, own.principal, own.scopeKeys);
		},
		/**
		 * Applies steward operations in order, each in its own savepoint: a
		 * rejected one writes nothing and does not stop the others. Later
		 * operations see the effects of earlier ones. Writes must run in the
		 * caller's transaction.
		 */
		applyInTransaction(
			db: Database,
			access: GoalAccess,
			ops: readonly GoalOp[],
		): GoalOpResult[] {
			return applyGoalOps(db, access, ops, {
				create: (a, input, status) => create(db, a, input, status),
				adoptProposal: inTransaction.adoptProposalInTransaction,
				update: inTransaction.updateInTransaction,
				withdraw: inTransaction.withdrawInTransaction,
				complete: inTransaction.completeInTransaction,
			});
		},
		/** Every goal of the access, any status, for the steward to review. */
		listForStewardInTransaction: listGoalsForSteward,
		goalsOfMessageInTransaction(
			db: Database,
			access: GoalAccess,
			messageId: string,
		) {
			const own = parseAccess(access);
			return own.scopeKeys.flatMap((scopeKey) =>
				goalsOfMessage(db, own.principal, scopeKey, messageId),
			);
		},
		/** Adopted goals for context: priority high first, then most recently revised. */
		adoptedForContextInTransaction: adoptedGoalsForContext,
		originInTransaction(db: Database, access: GoalAccess, id: string) {
			const revision = goalRevisionOf(db, id, access);
			const goal = revision && getGoal(db, id);
			return goal
				? { source: goal.source, messageIds: messageIdsOfGoals(db, [id]) }
				: null;
		},
		/** What `forgetGoalsInTransaction` would delete; writes nothing. */
		resolveForgetInTransaction: resolveGoalForget,
		/** The immediate stage of a forget: out of every listing now, deleted by `forgetGoalsInTransaction`. */
		excludeForForgetInTransaction: (db: Database, input: ForgetGoalsInput) =>
			excludeGoalsForForget(db, input, clock()),
		forgetGoalsInTransaction: forgetGoals,
		snapshotInTransaction: goalSnapshot,
		/** Access is required: a goal outside it is reported as unknown. */
		revisionOfInTransaction: goalRevisionOf,
	};

	return inTransaction;
}
export type GoalsService = ReturnType<typeof createGoalsService>;
