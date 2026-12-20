import type { Assertion } from "eumenes-world-model";
import {
	consolidationPairKey,
	type ConsolidationPair,
} from "../repository/consolidation";

type Group = { ids: string[]; representative: string };

function representativeOf(
	ids: readonly string[],
	confirmed: ReadonlyMap<string, ConsolidationPair>,
	incumbent: string,
) {
	const votes = new Map(ids.map((id) => [id, 0]));
	for (const [i, left] of ids.entries()) {
		for (const right of ids.slice(i + 1)) {
			const choice = confirmed.get(
				consolidationPairKey(left, right),
			)!.representative;
			votes.set(choice, votes.get(choice)! + 1);
		}
	}
	return ids.reduce(
		(selected, id) => (votes.get(id)! > votes.get(selected)! ? id : selected),
		incumbent,
	);
}

/** Consider confirmations in application order. A join needs every direct cross-group confirmation. */
export function consolidationGroups(
	assertions: readonly Assertion[],
	pairs: readonly ConsolidationPair[],
	separate: ReadonlySet<string>,
) {
	const active = new Map(
		assertions
			.filter((a) => a.lifecycle === "active")
			.map((a) => [a.id, a.revision]),
	);
	const groups = new Map<string, Group>();
	const confirmed = new Map<string, ConsolidationPair>();
	for (const pair of pairs) {
		const { left, right } = pair;
		if (
			active.get(left.id) !== left.revision ||
			active.get(right.id) !== right.revision
		)
			continue;
		const key = consolidationPairKey(left.id, right.id);
		if (separate.has(key)) continue;
		confirmed.set(key, pair);
		const a = groups.get(left.id);
		const b = groups.get(right.id);
		if (a && a === b) continue;
		const aIds = a?.ids ?? [left.id];
		const bIds = b?.ids ?? [right.id];
		if (
			!aIds.every((id) =>
				bIds.every((other) => confirmed.has(consolidationPairKey(id, other))),
			)
		)
			continue;
		const ids = [...aIds, ...bIds].sort();
		const group = {
			ids,
			representative: representativeOf(
				ids,
				confirmed,
				a?.representative ?? b?.representative ?? pair.representative,
			),
		};
		for (const id of ids) groups.set(id, group);
	}
	return [...new Set(groups.values())];
}
