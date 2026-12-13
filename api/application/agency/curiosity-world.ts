import type { Database } from "bun:sqlite";
import type { Answer, World, Target } from "eumenes-curiosity/graph";
import type { createWorldQuery } from "../../domains/world";
import type { WorldQueryContext } from "../../domains/world/contracts";
import { sha256Hex } from "../../infrastructure/digest";

// Hand over only assertion identities, typed values and evaluated conditions.
// Evidence text and task links stay with their owners. A snapshot grants no read.
export function captureCuriosityWorld(
	query: Pick<
		ReturnType<typeof createWorldQuery>,
		"understandingInTransaction"
	>,
	db: Database,
	access: WorldQueryContext,
	scopeKey: string,
	local: Omit<World, "asOf" | "coverage" | "scope" | "gaps">,
): World | null {
	if (!access.principal || !access.scopeKeys.includes(scopeKey)) return null;
	const { snapshot, gaps } = query.understandingInTransaction(
		db,
		access,
		scopeKey,
	);
	if (
		snapshot.status !== "ok" ||
		gaps.status !== "ok" ||
		snapshot.result.mode !== "snapshot" ||
		gaps.result.mode !== "gaps" ||
		snapshot.asOf !== gaps.asOf ||
		[snapshot, gaps].some(
			(r) =>
				r.scopeKey !== scopeKey ||
				!r.referenceOnly ||
				r.executionPermission !== "none" ||
				r.taskLinkage?.status === "attempted",
		)
	)
		return null;
	const entries = snapshot.result.entries;
	const sources = [...local.sources],
		edges = [...local.edges],
		claims = [...local.claims];
	for (const e of entries) {
		const source = { id: "assertion/" + e.id, version: String(e.revision) };
		const condition = e.conditionEvaluation?.result;
		if (condition === "violated") continue;
		sources.push(source);
		const current =
			e.status === "active" &&
			e.origin !== "model_hypothesis" &&
			!e.refutations.length;
		if (e.relation) {
			const prerequisite: Target = {
				subject: e.id,
				predicate: "condition_satisfied",
				kind: "boolean",
			};
			edges.push({
				...source,
				source,
				from: e.subjectId,
				to: e.relation.objectId,
				relation: e.relation.kind,
				status:
					e.status === "disputed"
						? "disputed"
						: current
							? "active"
							: "candidate",
				freshness:
					e.freshness === "fresh"
						? "fresh"
						: e.freshness === "stale"
							? "stale"
							: "unknown",
				...(condition === "satisfied"
					? {}
					: {
							condition: {
								target: prerequisite,
								equals: { kind: "boolean", value: true },
							},
						}),
			});
		} else if (e.value && condition === "satisfied") {
			// World has validated the typed payload and its source versions.
			const value = e.value as Answer;
			const target: Target = {
				subject: e.subjectId,
				predicate: e.predicate,
				kind: value.kind,
				...(value.kind === "number" ? { unit: value.unit } : {}),
			};
			claims.push({
				target,
				value,
				source,
				proof: source.id,
				observedAt: 0,
				origin: current && e.freshness === "fresh" ? "verified" : "hypothesis",
			});
		}
	}
	const partial =
		[snapshot, gaps].some(
			(r) =>
				r.completeness !== "complete" ||
				r.basisTruncated ||
				r.retrieval.partial,
		) || gaps.result.gaps.status !== "complete";
	const hints = gaps.result.gaps.gaps.map(({ edgeId, kind }) => ({
		edgeId,
		kind,
	}));
	return {
		...local,
		scope: { principal: access.principal, scope: scopeKey },
		asOf: snapshot.asOf,
		coverage: partial ? "partial" : "complete",
		revision: sha256Hex(
			JSON.stringify([
				local.revision,
				sources,
				claims,
				edges,
				local.methods,
				local.proposals,
				hints,
			]),
		),
		sources,
		edges,
		claims,
		gaps: hints,
	};
}
