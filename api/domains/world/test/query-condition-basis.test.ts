import { expect, test } from "bun:test";
import { createWorldQuery } from "..";
import {
	NOW,
	PURPOSE,
	SCOPE,
	withHarness,
	claim,
	registerClaim,
} from "./fixture";
import { messageRef, relate } from "./query-fixture";

test("snapshot preserves condition evaluation with valid time and an explicit evaluation instant", async () => {
	await withHarness(async (h) => {
		const ref = await messageRef(h);
		const validTime = {
			kind: "period",
			precision: "exact",
			original: "施行前",
			start: { earliest: NOW + 10000, latest: NOW + 10000 },
		};
		const applied = await h.world.apply(
			registerClaim(
				"future",
				claim("future", [ref], {
					validTime,
					condition: {
						kind: "explicitly_unconditional",
						adoptionEvidenceId: "ev-future-0",
					},
				}),
			),
		);
		expect(applied.status).toBe("applied");
		const result = await createWorldQuery({
			store: h.store,
			world: h.world,
			purpose: PURPOSE,
			now: () => NOW,
		}).query(
			{ principal: SCOPE.principal, scopeKeys: [SCOPE.scopeKey] },
			{ mode: "snapshot" },
		);
		if (result.status !== "ok" || result.result.mode !== "snapshot")
			throw new Error(JSON.stringify(result));
		expect(result.result.entries[0]).toMatchObject({
			validTime,
			evaluatedAt: NOW,
			conditionEvaluation: { result: "violated", reasons: ["CLAIM_NOT_VALID"] },
		});
	});
});

test("authorized current observations determine conditions and gaps at one instant", async () => {
	await withHarness(async (h) => {
		const source = await messageRef(h);
		const value = { kind: "number" as const, value: 1, unit: "ms" };
		await relate(h, source, "conditional", "A", "B", "depends_on", {
			observedAt: NOW,
			condition: {
				kind: "expression",
				expression: { kind: "compare", key: "sample", op: "eq", value },
			},
		});
		let version = "1",
			time = NOW;
		const query = createWorldQuery({
			store: h.store,
			world: h.world,
			purpose: PURPOSE,
			now: () => time++,
			measurements: (_db, scope, asOf) => {
				expect(scope).toEqual(SCOPE);
				return {
					observations: [
						{
							observationId: "obs",
							key: "sample",
							version: "1",
							observedAt: asOf,
							priority: 1,
							value,
						},
					],
					currentVersions: [{ observationId: "obs", version }],
				};
			},
		});
		for (const current of [true, false]) {
			version = current ? "1" : "2";
			const { snapshot, gaps } = h.store.readSnapshot((db) =>
				query.understandingInTransaction(
					db,
					{ principal: SCOPE.principal, scopeKeys: [SCOPE.scopeKey] },
					SCOPE.scopeKey,
				),
			);
			if (
				snapshot.status !== "ok" ||
				snapshot.result.mode !== "snapshot" ||
				gaps.status !== "ok" ||
				gaps.result.mode !== "gaps"
			)
				throw new Error("unavailable");
			expect(snapshot.asOf).toBe(gaps.asOf);
			expect(snapshot.result.entries[0]!.conditionEvaluation?.result).toBe(
				current ? "satisfied" : "unknown",
			);
			const reasons = gaps.result.gaps.gaps.map((g) => g.kind);
			expect(reasons.sort()).toEqual(
				current
					? ["RESOURCE_STATE_UNKNOWN"]
					: ["CONDITION_UNKNOWN", "RESOURCE_STATE_UNKNOWN"],
			);
		}
	});
});
