import { expect, test } from "bun:test";
import { cycleOf, withCycle } from "./goal-deliberation";
import { access, fixture, source } from "./goal-progress.fixture";

test("startup closes a legacy continue question once and schedules the goal without an answer", async () => {
	const f = fixture(() => ({ kind: "wait", watchRef: "document" }));
	try {
		const key = await f.register(1, 50, source.id);
		const old = await f.store.write((db) => {
			const row = f.goals.progressInTransaction(db, access, key)!;
			return f.goals.transitionProgressInTransaction(
				db,
				access,
				row,
				row.progressVersion,
				(current) => ({
					phase: "needs_user",
					state: withCycle(
						{
							...current.state,
							questions: [
								{
									ref: "old-continue",
									criterionIds: ["root"],
									missing: "続けてよいかと、やり方の指定",
									question:
										"達成を確かめられていません。\n続けてよいか、やり方の指定があれば教えてください。",
								},
							],
						},
						{ ...cycleOf(current), thoughts: 4 },
					),
				}),
			);
		});
		expect(old?.phase).toBe("needs_user");
		await f.progress.recover();
		const recovered = f.state(key);
		expect(recovered.phase).toBe("ready");
		expect(cycleOf(recovered).thoughts).toBe(0);
		expect(recovered.state.questions[0]).toMatchObject({
			ref: "old-continue",
			resolution: expect.any(Object),
		});
		expect(recovered.state.questions[0]?.answeredBy).toBeUndefined();
		await f.progress.recover();
		expect(f.state(key).jobId).toBe(recovered.jobId);
		await f.until(() => f.state(key).phase === "waiting");
		expect(f.decisions()).toBe(1);
	} finally {
		await f.close();
	}
});

test("startup resumes legacy design failures once with the same configuration and current read permission", async () => {
	let stale = false;
	const f = fixture(
		() => ({
			kind: "ask",
			missing: "情報",
			question: "確認に必要な情報を教えてください。",
		}),
		{
			sourcesCurrent: (_db, _row, refs) =>
				!stale || !refs.includes("stale-source"),
			reconcileConfiguration: (_db, row) => row,
			surface: (_db, _row, permit) => ({
				capabilities: permit
					? [
							{
								ref: "read",
								owner: "worker",
								description: "参照先の現在値を読む",
								allowedScope: "registered",
								bindingRevisionId: "worker:1",
								effect: "read",
							},
						]
					: [],
				checks: [],
				watches: [],
			}),
			owners: {
				worker: {
					startInTransaction: () => ({ status: "absent" }),
					lookupInTransaction: () => ({ status: "absent" }),
					cancelInTransaction: () => true,
					wake() {},
				},
			},
		},
		8,
	);
	try {
		const live = await f.register(1, 50, source.id);
		const forgotten = await f.register(2, 50, "stale-source");
		const withdrawn = await f.register(3, 50, source.id);
		const noRead = await f.register(4, 50, source.id);
		f.progress.close();
		await f.store.write((db) => {
			for (const key of [live, forgotten, withdrawn, noRead]) {
				const row =
					key === noRead
						? f.goals.progressInTransaction(db, access, key)!
						: f.goals.authorizeWorkInTransaction(db, access, key, {
								operationKey: `policy:${key.goalId}`,
								toolchainRevisionId: "worker:1",
								workspace: "registered",
								impact: "read",
								scope: {
									version: 1,
									basis: { kind: "policy", revision: "worker:1" },
									workspaceRef: "registered",
									baselineCommit: "binding:1",
									readablePaths: ["/registered/result.txt"],
									writablePaths: [],
									checks: [],
									expiresAtMs: null,
								},
							}).progress;
				const waiting = f.goals.transitionProgressInTransaction(
					db,
					access,
					row,
					row.progressVersion,
					(current) => ({
						phase: "waiting",
						state: {
							...current.state,
							problem: "goal_criterion_source_invalid",
							watch: {
								ref: "configuration-or-input",
								condition: "推論経路が更新される",
								producer: "goal-configuration",
								dueAtMs: null,
							},
						},
					}),
				)!;
				f.progress.submitInTransaction(db, waiting);
			}
			f.goals.withdrawInTransaction(
				db,
				access,
				{
					slot: 3,
					goalId: withdrawn.goalId,
					revision: withdrawn.goalRevision,
				},
				{ source },
			);
			f.goals.setGoalScopeControlInTransaction(db, access, "work", {
				allUntilMs: 50_000,
				speechUntilMs: null,
			});
		});
		stale = true;
		const untouched = [forgotten, withdrawn, noRead].map(f.state);
		await f.progress.recover();
		const resumed = f.state(live);
		expect(resumed.phase).toBe("ready");
		expect(f.queue.get(resumed.jobId!)?.availableAtMs).toBe(50_000);
		await f.progress.recover();
		expect(f.state(live).jobId).toBe(resumed.jobId);
		await f.queue.tick();
		expect(f.decisions()).toBe(0);
		f.advance(50_000);
		await f.until(() => f.state(live).phase === "needs_user");
		expect(f.decisions()).toBe(1);
		await f.progress.recover();
		await f.queue.tick();
		expect(f.decisions()).toBe(1);
		expect([forgotten, withdrawn, noRead].map(f.state)).toEqual(untouched);
	} finally {
		await f.close();
	}
});
