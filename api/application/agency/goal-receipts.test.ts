import { expect, test } from "bun:test";
import type { GoalAttempt } from "eumenes-agency/agenda/runtime";
import {
	choice,
	capability,
	fixture,
	access,
	workScope,
} from "./goal-progress.fixture";
import { goalSlotBusy, receiptUnknown, goalWaitReason } from "./goal-receipts";

test("a newer owner question supersedes a queued answer even across recovery", async () => {
	let revision = 1;
	let unavailable = "";
	const accepted: string[] = [];
	function receipt(attempt: GoalAttempt) {
		return {
			status: "known" as const,
			observation: {
				producer: attempt.owner,
				ref: attempt.dispatchId,
				version: String(revision),
				digest: "receipt-" + revision,
				attempt: {
					id: attempt.id,
					dispatchId: attempt.dispatchId,
					ownerWorkId: "one",
					ownerRevision: revision,
					outcome: "running" as const,
					observed: null,
					resultRef: null,
					question: {
						ref: "q" + revision,
						prompt: "対象を教えてください。",
						expiresAtMs: 100_000,
						released: true,
					},
				},
			},
		};
	}
	const f = fixture(
		(snapshot) =>
			snapshot.attempts.length
				? { kind: "ask", missing: "範囲", question: "どの範囲ですか？" }
				: choice("read"),
		{
			sourceText: (_db, id) => id,
			surface: () => ({
				capabilities: [capability("read")],
				watches: [],
				checks: [],
			}),
			owners: {
				runner: {
					lookupInTransaction(_db, row, attempt) {
						if (row.goalId === unavailable) return { status: "unknown" };
						return attempt.ownerWorkId
							? receipt(attempt)
							: { status: "absent" };
					},
					startInTransaction: (_db, _row, attempt) => receipt(attempt),
					answerInTransaction(_db, _row, _attempt, _permit, answer) {
						accepted.push(answer.ref + ":" + answer.answer);
					},
					cancelInTransaction: () => true,
					wake() {},
				},
			},
		},
		4,
	);
	try {
		const authorize = (key: Awaited<ReturnType<typeof f.register>>) =>
			f.store.write((db) => {
				const grant = f.goals.authorizeWorkInTransaction(db, access, key, {
					operationKey: key.goalId,
					toolchainRevisionId: "test:1",
					workspace: "local",
					impact: "read",
					scope: workScope(),
				});
				f.progress.submitInTransaction(db, grant.progress);
			});
		const key = await f.register();
		await authorize(key);
		const answer = (ref: string, message: string) =>
			f.store.write((db) => {
				const result = f.goals.answerGoalQuestionInTransaction(
					db,
					access,
					key,
					ref,
					message,
					20,
				);
				expect(result.status).toBe("applied");
				if (result.status === "applied")
					f.progress.submitInTransaction(db, result.progress);
			});
		const independent = async (slot: number) => {
			const other = await f.register(slot, 10);
			await authorize(other);
			await f.until(
				() =>
					f.state(other).phase === "needs_user" ||
					f.state(other).state.problem === goalSlotBusy,
			);
			expect(f.state(other).state.questions[0]?.owner?.released).toBe(true);
		};
		await f.until(() => f.state(key).phase === "needs_user");
		unavailable = key.goalId;
		await answer("q1", "first");
		await f.until(() => f.state(key).state.problem === receiptUnknown);
		expect(accepted).toEqual([]);
		await independent(2);
		unavailable = "";
		revision++;
		f.advance(5000);
		await f.until(() =>
			f.state(key).state.questions.some((q) => q.ref === "q2"),
		);
		await f.progress.recover();
		expect(accepted).toEqual([]);
		await independent(3);
		await answer("q2", "second");
		await f.until(
			() =>
				accepted.length > 0 || f.state(key).state.problem === receiptUnknown,
		);
		expect(accepted).toEqual(["q2:second"]);
		expect(f.state(key).state.questions[0]?.delivered).toBeUndefined();
		expect(f.state(key).state.questions[1]?.delivered).toBe(true);
	} finally {
		await f.close();
	}
});

test.each(["web-note:research", "claude-code:read"])(
	"an unmetered %s yields to foreground work before dispatch but still reconciles existing receipts",
	async (operation) => {
		let busy = false;
		let available = false;
		const starts: string[] = [];
		const lookups: string[] = [];
		const f = fixture(() => choice(operation), {
			idleUntil: () => (busy ? 60_000 : null),
			surface: () => ({
				capabilities: [{ ...capability("read"), ref: operation }],
				watches: [],
				checks: [],
			}),
			owners: {
				runner: {
					lookupInTransaction(_db, _row, attempt) {
						lookups.push(attempt.dispatchId);
						return { status: available ? "absent" : "unknown" };
					},
					startInTransaction(_db, _row, attempt) {
						starts.push(attempt.dispatchId);
						return { status: "unknown" };
					},
					cancelInTransaction: () => true,
					wake() {},
				},
			},
		});
		try {
			const key = await f.register();
			await f.store.write((db) => {
				const grant = f.goals.authorizeWorkInTransaction(db, access, key, {
					operationKey: "read",
					toolchainRevisionId: "test:1",
					workspace: "local",
					impact: "read",
					scope: workScope(),
				});
				f.progress.submitInTransaction(db, grant.progress);
			});
			await f.until(() => f.state(key).state.problem === receiptUnknown);
			const poll = async () => {
				const version = f.state(key).progressVersion;
				f.advance(5000);
				await f.until(() => f.state(key).progressVersion > version);
			};
			available = true;
			busy = true;
			await poll();
			expect(starts).toEqual([]);
			busy = false;
			await poll();
			expect(starts).toEqual([lookups[0]!]);
			busy = true;
			available = false;
			const before = lookups.length;
			await poll();
			expect(lookups.length).toBeGreaterThan(before);
			expect(new Set(lookups)).toEqual(new Set(starts));
			expect(starts).toHaveLength(1);
		} finally {
			await f.close();
		}
	},
);

test("reservation and lost receipt keep one dispatch while the owner is unavailable", async () => {
	let mode: "offline" | "absent" | "unknown" | "accepted" = "offline";
	let digest = "running";
	const starts: string[] = [];
	const lookups = new Set<string>();
	const f = fixture(() => choice("read"), {
		surface: () => ({
			capabilities: [capability("read")],
			watches: [],
			checks: [],
		}),
		owners: {
			runner: {
				lookupInTransaction(_db, _row, attempt) {
					lookups.add(attempt.dispatchId);
					if (mode === "offline") throw new Error("offline");
					if (mode !== "accepted") return { status: mode };
					return {
						status: "known",
						observation: {
							producer: attempt.owner,
							ref: attempt.dispatchId,
							version: "1",
							digest,
							attempt: {
								id: attempt.id,
								dispatchId: attempt.dispatchId,
								ownerWorkId: "one",
								ownerRevision: 1,
								outcome: "running",
								observed: null,
								resultRef: null,
							},
						},
					};
				},
				startInTransaction(_db, _row, attempt) {
					starts.push(attempt.dispatchId);
					return { status: "unknown" };
				},
				cancelInTransaction: () => false,
				wake() {},
			},
		},
	});
	try {
		const key = await f.register();
		await f.store.write((db) => {
			const grant = f.goals.authorizeWorkInTransaction(db, access, key, {
				operationKey: "recovery",
				toolchainRevisionId: "test:1",
				workspace: "local",
				impact: "read",
				scope: workScope(),
			});
			f.progress.submitInTransaction(db, grant.progress);
		});
		const poll = async () => {
			const version = f.state(key).progressVersion;
			f.advance(5000);
			await f.until(
				() => f.state(key).progressVersion > version && !!f.state(key).jobId,
			);
		};
		await f.until(() => f.state(key).state.problem === receiptUnknown);
		expect(starts).toHaveLength(0);
		expect(goalWaitReason(f.state(key))).toContain("再送しません");
		mode = "absent";
		await poll();
		expect(starts).toEqual([...lookups]);
		expect(starts).toHaveLength(1);
		mode = "unknown";
		await f.progress.recover();
		await poll();
		expect(f.state(key).state.problem).toBe(receiptUnknown);
		mode = "accepted";
		await poll();
		expect(goalWaitReason(f.state(key))).toBeNull();
		digest = "conflicting version";
		await poll();
		expect(f.state(key).state.problem).toBe(receiptUnknown);
		digest = "running";
		await poll();
		expect(goalWaitReason(f.state(key))).toBeNull();
		mode = "absent";
		await poll();
		expect(f.state(key).state.problem).toBe(receiptUnknown);
		expect(starts).toHaveLength(1);
		expect([...lookups]).toEqual(starts);
	} finally {
		await f.close();
	}
});

test.each(["selected", "provided"])(
	"a repeated operation waits for a changed basis, then runs once with a %s document",
	async (kind) => {
		const starts: string[][] = [];
		const offered: string[][] = [];
		const f = fixture(
			(snapshot) => {
				offered.push(snapshot.evidence.map((item) => item.ref));
				return starts.length === 2
					? { kind: "ask", missing: "範囲", question: "どの範囲ですか？" }
					: {
							...choice("read"),
							evidenceRefs: snapshot.evidence
								.filter((item) => kind === "selected" && item.ref === "doc")
								.map((item) => item.ref),
						};
			},
			{
				sourcesCurrent: (_db, _row, refs) =>
					!starts.length || !refs.includes("withdrawn"),
				surface: () => ({
					capabilities: [capability("read")],
					watches: [],
					checks: [],
				}),
				owners: {
					runner: {
						lookupInTransaction: () => ({ status: "absent" }),
						startInTransaction(_db, _row, attempt) {
							starts.push([...attempt.step.evidenceRefs]);
							return {
								status: "known",
								observation: {
									producer: attempt.owner,
									ref: attempt.dispatchId,
									version: "1",
									digest: "attempt",
									evidence: [
										{
											ref: attempt.id,
											version: "1",
											digest: "failure",
											summary: "確認する資料が足りない",
										},
									],
									attempt: {
										id: attempt.id,
										dispatchId: attempt.dispatchId,
										ownerWorkId: attempt.dispatchId,
										ownerRevision: 1,
										outcome: "failed",
										observed: "確認する資料が足りない",
										resultRef: null,
									},
								},
							};
						},
						cancelInTransaction: () => true,
						wake() {},
					},
				},
			},
		);
		try {
			const key = await f.register();
			const notify = (version: string, sources: string[]) =>
				f.store.write((db) =>
					f.progress.notifyDocumentInTransaction(
						db,
						key,
						access,
						{
							producer: "markdown",
							ref: "file",
							version,
							digest: version,
							evidence: [
								{
									ref: "doc",
									version,
									digest: version,
									summary: "資料" + version,
									sources,
								},
							],
						},
						() => true,
						true,
					),
				);
			if (kind === "provided")
				expect(await notify("1", ["withdrawn"])).toBe("applied");
			await f.store.write((db) => {
				const grant = f.goals.authorizeWorkInTransaction(db, access, key, {
					operationKey: "test",
					toolchainRevisionId: "test:1",
					workspace: "local",
					impact: "read",
					scope: workScope(),
				});
				f.progress.submitInTransaction(db, grant.progress);
			});
			await f.until(() => f.state(key).phase === "waiting");
			expect(starts).toEqual([[]]);
			if (kind === "provided") {
				expect(offered[0]).toContain("doc");
				expect(offered[1]).not.toContain("doc");
			}
			expect(goalWaitReason(f.state(key))).toContain("新しい資料");
			expect(f.state(key).dueAtMs).toBe(120020);
			f.advance(119999);
			await f.progress.recover();
			await f.queue.tick();
			expect(starts).toEqual([[]]);
			expect(await notify("2", ["current"])).toBe("applied");
			expect(await notify("2", ["current"])).toBe("replayed");
			f.advance(1);
			await f.until(
				() =>
					f.state(key).phase === "needs_user" ||
					(f.state(key).dueAtMs ?? 0) > 120020,
			);
			expect(starts).toEqual([[], kind === "selected" ? ["doc"] : []]);
			expect(f.state(key).phase).toBe("needs_user");
			expect(f.state(key).state.questions).toHaveLength(1);
		} finally {
			await f.close();
		}
	},
);
