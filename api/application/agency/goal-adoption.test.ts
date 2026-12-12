import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { createGoalStore } from "eumenes-agency/agenda/runtime";
import { createGoalsService } from "../../domains/goals";
import { openStore } from "../../infrastructure/sqlite";
import { adoptionFixture, adoptionMigrations } from "./goal-adoption.fixture";

for (const phase of ["decide", "design", "verify"] as const) {
	for (const fault of [undefined, "savepoint", "outer"] as const) {
		test(
			phase +
				" commits only the current receipts with progress after " +
				(fault ?? "execution"),
			async () => {
				const f = await adoptionFixture(phase, fault);
				try {
					const result = await f.run();
					const count = phase === "decide" ? 2 : 1;
					expect(result).toMatchObject({
						before: 0,
						calls: count,
						accepted: count,
						rolledBack: fault ? 1 : 0,
						status: "completed",
					});
					expect(f.proof()).toMatchObject({
						target: phase,
						jobId: f.jobId,
						attempt: 1,
					});
					expect(f.proof()!.calls).toHaveLength(count);
					expect(new Set(f.proof()!.calls.map((c) => c.attemptId)).size).toBe(
						count,
					);
					expect(JSON.stringify(f.proof())).not.toContain("資料");
					expect(f.read().phase).toBe(
						phase === "decide"
							? "waiting"
							: phase === "design"
								? "ready"
								: "completed",
					);
					if (phase === "design") expect(f.read().state.design).not.toBeNull();
					if (phase === "verify") {
						expect(result.verified).toBe(1);
						expect(f.reports()).toHaveLength(1);
					}
				} finally {
					await f.close();
				}
			},
		);
	}
}

for (const phase of ["decide", "design", "verify"] as const) {
	for (const fault of [
		"speech",
		"expired",
		"revision",
		"withdrawal",
		"source",
		"stop",
		"revocation",
		"settings",
	] as const) {
		test(phase + " discards the response after " + fault, async () => {
			const f = await adoptionFixture(phase, fault);
			try {
				const result = await f.run();
				expect(result).toMatchObject({
					before: 0,
					accepted: 0,
					status: "interrupted",
					calls: phase === "decide" ? 2 : 1,
				});
				expect(f.proof()).toBeUndefined();
				expect(f.read().state.design).toBeNull();
				expect(
					f.read().state.criteria.some((item) => item.status === "passed"),
				).toBe(false);
				expect(f.reports()).toHaveLength(0);
				if (phase === "decide") {
					expect(f.read().state.lastDecision).toBeNull();
					expect(f.read().state.next).toBeNull();
				}
			} finally {
				await f.close();
			}
		});
	}
}

test("a legacy goal with no proof survives adoption and reopening without a schema change", async () => {
	const f = await adoptionFixture("decide");
	let state;
	try {
		expect(f.proof()).toBeUndefined();
		await f.run();
		state = f.read().state;
		expect(f.proof()?.calls).toHaveLength(2);
	} finally {
		await f.close(true);
	}
	const store = openStore(f.dbPath, adoptionMigrations);
	try {
		const goals = createGoalStore(
			store,
			createGoalsService(() => new Date(0).toISOString()),
		);
		const [row] = store.read((db) => goals.progressRowsInTransaction(db));
		expect(row?.state).toEqual(state);
		expect(row?.phase).toBe("waiting");
	} finally {
		await store.close();
		rmSync(dirname(f.dbPath), { recursive: true, force: true });
	}
});

for (const fault of ["changed_quote", "missing_quote"] as const) {
	test("a design cannot retain the old criterion after " + fault, async () => {
		const f = await adoptionFixture("design", fault);
		try {
			expect(await f.run()).toMatchObject({
				calls: 1,
				before: 0,
				accepted: 0,
				status: "interrupted",
			});
			expect(f.read().state.design).toBeNull();
			expect(f.proof()).toBeUndefined();
			expect(f.read().state.criteria.some((c) => c.status === "passed")).toBe(
				false,
			);
			expect(f.reports()).toHaveLength(0);
		} finally {
			await f.close();
		}
	});
}

test("only the validated correction is adopted as the design", async () => {
	const f = await adoptionFixture("design", "corrected");
	try {
		expect(await f.run()).toMatchObject({
			calls: 2,
			accepted: 1,
			before: 0,
			status: "completed",
		});
		expect(f.proof()?.calls).toHaveLength(1);
		expect(f.read().state.design).not.toBeNull();
	} finally {
		await f.close();
	}
});

test("two invalid criterion quotes leave no accepted design or check", async () => {
	const f = await adoptionFixture("design", "invalid_quote");
	try {
		expect(await f.run()).toMatchObject({ calls: 2, accepted: 0 });
		expect(f.proof()).toBeUndefined();
		expect(f.read().state.design).toBeNull();
		expect(
			f
				.read()
				.state.evidence.some((e) =>
					e.summary.includes("goal_criterion_source_invalid"),
				),
		).toBe(true);
		expect(f.reports()).toHaveLength(0);
	} finally {
		await f.close();
	}
});
