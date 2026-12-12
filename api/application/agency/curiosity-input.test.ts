import { expect, test } from "bun:test";
import { createWorldQuery } from "../../domains/world";
import {
	NOW,
	SCOPE,
	PURPOSE,
	withHarness,
} from "../../domains/world/test/fixture";
import { messageRef, relate } from "../../domains/world/test/query-fixture";
import { findResearchGaps } from "eumenes-world-model";
import { curiosityWorldReferences } from "./curiosity-input";

const access = { principal: SCOPE.principal, scopeKeys: [SCOPE.scopeKey] };
const target = { scopeKey: SCOPE.scopeKey, entityId: "A" };

test("CU0/CU2: a scoped World read needs no goal and cannot issue a task or expose the original text", async () => {
	await withHarness(async (h) => {
		const source = await messageRef(h);
		await relate(h, source, "edge", "A", "B", "causes");
		let writes = 0;
		const query = createWorldQuery({
			store: h.store,
			world: h.world,
			purpose: PURPOSE,
			now: () => NOW,
			gapTasks: {
				linkInTransaction() {
					writes++;
					return { status: "denied", reason: "unexpected_task" };
				},
			},
		});
		const snapshot = await curiosityWorldReferences(
			query,
			access,
			target,
			"snapshot",
		);
		expect(snapshot?.claims).toHaveLength(1);
		expect(snapshot?.claims[0]).toMatchObject({
			id: "edge",
			revision: 2,
			sources: [source],
		});
		expect(snapshot?.claims[0]).not.toHaveProperty("value");
		expect(snapshot?.claims[0]).not.toHaveProperty("evidence");
		expect(snapshot?.relationshipGaps).toEqual([]);
		const gaps = await curiosityWorldReferences(query, access, target, "gaps");
		expect(gaps?.relationshipGaps).toContainEqual({
			edgeId: "edge",
			kind: "MEASUREMENT_MISSING",
		});
		expect(writes).toBe(0);
		expect(
			await curiosityWorldReferences(
				query,
				access,
				{ ...target, scopeKey: "unrelated" },
				"snapshot",
			),
		).toBeNull();
		const current = await query.query(access, { mode: "snapshot" });
		if (current.status !== "ok") throw new Error("expected fixture snapshot");
		for (const answer of [
			{ status: "blocked", code: "world_unavailable" } as const,
			{ status: "disabled", code: "world_disabled" } as const,
			{ status: "rejected", code: "not_available" } as const,
			{ ...current, completeness: "partial" as const },
			{ ...current, basisTruncated: true },
			{ ...current, scopeKey: "another" },
			{ ...current, retrieval: { ...current.retrieval, partial: true } },
		]) {
			expect(
				await curiosityWorldReferences(
					{ query: async () => answer },
					access,
					target,
					"snapshot",
				),
			).toBeNull();
		}
		expect(
			await curiosityWorldReferences(undefined, access, target, "snapshot"),
		).toBeNull();
		expect(
			await curiosityWorldReferences(
				{
					query: async () => {
						throw new Error("offline");
					},
				},
				access,
				target,
				"snapshot",
			),
		).toBeNull();
	});
});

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
