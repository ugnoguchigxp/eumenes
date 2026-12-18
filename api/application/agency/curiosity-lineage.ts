import type { Inquiry } from "eumenes-curiosity/graph";
import type { DiscoveryReceipt } from "../../domains/dialogue";
import type { Knowledge } from "./curiosity-knowledge";
import { fingerprint } from "./curiosity-material";

type Trail = NonNullable<DiscoveryReceipt["lineage"]>;

// A later question about a result inherits the first observation. A paraphrase,
// a copy or the agent's own reflection cannot open a new allowance.
export function checkLineage(state: Knowledge, c: Inquiry): Trail | null {
	const method = state.methods.find((m) => m.ref === c.method.id);
	if (!method) return null;
	const pending = state.questions
		.filter((q) => q.id === c.questionId)
		.flatMap((q) => q.proposal.basis.map((s) => s.id));
	const visited = new Set<string>(),
		roots = new Set<string>();
	while (pending.length) {
		const ref = pending.pop()!;
		if (visited.has(ref)) continue;
		visited.add(ref);
		const row = state.observations.find((o) => o.ref === ref);
		if (!row) return null;
		if (row.origin === "check") {
			const proof = state.journal.proofs?.find((x) => x.proof === row.version);
			if (!proof) return null;
			pending.push(...proof.inputs);
		} else for (const cause of row.causes) roots.add(fingerprint(cause));
	}
	if (!roots.size) return null;
	const sources = new Set(
		[method.source.id, ...method.origins].map(fingerprint),
	);
	// A World check opens only for a live, host-selected evidence revision.
	// A correction can be read again even when the original work already had
	// its independent confirmation. Rephrasing the question cannot change this key.
	const worldRoot =
		method.type === "local" && method.world
			? fingerprint(["world", c.questionId, method.source])
			: null;
	return {
		roots: worldRoot ? [worldRoot] : [...roots].sort(),
		sources: [...sources].sort(),
		kind: method.type,
	};
}

// The initial check and at most one independent confirmation per discovery.
// Store opaque identities with the receipt even when the answer is forgotten.
export function independentCheck(
	trail: Trail | null,
	receipts: readonly DiscoveryReceipt[],
	operation: string,
) {
	if (!trail) return false;
	const seen = new Map<string, number>();
	for (const row of receipts) {
		if (row.operation === operation || row.phase === "released" || !row.lineage)
			continue;
		for (const root of row.lineage.roots) {
			if (!trail.roots.includes(root)) continue;
			if (row.lineage.sources.some((s) => trail.sources.includes(s)))
				return false;
			const count = (seen.get(root) ?? 0) + 1;
			if (count >= 2) return false;
			seen.set(root, count);
		}
	}
	return true;
}
