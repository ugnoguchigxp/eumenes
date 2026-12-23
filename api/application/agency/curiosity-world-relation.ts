import type { Claim, Target } from "eumenes-curiosity/graph";
import { PROFILE_SCOPE } from "../../domains/memory/contracts";
import type { WorldQueryBasis } from "../../domains/world/contracts/query";
import {
	fingerprint,
	shortRef,
	type MaterialObservation,
} from "./curiosity-material";

export const worldSubject = (scope: string, id: string) =>
	shortRef("world-entity", [scope, id]);

export function worldTarget(
	scope: string,
	entry: WorldQueryBasis,
	kind: Target["kind"],
	unit?: string,
): Target {
	return {
		subject: worldSubject(scope, entry.subjectId),
		predicate:
			"World Model の記録: " + (entry.relation?.kind ?? entry.predicate),
		kind,
		...(unit && { unit }),
		...(entry.relation && {
			object: worldSubject(scope, entry.relation.objectId),
		}),
		...(entry.validTime && {
			period: shortRef("world-period", entry.validTime),
		}),
		...((entry.condition as { kind?: string } | null)?.kind !==
			"explicitly_unconditional" && {
			condition: shortRef("world-condition", entry.condition ?? null),
		}),
	};
}

export function worldRelation(
	entry: WorldQueryBasis,
	name: string,
	work: readonly MaterialObservation[],
): MaterialObservation | null {
	if (
		!entry.relation ||
		!["active", "disputed"].includes(entry.status) ||
		!entry.sources.length ||
		!entry.evidence.some(
			(e) => e.stance === "supports" && e.kind !== "assistant_summary",
		)
	)
		return null;
	const recordTarget = worldTarget(PROFILE_SCOPE, entry, "boolean");
	if (recordTarget.predicate.length > 180) return null;
	const state = entry.conditionEvaluation?.result ?? "unknown";
	const unconditional = !recordTarget.condition && !entry.validTime;
	const prerequisite: Target = {
		subject: recordTarget.subject,
		predicate: "World Model の適用条件と期間を満たす",
		kind: "boolean",
		condition: shortRef("world-applicability", [
			entry.condition,
			entry.validTime,
		]),
	};
	const version = fingerprint([
		entry.revision,
		entry.sources,
		entry.refutations,
		recordTarget,
		entry.status,
		entry.freshness,
		state,
		name,
	]);
	const ref = shortRef("world-relation", [PROFILE_SCOPE, entry.id, version]);
	const source = { id: ref, version };
	const condition: Claim | undefined =
		unconditional || state === "unknown"
			? undefined
			: {
					target: prerequisite,
					value: { kind: "boolean", value: state === "satisfied" },
					source,
					proof: version,
					observedAt: 0,
					origin: "verified",
				};
	return {
		ref,
		version,
		causes: worldOrigins(entry),
		dependencies: [
			...new Set([
				...entry.sources.map((s) => s.id),
				...work.flatMap((o) => o.dependencies),
			]),
		],
		conversationIds: [...new Set(work.flatMap((o) => o.conversationIds))],
		at: Math.max(...work.map((o) => o.at)),
		origin: "record",
		kind: "World Model の関係",
		text: (
			name +
			" " +
			recordTarget.predicate +
			" " +
			JSON.stringify({
				条件: entry.condition,
				期間: entry.validTime,
				適用: state,
			})
		).slice(0, 800),
		worldRelation: {
			workRefs: work.map((o) => o.ref),
			name,
			recordTarget,
			condition,
			edge: {
				...source,
				source,
				from: recordTarget.subject,
				to: recordTarget.object!,
				relation: entry.relation.kind,
				period: recordTarget.period,
				status:
					entry.status === "disputed" || entry.refutations.length
						? "disputed"
						: entry.origin === "model_hypothesis"
							? "candidate"
							: "active",
				freshness:
					entry.freshness === "fresh" || entry.freshness === "stale"
						? entry.freshness
						: "unknown",
				...(!unconditional && {
					condition: {
						target: prerequisite,
						equals: { kind: "boolean", value: true },
					},
				}),
				requires: [{ target: recordTarget }],
			},
		},
	};
}

export function worldOrigins(entry: WorldQueryBasis) {
	return [
		...new Set(
			entry.evidence
				.filter((item) => item.stance === "supports")
				.map(({ source }) =>
					shortRef("world-origin", [source.namespace, source.kind, source.id]),
				),
		),
	].sort();
}

export function worldBoundaries(time: WorldQueryBasis["validTime"]) {
	if (!time) return [];
	if (time.kind === "instant") return [time.at, time.at + 1];
	return [
		time.start?.earliest,
		time.start?.latest,
		time.end?.earliest,
		time.end?.latest,
	];
}
