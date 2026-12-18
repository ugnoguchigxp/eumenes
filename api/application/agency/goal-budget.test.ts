import { goalProgressEnabled, initiativeLimits } from "./goal-budget";
import { expect, test } from "bun:test";
import { actionReservation, pendingActions } from "../../domains/goals";
import {
	access,
	choice,
	fixture,
	capability,
	workScope,
} from "./goal-progress.fixture";
import { receiptUnknown } from "./goal-receipts";

const limits = {
	timeZone: "Asia/Tokyo",
	durationMs: 90_000,
	dailyLimit: 1,
	maxConcurrent: 1,
	dailyCostLimit: 0,
	runCostLimit: 0,
};
const active = () => ({
	available: true,
	version: "on",
	all: false,
	speech: false,
	experience: true,
	rules: [],
	nextAt: null,
});
test("registered work with no selected conversation, no calendar event and experience stopped is accepted once after recovery", async () => {
	const started: string[] = [];
	let present = false,
		quoted = true,
		received = false;
	const f = fixture(
		(snapshot) =>
			snapshot.attempts.length
				? { kind: "ask", question: "対象はどちらですか？", missing: "対象" }
				: choice("read"),
		{
			actionLimits: () => limits,
			initiative: active,
			idleUntil: () => (present ? 40000 : null),
			surface: () => ({
				capabilities: [capability("read")],
				watches: [],
				checks: [],
			}),
			owners: {
				runner: {
					quoteInTransaction: () =>
						quoted ? { cost: 0, durationMs: 60_000 } : null,
					startInTransaction(db, _, attempt) {
						expect(
							actionReservation(db, {
								principal: access.principal,
								operationId: attempt.dispatchId,
							})?.state,
						).toBe("sent");
						started.push(attempt.dispatchId);
						return { status: "unknown" };
					},
					lookupInTransaction(_db, _row, a) {
						if (!received) return { status: "absent" };
						return {
							status: "known",
							observation: {
								producer: a.owner,
								ref: a.dispatchId,
								version: "1",
								digest: "ok",
								attempt: {
									id: a.id,
									dispatchId: a.dispatchId,
									ownerWorkId: "receipt",
									ownerRevision: 1,
									outcome: "succeeded",
									observed: "確認",
									resultRef: "result",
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
	const register = async (slot: number) => {
		const key = await f.register(slot);
		await f.store.write((db) => {
			const grant = f.goals.authorizeWorkInTransaction(db, access, key, {
				operationKey: "read-" + slot,
				toolchainRevisionId: "test:1",
				workspace: "local",
				impact: "read",
				scope: workScope(),
			});
			f.progress.submitInTransaction(db, grant.progress);
		});
		return key;
	};
	try {
		const key = await register(1);
		expect(f.state(key).deliveryConversationId).toBeNull();
		await f.progress.recover();
		await f.until(() => f.state(key).state.problem === receiptUnknown);
		expect(started).toHaveLength(1);
		expect(f.decisions()).toBe(1);
		const attempt = f.state(key).currentWorkId;
		const version = f.state(key).progressVersion;
		await f.progress.recover();
		f.advance(5000);
		await f.until(() => f.state(key).progressVersion > version);
		expect(f.state(key).currentWorkId).toBe(attempt);
		expect(started).toHaveLength(1);
		expect(f.store.read((db) => pendingActions(db, access.principal))).toBe(1);
		received = true;
		f.advance(5000);
		await f.until(() => f.state(key).phase === "needs_user");
		expect(f.store.read((db) => pendingActions(db, access.principal))).toBe(0);
		expect(
			f.store.read(
				(db) =>
					actionReservation(db, {
						principal: access.principal,
						operationId: started[0]!,
					})?.state,
			),
		).toBe("done");
		expect(started).toHaveLength(1);
		quoted = false;
		present = true;
		const other = await register(2);
		const otherVersion = f.state(other).progressVersion;
		await f.until(() => f.state(other).progressVersion > otherVersion);
		expect(f.state(other).dueAtMs).toBe(40000);
		present = false;
		f.advance(30000);
		await f.until(
			() =>
				f.state(other).state.problem?.startsWith("goal_action_hold") === true,
		);
		expect(started).toHaveLength(1);
		expect(f.state(other).currentWorkId).toBeNull();
	} finally {
		await f.close();
	}
}, 12000);

test("rolling back a metered goal reconciles a sent receipt but never starts or adopts on the old path", async () => {
	let enabled = true,
		complete = false,
		starts = 0;
	const settings = () => ({
		actions: { enabled: true, maxConcurrent: 1, dailyLimit: 1 },
		interests: [],
		emotion: false,
		initiative: {
			automaticReports: false,
			memoryChanges: true,
			goalInitiative: enabled,
			experience: false,
			curiosity: "off" as const,
			timeZone: "Asia/Tokyo",
			dailyCostLimit: 0,
			runCostLimit: 0,
		},
	});
	const f = fixture(() => choice("read"), {
		enabled: () => goalProgressEnabled(settings()),
		actionLimits: () => initiativeLimits(settings()),
		initiative: active,
		surface: () => ({
			capabilities: [capability("read")],
			watches: [],
			checks: [],
		}),
		owners: {
			runner: {
				quoteInTransaction: () => ({ cost: 0, durationMs: 60000 }),
				startInTransaction() {
					starts++;
					return { status: "unknown" };
				},
				lookupInTransaction(_db, _row, a) {
					if (!complete) return { status: "absent" };
					return {
						status: "known",
						observation: {
							producer: a.owner,
							ref: a.dispatchId,
							version: "1",
							digest: "old",
							attempt: {
								id: a.id,
								dispatchId: a.dispatchId,
								ownerWorkId: "receipt",
								ownerRevision: 1,
								outcome: "succeeded",
								observed: "stale",
								resultRef: "old",
							},
						},
					};
				},
				cancelInTransaction: () => false,
				wake() {},
			},
		},
	});
	try {
		const key = await f.register(1);
		await f.store.write((db) => {
			const grant = f.goals.authorizeWorkInTransaction(db, access, key, {
				operationKey: "first",
				toolchainRevisionId: "test:1",
				workspace: "local",
				impact: "read",
				scope: workScope(),
			});
			f.progress.submitInTransaction(db, grant.progress);
		});
		await f.until(() => f.state(key).state.problem === receiptUnknown);
		enabled = false;
		complete = true;
		const second = await f.register(2);
		await f.progress.recover();
		f.advance(5000);
		await f.until(() => f.state(key).currentWorkId === null);
		await f.progress.recover();
		await f.queue.tick();
		expect(f.store.read((db) => pendingActions(db, access.principal))).toBe(0);
		expect(f.state(key).state.problem).toBe("goal_action_retired");
		expect(f.state(key).phase).not.toBe("completed");
		expect(f.state(second).jobId).toBeNull();
		expect(f.decisions()).toBe(1);
		expect(starts).toBe(1);
	} finally {
		await f.close();
	}
});
