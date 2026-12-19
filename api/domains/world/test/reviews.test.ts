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

test("World review bounds cross-predicate work and refuses missing originals at adoption and application", async () => {
	await withHarness(async (h) => {
		let readable = true;
		const reviews = createWorldReviews(
			{
				...h.world,
				readReviewEvidence: (...args) =>
					readable ? h.world.readReviewEvidence(...args) : null,
			},
			PURPOSE,
		);
		reviews.configure(() => ["svc-1"]);
		expect((await h.world.apply(entityOp())).status).toBe("applied");
		for (let i = 0; i < 30; i++) {
			const id = `claim-${i}`;
			await addMessage(h, id, `状態 ${i}`);
			expect(
				(
					await h.world.apply(
						registerClaim(
							id,
							claim(id, [currentRef(h, id)], { predicate: `predicate-${i}` }),
						),
					)
				).status,
			).toBe("applied");
			expect(
				(
					await h.world.apply(
						request(`adopt-${i}`, {
							kind: "assertion.transition",
							plan: adoptPlan(id, 1),
						}),
					)
				).status,
			).toBe("applied");
		}
		const prepare = () =>
			h.store.readSnapshot((db) => reviews.prepare(db, SCOPE));
		const first = prepare()!;
		const outputFor = (input: NonNullable<ReturnType<typeof prepare>>) => ({
			pairs: [...input.pairs.keys()].map((ref) => ({
				ref,
				classification: "duplicate" as const,
			})),
		});
		readable = false;
		expect(
			await h.store.write((db) => reviews.adopt(db, first, outputFor(first))),
		).toBe("stale");
		readable = true;
		let count = 0;
		for (let input = prepare(); input; input = prepare()) {
			count += input.pairs.size;
			expect(count).toBeLessThanOrEqual(30 * 3);
			expect(
				await h.store.write((db) =>
					reviews.adopt(db, input!, outputFor(input!)),
				),
			).toBe("applied");
		}
		expect(count).toBe(84);
		const list = () =>
			h.store.readSnapshot((db) => reviews.listInTransaction(db, SCOPE).items);
		const candidate = list()[0]!;
		expect(candidate.left.originals).toHaveLength(1);
		expect(
			h.store.readSnapshot(
				(db) => reviews.listInTransaction(db, SCOPE).complete,
			),
		).toBe(false);
		readable = false;
		expect(list()).toEqual([]);
		await expect(
			h.store.write((db) =>
				reviews.reviewInTransaction(db, SCOPE, {
					id: candidate.id,
					expect: candidate.expect,
					choice: "left",
				}),
			),
		).rejects.toThrow("maintenance_conflict");
	});
});
