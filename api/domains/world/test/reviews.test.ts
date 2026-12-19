import { expect, test } from "bun:test";
import { createWorldMaintenance } from "../service/maintenance";
import { createWorldReviews } from "../service/reviews";
import {
	adoptPlan,
	addMessage,
	claim,
	currentRef,
	entityOp,
	PURPOSE,
	registerClaim,
	request,
	SCOPE,
	withHarness,
} from "./fixture";

test("World reviews compare both current versions and never exclude the comparison claim", async () => {
	await withHarness(async (h) => {
		const reviews = createWorldReviews(h.world, PURPOSE);
		reviews.configure(() => ["svc-1"]);
		const maintenance = createWorldMaintenance(h.store, h.world, PURPOSE);
		expect((await h.world.apply(entityOp())).status).toBe("applied");
		for (const [id, predicate] of [
			["left", "動作可能"],
			["right", "稼働中"],
		] as const) {
			await addMessage(h, id, `音声サービスは${predicate}です。`);
			expect(
				(
					await h.world.apply(
						registerClaim(id, claim(id, [currentRef(h, id)], { predicate })),
					)
				).status,
			).toBe("applied");
			expect(
				(
					await h.world.apply(
						request(`adopt-${id}`, {
							kind: "assertion.transition",
							plan: adoptPlan(id, 1),
						}),
					)
				).status,
			).toBe("applied");
		}
		const prepare = () =>
			h.store.readSnapshot((db) => reviews.prepare(db, SCOPE));
		const list = () =>
			h.store.readSnapshot((db) => reviews.listInTransaction(db, SCOPE)).items;
		const classify = async () => {
			const input = prepare()!;
			expect([...input.pairs.keys()]).toEqual(["p1"]);
			expect(
				await h.store.write((db) =>
					reviews.adopt(db, input, {
						pairs: [{ ref: "p1", classification: "duplicate" }],
					}),
				),
			).toBe("applied");
			expect(prepare()).toBeNull();
			return list()[0]!;
		};
		const first = await classify();
		const right = maintenance
			.list(SCOPE)
			.items.find((item) => item.id === "right")!;
		const refs = [{ kind: "claim", id: right.id, revision: right.revision }];
		await maintenance.apply(SCOPE, { active: false, refs });
		await maintenance.apply(SCOPE, { active: true, refs });
		expect(list()).toHaveLength(0);
		await expect(
			h.store.write((db) =>
				reviews.reviewInTransaction(db, SCOPE, {
					id: first.id,
					expect: first.expect,
					choice: "left",
				}),
			),
		).rejects.toThrow("maintenance_conflict");
		const next = await classify();
		expect(next.expect).not.toBe(first.expect);
		await h.store.write((db) =>
			reviews.reviewInTransaction(db, SCOPE, {
				id: next.id,
				expect: next.expect,
				choice: "left",
			}),
		);
		expect(
			maintenance.list(SCOPE).items.sort((a, b) => a.id.localeCompare(b.id)),
		).toMatchObject([
			{ id: "left", active: false },
			{ id: "right", active: true },
		]);
	});
});
