import { expect, test } from "bun:test";
import { findResearchGaps } from "eumenes-world-model";
import { NOW, SCOPE } from "../../domains/world/test/fixture";

test("CU0: satisfying a World condition does not settle the relationship's need for measurement", () => {
	const value = { kind: "number", value: 1100, unit: "ms" };
	const edge = {
		id: "relation",
		revision: 1,
		from: "A",
		to: "B",
		relation: "causes",
		status: "active",
		causalEligible: true,
		condition: {
			kind: "expression",
			expression: { kind: "compare", key: "event", op: "eq", value },
		},
	};
	function gaps(observations: unknown[]) {
		const result = findResearchGaps({
			contractVersion: 1,
			scope: SCOPE,
			authorized: true,
			edges: [edge],
			asOf: NOW,
			maxAgeMs: 1000,
			observations,
			currentVersions: [{ observationId: "sample", version: "1" }],
		});
		if (!result.ok) throw new Error(JSON.stringify(result));
		return result.value.gaps.map((g) => g.kind);
	}
	const sample = {
		observationId: "sample",
		key: "event",
		value,
		observedAt: NOW,
		priority: 1,
		version: "1",
	};
	expect(gaps([])).toContain("CONDITION_UNKNOWN");
	expect(gaps([{ ...sample, version: "0" }])).toContain("CONDITION_UNKNOWN");
	expect(gaps([sample])).not.toContain("CONDITION_UNKNOWN");
	expect(gaps([sample])).toContain("MEASUREMENT_MISSING");
});
