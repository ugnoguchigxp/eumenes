import type { Database } from "bun:sqlite";
import type { Answer, Target } from "eumenes-curiosity/graph";
import { z } from "zod";
import { createWorldContextNames, createWorldQuery } from "../../domains/world";
import {
	WORLD_QUERY_LIMITS,
	type WorldQueryBasis,
	type WorldQueryContext,
} from "../../domains/world/contracts/query";
import { PRINCIPAL, PROFILE_SCOPE } from "../../domains/memory/contracts";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { WorldAssembly } from "../world/world";
import {
	fingerprint,
	shortRef,
	type MaterialObservation,
	type Materials,
	type SourceMethod,
} from "./curiosity-material";

type WorldPort = Pick<WorldAssembly, "service" | "claimsContext">;
type Query = ReturnType<typeof createWorldQuery>;
type WorkTargets = Map<string, { name: string; work: MaterialObservation[] }>;
const answerSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("boolean"), value: z.boolean() }),
	z.object({
		kind: z.literal("number"),
		value: z.number().finite(),
		unit: z.string().min(1).max(32),
	}),
	z.object({ kind: z.literal("string"), value: z.string().min(1).max(480) }),
]);
const worldSubject = (scope: string, id: string) =>
	shortRef("world-entity", [scope, id]);

/** Names are resolved by the same principal-bound lookup used in dialogue. */
function targetsOf(
	db: Database,
	names: ReturnType<typeof createWorldContextNames>,
	work: readonly MaterialObservation[],
) {
	const result: WorkTargets = new Map();
	for (const item of work) {
		for (const entity of names.knownEntitiesInTransaction(db, {
			conversationId: item.conversationIds[0]!,
			texts: [item.text],
		})) {
			const existing = result.get(entity.id);
			if (existing) existing.work.push(item);
			else result.set(entity.id, { name: entity.displayName, work: [item] });
		}
		if (result.size >= WORLD_QUERY_LIMITS.startPoints) break;
	}
	return new Map([...result].slice(0, WORLD_QUERY_LIMITS.startPoints));
}

function readEntries(
	db: Database,
	query: Query,
	access: WorldQueryContext,
	entity: string,
) {
	const result = query.queryInTransaction(db, access, {
		mode: "snapshot",
		scopeKey: PROFILE_SCOPE,
		entityIds: [entity],
		depth: 0,
	});
	if (
		result.status !== "ok" ||
		result.completeness !== "complete" ||
		result.scopeKey !== PROFILE_SCOPE ||
		result.result.mode !== "snapshot" ||
		!result.referenceOnly ||
		result.executionPermission !== "none"
	)
		return [];
	// An omitted claim could disagree with a returned one.
	return result.result.entries;
}

function candidate(scope: string, entry: WorldQueryBasis) {
	if (
		entry.status !== "active" ||
		entry.freshness === "stale" ||
		entry.origin === "model_hypothesis" ||
		entry.refutations.length ||
		!entry.sources.length ||
		!entry.evidence.some(
			(item) => item.stance === "supports" && item.kind !== "assistant_summary",
		)
	)
		return null;

	const applicability = entry.conditionEvaluation?.result;
	// With no stated condition or date, confirm the recorded wording only.
	const condition = entry.condition as { kind?: string } | null | undefined;
	if (
		applicability !== "satisfied" &&
		!(
			applicability === "unknown" &&
			condition?.kind === "unspecified" &&
			!entry.validTime
		)
	)
		return null;
	const parsed = answerSchema.safeParse(
		entry.relation ? { kind: "boolean", value: true } : entry.value,
	);
	if (!parsed.success) return null;
	const value: Answer = parsed.data;
	const predicate =
		"World Model の記録: " + (entry.relation?.kind ?? entry.predicate);
	if (predicate.length > 180) return null;
	const target: Target = {
		subject: worldSubject(scope, entry.subjectId),
		predicate,
		kind: value.kind,
		...(value.kind === "number" && { unit: value.unit }),
		...(entry.relation && {
			object: worldSubject(scope, entry.relation.objectId),
		}),
		// Keep claims about different periods or conditions on different propositions.
		...(entry.validTime && {
			period: shortRef("world-period", entry.validTime),
		}),
		...(condition?.kind !== "explicitly_unconditional" && {
			condition: shortRef("world-condition", entry.condition),
		}),
	};
	const roots = [
		...new Set(
			entry.evidence
				.filter((item) => item.stance === "supports")
				.map((item) =>
					shortRef("world-origin", [
						item.source.namespace,
						item.source.kind,
						item.source.id,
					]),
				),
		),
	].sort();
	return {
		target,
		value,
		roots,
		dependencies: entry.sources.map((source) => source.id),
		description: JSON.stringify({
			鮮度: entry.freshness === "unknown" ? "不明" : "有効",
			条件: entry.condition,
			期間: entry.validTime,
		}).slice(0, 300),
		version: fingerprint([
			entry.id,
			entry.revision,
			entry.sources,
			value,
			target,
		]),
	};
}

function groupCandidates(entries: readonly WorldQueryBasis[], entity: string) {
	const grouped = new Map<
		string,
		Array<NonNullable<ReturnType<typeof candidate>>>
	>();
	for (const entry of entries) {
		if (entry.subjectId !== entity) continue;
		const item = candidate(PROFILE_SCOPE, entry);
		if (!item) continue;
		const key = fingerprint(item.target);
		const group = grouped.get(key) ?? [];
		group.push(item);
		grouped.set(key, group);
	}
	return [...grouped].map(([key, found]) => ({
		key,
		// Answers that disagree remain unconfirmed. They are not selected by row order.
		found: found.sort((a, b) => a.version.localeCompare(b.version)),
		disputed: new Set(found.map((item) => fingerprint(item.value))).size > 1,
	}));
}

function worldMethods(
	query: Query,
	access: WorldQueryContext,
	entries: readonly WorldQueryBasis[],
	entity: string,
	name: string,
	work: readonly MaterialObservation[],
) {
	const groups = groupCandidates(entries, entity);
	const methods: SourceMethod[] = groups.flatMap(({ key, found, disputed }) => {
		if (disputed) return [];
		const chosen = found[0]!;
		const ref = shortRef("world-read", key);
		const source = {
			id: shortRef("world-source", [key, chosen.roots]),
			version: chosen.version,
		};
		return [
			{
				ref,
				type: "local" as const,
				world: true as const,
				workRefs: work.map((item) => item.ref),
				target: chosen.target,
				description: `World Model の「${name}」を照会し、記録値と適用範囲を確かめる。 ${chosen.description}`,
				source,
				origins: chosen.roots,
				dependencies: chosen.dependencies,
				cost: 0,
				durationMs: 5_000,
				read(db: Database) {
					const now = groupCandidates(
						readEntries(db, query, access, entity),
						entity,
					).find((next) => next.key === key);
					return now &&
						!now.disputed &&
						now.found.some((item) => item.version === source.version)
						? chosen.value
						: null;
				},
			},
		];
	});
	return methods;
}

export function createWorkWorldMaterials(store: SqliteStore, world: WorldPort) {
	const names = createWorldContextNames({ world: world.service });
	const query = createWorldQuery({ store, world: world.service });
	return (
		db: Database,
		materials: Materials,
		work: readonly MaterialObservation[],
	) => {
		if (!work.length) return;
		const access = world.claimsContext();
		if (
			access.principal !== PRINCIPAL ||
			!access.scopeKeys.includes(PROFILE_SCOPE)
		)
			return;
		const scoped = { ...access, scopeKeys: [PROFILE_SCOPE] };
		const targets = targetsOf(db, names, work);
		if (!targets.size) return;
		const hints = new Map<string, Array<{ name: string; subject: string }>>();
		for (const [id, { name, work }] of targets) {
			materials.methods.push(
				...worldMethods(
					query,
					scoped,
					readEntries(db, query, scoped, id),
					id,
					name,
					work,
				),
			);
			for (const item of work) {
				const list = hints.get(item.ref) ?? [];
				list.push({ name, subject: worldSubject(PROFILE_SCOPE, id) });
				hints.set(item.ref, list);
			}
		}
		materials.observations = materials.observations.map((item) => {
			const targets = hints.get(item.ref);
			if (!targets?.length) return item;
			return { ...item, worldTargets: targets };
		});
	};
}
