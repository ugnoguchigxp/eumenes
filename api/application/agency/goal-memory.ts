import type { Database } from "bun:sqlite";
import type {
	GoalDependency,
	GoalProgress,
	GoalEvidence,
	GoalStore,
	GoalReplyWorkPort,
} from "eumenes-agency/agenda/runtime";
import {
	initiativeMaterials,
	readInitiativeChanges,
	type InitiativeMemory,
	type MemoryMaterial,
} from "../../domains/memory";
import {
	goalMemoryPosition,
	commitGoalMemoryPosition,
} from "../../domains/goals";
import { cycleOf, withCycle } from "./goal-deliberation";
import { goalAccess, goalDigest } from "./goal-progress-context";
import type { GoalProgressPorts } from "./goal-progress";
import { goalTerminal } from "./goal-receipts";
import { thoughtLimitReached } from "./goal-thought-budget";

export type GoalMemoryPort = {
	principal: string;
	scope: string;
	memory: InitiativeMemory;
	enabled(db: Database): boolean;
	resolve?: (
		db: Database,
		conversationId: string,
		ref: string,
	) => { itemId: string; revision: number } | null;
};
type Advance = (
	db: Database,
	row: GoalProgress,
	next: Parameters<GoalStore["transitionProgressInTransaction"]>[4],
) => GoalProgress | null;
const sourceId = (ref: string) =>
	ref.startsWith("memory:") ? ref.slice(7) : null;
const overlaps = (a: readonly string[], b: ReadonlySet<string>) =>
	a.some((id) => b.has(id));

/** Rebuild direct dependencies from the evidence actually used by current criteria, never from goals_entity. */
function links(row: GoalProgress, port: GoalMemoryPort) {
	const links = [...(row.state.memoryWatches ?? [])];
	for (const e of row.state.evidence) {
		if (
			e.dependency?.origin === "memory" ||
			e.dependency?.origin === "experience"
		)
			links.push(e.dependency);
		if (e.dependency) continue;
		const criterionIds = row.state.criteria.flatMap((c) =>
			c.evidenceRefs.includes(e.ref) ? [c.id] : [],
		);
		if (!criterionIds.length) continue;
		for (const source of e.sources ?? []) {
			const target = port.memory.referenceInputs.targetOf(source);
			const itemId =
				sourceId(source) ?? (target?.kind === "state" ? target.id : null);
			if (itemId)
				links.push({
					itemId,
					criterionIds,
					origin: "memory",
					reason: "達成条件の検証に使用した資料の改訂",
				});
		}
	}
	const watch = row.state.watch;
	if (
		watch?.producer === "memory" &&
		watch.subjectRef &&
		watch.criterionIds?.length
	)
		for (const kind of watch.allowedKinds ?? [])
			links.push({
				origin: "memory",
				subjectRef: watch.subjectRef,
				criterionIds: watch.criterionIds,
				kind,
				reason: watch.condition,
				fromMs: watch.fromMs,
				throughMs: watch.throughMs,
			});
	return [...new Map(links.map((l) => [goalDigest(l), l])).values()];
}

function effectOf(change: MemoryMaterial, link: GoalDependency) {
	if (
		link.itemId !== change.itemId &&
		(!link.subjectRef ||
			!link.kind ||
			change.subjectRef !== link.subjectRef ||
			link.kind !== change.kind)
	)
		return false;
	return (
		(change.fromMs ?? -Infinity) < (link.throughMs ?? Infinity) &&
		(change.throughMs ?? Infinity) > (link.fromMs ?? -Infinity)
	);
}
function itemEvidence(
	item: MemoryMaterial,
	link: GoalDependency,
): GoalEvidence {
	const dependency = {
		...link,
		origin: item.inferred ? ("experience" as const) : ("memory" as const),
		subjectRef: item.subjectRef,
		itemId: item.itemId,
		kind: item.kind,
	};
	return {
		ref: "memory:" + item.itemId,
		version: item.version,
		digest: item.digest,
		summary: item.text,
		dependency,
		sources: [
			...new Set([
				...item.sources,
				...(link.authorityRef ? [link.authorityRef] : []),
			]),
		],
	};
}

/** A change does not grant a capability, answer an owner question or reset the thought budget. */
function reconsider(
	row: GoalProgress,
	evidence: GoalEvidence[],
	affected: Set<string>,
	cause: string,
	watches = row.state.memoryWatches,
	explicit = false,
) {
	const state = row.state;
	const questions = state.questions.map((q) =>
		!q.owner &&
		!q.answeredBy &&
		!q.resolution &&
		overlaps(q.criterionIds, affected) &&
		!("workConfirmation" in q)
			? {
					...q,
					resolution: {
						observationRef: cause,
						contextId: goalDigest([cause, row.progressVersion]),
						progressVersion: row.progressVersion,
						reason:
							"前提の改訂により旧質問を失効。新しい条件で不足を再確認する。",
					},
				}
			: q,
	);
	const preserve =
		!!row.currentWorkId ||
		(row.phase === "needs_user" &&
			questions.some((q) => !q.resolution && !q.answeredBy) &&
			!state.criteria.some(
				(c) =>
					affected.has(c.id) &&
					!questions.some(
						(q) =>
							!q.resolution && !q.answeredBy && q.criterionIds.includes(c.id),
					),
			)) ||
		(row.phase === "waiting" &&
			(state.problem === thoughtLimitReached ||
				(!explicit && !!state.watch && state.watch.producer !== "memory")));
	const criteria = state.criteria.map((c) => {
		if (!affected.has(c.id)) return c;
		// A separate, current verification remains valid when the only change is loss of redundant evidence.
		const live = c.evidenceRefs.filter((ref) =>
			evidence.some((e) => e.ref === ref && e.dependency === undefined),
		);
		return !explicit && live.length > 0 && live.length < c.evidenceRefs.length
			? { ...c, evidenceRefs: live }
			: { ...c, status: "open" as const, evidenceRefs: [] };
	});
	const cycle = cycleOf(row);
	const next = withCycle(
		{
			...state,
			criteria,
			evidence,
			questions,
			memoryWatches: watches,
			recheck: [...new Set([...(state.recheck ?? []), ...affected])],
			...(!preserve ? { next: null, watch: null, problem: null } : {}),
		},
		{ ...cycle, remaining: [], pending: null, pendingThought: null, since: [] },
	);
	return {
		phase: preserve ? row.phase : ("ready" as const),
		dueAtMs: preserve ? row.dueAtMs : null,
		state: next,
	};
}

/** Guard even before a queued memory notification is processed, after a
 * feature rollback, or if a control changes during an inference. */
export function authorizedGoalEvidence(
	db: Database,
	ports: GoalProgressPorts,
	row: GoalProgress,
	now: number,
) {
	const ids = new Set(
		row.state.evidence.flatMap(({ dependency: d }) =>
			d?.itemId ? [d.itemId] : [],
		),
	);
	const source = ports.memoryChanges;
	const permission = ports.initiative?.(db, row);
	const items =
		ids.size &&
		source?.enabled(db) &&
		source.principal === row.principal &&
		source.scope === row.ledgerScope &&
		source.memory.readyInTransaction(db)
			? initiativeMaterials(db, source.memory, now, {
					ids,
					subjects: new Set(),
				}).items
			: [];
	return (entry: GoalEvidence) => {
		const d = entry.dependency;
		if (!d || d.origin === "user") return true;
		if (d.origin === "experience" && permission?.experience) return false;
		if (d.origin !== "memory" && d.origin !== "experience") return true;
		return (
			!!d.itemId &&
			items.some(
				(i) =>
					i.itemId === d.itemId &&
					i.version === entry.version &&
					i.digest === entry.digest &&
					i.inferred === (d.origin === "experience"),
			)
		);
	};
}

export function createGoalMemoryObserver(
	ports: GoalProgressPorts,
	advance: Advance,
	now: () => number,
) {
	const port = ports.memoryChanges;
	function subscribe(db: Database, source: GoalMemoryPort) {
		return ports.goals.progressRowsInTransaction(db).flatMap((row) => {
			if (
				goalTerminal(row) ||
				row.principal !== source.principal ||
				row.ledgerScope !== source.scope ||
				row.mode !== "goal" ||
				!ports.goals.activeProgressInTransaction(db, goalAccess(row), row)
			)
				return [];
			const wanted = links(row, source);
			const permission = ports.initiative?.(db, row);
			if (!wanted.length || permission?.all) return [];
			return [
				{
					row,
					wanted,
					experience: !permission?.experience,
					version: permission?.version,
				},
			];
		});
	}
	function context(db: Database) {
		if (!port?.enabled(db) || !port.memory.readyInTransaction(db)) return null;
		const list = subscribe(db, port);
		if (!list.length) return null;
		const cursor = goalMemoryPosition(db, port);
		const generation = port.memory.referenceInputs.generationInTransaction(db);
		const subscriptions = goalDigest(
			list.map(({ row, wanted, version }) => [
				row.goalId,
				row.goalRevision,
				wanted,
				version,
			]),
		);
		return { port, list, cursor, generation, subscriptions };
	}
	function pending(db: Database) {
		const ctx = context(db);
		return (
			!!ctx &&
			(ctx.cursor?.generation !== ctx.generation ||
				ctx.cursor.subscriptions !== ctx.subscriptions ||
				(ctx.cursor.nextAt ?? Infinity) <= now())
		);
	}
	function notifyMemoryInTransaction(db: Database) {
		if (!db.inTransaction) throw Error("goal_memory_writer_required");
		const ctx = context(db);
		if (!ctx) return { affected: [], position: null };
		const { port: source, cursor, list, generation } = ctx;
		const { position } = readInitiativeChanges(
			db,
			source.memory,
			cursor?.position ?? 0,
		);
		const interests = list.flatMap(({ wanted }) => wanted);
		const { items, nextAt } = initiativeMaterials(db, source.memory, now(), {
			ids: new Set(interests.flatMap((l) => (l.itemId ? [l.itemId] : []))),
			subjects: new Set(
				interests.flatMap((l) => (l.subjectRef ? [l.subjectRef] : [])),
			),
		});
		const affected: { goalId: string; criterionIds: string[] }[] = [];
		for (const { row, wanted, experience } of list) {
			const changed = new Set<string>();
			const evidence = new Map(row.state.evidence.map((e) => [e.ref, e]));
			const next = new Map<string, GoalEvidence>();
			for (const link of wanted) {
				if (
					link.authorityRef &&
					!ports.sourcesCurrent(db, row, [link.authorityRef])
				)
					continue;
				for (const item of items) {
					if ((!experience && item.inferred) || !effectOf(item, link)) continue;
					const value = itemEvidence(item, link);
					const previous = evidence.get(value.ref);
					if (
						previous?.version === value.version &&
						previous.digest !== value.digest
					)
						throw Error("goal_memory_version_conflict");
					if (previous?.version !== value.version)
						for (const id of link.criterionIds) changed.add(id);
					const found = next.get(value.ref)?.dependency;
					if (found && value.dependency) {
						const merged = {
							...value.dependency,
							criterionIds: [
								...new Set([
									...found.criterionIds,
									...value.dependency.criterionIds,
								]),
							],
						};
						next.set(value.ref, { ...value, dependency: merged });
					} else next.set(value.ref, value);
				}
			}
			for (const e of row.state.evidence) {
				const owned =
					e.dependency?.origin === "memory" ||
					e.dependency?.origin === "experience";
				if (owned && next.has(e.ref)) continue;
				if (
					!owned &&
					(!e.sources?.some((s) => s.startsWith("memory:")) ||
						ports.sourcesCurrent(db, row, e.sources))
				)
					continue;
				evidence.delete(e.ref);
				for (const id of e.dependency?.criterionIds ?? []) changed.add(id);
				for (const c of row.state.criteria)
					if (c.evidenceRefs.includes(e.ref)) changed.add(c.id);
			}
			for (const [ref, e] of next) evidence.set(ref, e);
			if (!changed.size) continue;
			const updated = advance(db, row, () =>
				reconsider(row, [...evidence.values()], changed, "memory:" + position),
			);
			if (!updated) throw Error("goal_memory_version_conflict");
			affected.push({ goalId: row.goalId, criterionIds: [...changed] });
		}
		const subscriptions = goalDigest(
			subscribe(db, source).map(({ row, wanted, version }) => [
				row.goalId,
				row.goalRevision,
				wanted,
				version,
			]),
		);
		if (
			!cursor ||
			cursor.position !== position ||
			cursor.generation !== generation ||
			cursor.subscriptions !== subscriptions ||
			cursor.nextAt !== nextAt
		)
			commitGoalMemoryPosition(db, source, cursor?.position ?? null, {
				position,
				generation,
				subscriptions,
				nextAt,
			});
		return { affected, position };
	}

	function setConditionInTransaction(
		db: Database,
		row: GoalProgress,
		input: Parameters<GoalReplyWorkPort["update"]>[0],
		user: Parameters<GoalReplyWorkPort["update"]>[1],
	) {
		if (
			!port?.enabled(db) ||
			row.principal !== port.principal ||
			row.ledgerScope !== port.scope ||
			!user.text.includes(input.quote) ||
			!ports.sourcesCurrent(db, row, [user.id])
		)
			throw Error("goal_condition_unavailable");
		const ids = new Set(input.criterionIds);
		if (
			!ids.size ||
			!row.state.criteria.length ||
			[...ids].some((id) => !row.state.criteria.some((c) => c.id === id))
		)
			throw Error("goal_criterion_not_current");
		const ref =
			"condition:" +
			goalDigest([
				row.goalId,
				row.goalRevision,
				user.id,
				input.action,
				[...ids],
				input.quote,
				input.memoryRef,
			]);
		if (row.state.evidence.some((e) => e.ref === ref)) return row;
		if (input.progressVersion !== row.progressVersion)
			throw Error("goal_condition_stale");
		let removed = false;
		const evidence = row.state.evidence.flatMap((e) => {
			if (
				e.dependency?.origin !== "user" ||
				!overlaps(e.dependency.criterionIds, ids) ||
				input.action === "watch_memory"
			)
				return [e];
			removed = true;
			const rest = e.dependency.criterionIds.filter((id) => !ids.has(id));
			return rest.length
				? [{ ...e, dependency: { ...e.dependency, criterionIds: rest } }]
				: [];
		});
		const watches = [...(row.state.memoryWatches ?? [])];
		if (input.action === "watch_memory") {
			const selected =
				input.memoryRef && row.deliveryConversationId
					? port.resolve?.(db, row.deliveryConversationId, input.memoryRef)
					: null;
			if (!selected || !user.memoryRefs?.includes("memory:" + selected.itemId))
				throw Error("unoffered_memory");
			const item = initiativeMaterials(db, port.memory, now(), {
				ids: new Set([selected.itemId]),
				subjects: new Set(),
			}).items[0];
			if (
				!item ||
				item.version !== String(selected.revision) ||
				(item.inferred && ports.initiative?.(db, row).experience)
			)
				throw Error("unavailable_memory");
			const dep: GoalDependency = {
				origin: item.inferred ? "experience" : "memory",
				criterionIds: [...ids],
				subjectRef: item.subjectRef,
				kind: item.kind,
				authorityRef: user.id,
				reason: input.quote,
			};
			if (watches.some((w) => goalDigest(w) === goalDigest(dep))) return row;
			watches.push(dep);
			const read = itemEvidence(item, dep);
			const index = evidence.findIndex((e) => e.ref === read.ref);
			if (index < 0) evidence.push(read);
			else evidence[index] = read;
		} else if (input.action === "set_condition") {
			const captured = ports.captureSources?.(db, [user.id]) ?? {
				sources: [user.id],
				complete: true,
			};
			if (!captured.complete) throw Error("goal_source_changed");
			evidence.push({
				ref,
				summary: input.quote,
				version: String(row.goalRevision),
				digest: goalDigest([input.quote, captured.sources]),
				sources: captured.sources,
				dependency: {
					origin: "user",
					reason: "この目標の達成条件に限る本人の指定",
					criterionIds: [...ids],
					authorityRef: user.id,
				},
			});
		} else if (input.action !== "clear_condition" || !removed)
			throw Error("goal_condition_missing");
		const updated = advance(db, row, () =>
			reconsider(row, evidence, ids, ref, watches, true),
		);
		if (!updated) throw Error("goal_condition_stale");
		return updated;
	}
	function nextAt(db: Database) {
		if (!port?.enabled(db)) return null;
		return goalMemoryPosition(db, port)?.nextAt ?? null;
	}
	return {
		notifyMemoryInTransaction,
		pending,
		nextAt,
		setConditionInTransaction,
	};
}
