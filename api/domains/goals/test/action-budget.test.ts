import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import {
	reserveActionInTransaction,
	actionReservation,
	advanceActionInTransaction,
	actionBasis,
	actionRun,
	reserveThoughtInTransaction,
	pauseThoughtInTransaction,
	migrations,
	pendingActions,
} from "..";
const limits = {
	timeZone: "Asia/Tokyo",
	maxConcurrent: 1,
	dailyLimit: 1,
	dailyCostLimit: 3,
	runCostLimit: 3,
	durationMs: 90_000,
};
const request = {
	principal: "owner",
	runKey: "run",
	target: "goal-a-1",
	method: "read",
	evidence: "v1",
	operationId: "original",
	authority: "granted-1",
	cost: 2,
	durationMs: 90000,
};
const nearMidnight = Date.parse("2026-12-18T14:59:59.000Z");
test("one shared slot, a receipt across midnight and no second dispatch after a lost acknowledgement", async () => {
	const dir = mkdtempSync(join(tmpdir(), "action-")),
		path = join(dir, "db");
	let store = openStore(path, migrations);
	const reserve = (input = request, at = nearMidnight) =>
		store.write((db) => reserveActionInTransaction(db, input, limits, at));
	const other = {
		...request,
		operationId: "curiosity",
		target: "question",
		runKey: "later",
	};
	try {
		const race = await Promise.all([reserve(), reserve(other)]);
		expect(race.map((r) => r.status)).toEqual(["reserved", "refused"]);
		expect(await reserve({ ...request, cost: 1 })).toMatchObject({
			status: "refused",
			reason: "conflict",
		});
		expect(await reserve({ ...request, target: "wrong" })).toMatchObject({
			status: "refused",
			reason: "conflict",
		});
		await store.close();
		store = openStore(path, migrations);
		expect(await reserve()).toMatchObject({
			status: "recover",
			reservation: { day: "2026-12-18", state: "reserved" },
		});
		await store.write((db) =>
			expect(
				advanceActionInTransaction(db, request, {
					state: "sent",
					now: nearMidnight,
					basis: actionBasis(request),
				}),
			).toBe(true),
		);
		await store.close();
		store = openStore(path, migrations);
		expect(await reserve(other, nearMidnight + 2000)).toMatchObject({
			reason: "busy",
		});
		expect(await reserve(request, nearMidnight + 2000)).toMatchObject({
			status: "recover",
			reservation: { state: "sent" },
		});
		await store.write((db) => {
			expect(
				advanceActionInTransaction(db, request, {
					state: "sent",
					now: nearMidnight,
					basis: actionBasis(request),
				}),
			).toBe(false);
			expect(
				advanceActionInTransaction(db, request, {
					state: "released",
					absent: true,
					senderStopped: true,
				}),
			).toBe(false);
			expect(pendingActions(db, "owner")).toBe(1);
			expect(
				advanceActionInTransaction(db, request, {
					state: "accepted",
					receipt: "abc",
				}),
			).toBe(true);
			expect(
				advanceActionInTransaction(db, request, {
					state: "done",
					receipt: "wrong",
				}),
			).toBe(false);
			expect(
				advanceActionInTransaction(db, request, {
					state: "done",
					receipt: "abc",
				}),
			).toBe(true);
		});
		expect(await reserve(other)).toMatchObject({ reason: "daily" });
		expect(await reserve(other, nearMidnight + 2000)).toMatchObject({
			status: "reserved",
			reservation: { day: "2026-12-19" },
		});
		expect(store.read((db) => actionReservation(db, request)?.state)).toBe(
			"done",
		);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
test("unknown budgets fail closed, three thought charges survive a reboot, the fifth call cannot run", async () => {
	const dir = mkdtempSync(join(tmpdir(), "run-")),
		path = join(dir, "db");
	let store = openStore(path, migrations);
	try {
		const charge = (at: number) =>
			store.write((db) =>
				reserveThoughtInTransaction(db, "owner", "run", limits, at),
			);
		for (let i = 0; i < 3; i++) expect((await charge(i))?.thoughts).toBe(i + 1);
		await store.close();
		store = openStore(path, migrations);
		expect((await charge(5))?.thoughts).toBe(4);
		expect(await charge(6)).toBeNull();
		await store.write((db) => {
			expect(actionRun(db, "owner", "run")?.deadline).toBe(90000);
			expect(
				reserveActionInTransaction(db, request, limits, 90000),
			).toMatchObject({ reason: "deadline" });
			for (const invalid of [
				{ timeZone: "" },
				{ runCostLimit: NaN },
				{ durationMs: 0 },
				{ dailyLimit: 0 },
				{ maxConcurrent: 0 },
				{ dailyCostLimit: 1 },
			])
				expect(
					reserveActionInTransaction(db, request, { ...limits, ...invalid }, 10)
						.status,
				).toBe("refused");
			expect(pendingActions(db, "owner")).toEqual(0);
			expect(reserveActionInTransaction(db, request, limits, 10).status).toBe(
				"reserved",
			);
			expect(
				advanceActionInTransaction(db, request, {
					state: "released",
					absent: true,
					senderStopped: true,
				}),
			).toBe(true);
			expect(
				reserveActionInTransaction(
					db,
					{ ...request, operationId: "next" },
					limits,
					20,
				).status,
			).toBe("reserved");
		});
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a preempted planner retains its charge and unused time across a reboot", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pause-plan-")),
		path = join(dir, "db");
	let store = openStore(path, migrations);
	try {
		await store.write((db) => {
			expect(reserveThoughtInTransaction(db, "p", "r", limits, 0)).toEqual({
				thoughts: 1,
				deadline: 90000,
			});
			expect(pauseThoughtInTransaction(db, "p", "r", 2, 35000)).toBe(false);
			expect(pauseThoughtInTransaction(db, "p", "r", 1, 35000)).toBe(true);
			expect(pauseThoughtInTransaction(db, "p", "r", 1, 35001)).toBe(false);
			expect(
				reserveActionInTransaction(
					db,
					{ ...request, principal: "p", runKey: "r" },
					limits,
					40000,
				).status,
			).toBe("refused");
		});
		await store.close();
		store = openStore(path, migrations);
		await store.write((db) => {
			expect(reserveThoughtInTransaction(db, "p", "r", limits, 320000)).toEqual(
				{ thoughts: 2, deadline: 375000 },
			);
			expect(pauseThoughtInTransaction(db, "p", "r", 2, 375000)).toBe(false);
			expect(
				reserveThoughtInTransaction(db, "p", "r", limits, 375000),
			).toBeNull();
		});
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("separate readDailyLimit allows ten reads without spending the write quota, and maxDurationMs permits long runs", async () => {
	const dir = mkdtempSync(join(tmpdir(), "read-limit-")),
		path = join(dir, "db");
	const store = openStore(path, migrations);
	const splitLimits = {
		timeZone: "Asia/Tokyo",
		maxConcurrent: 1,
		dailyLimit: 2,
		readDailyLimit: 10,
		dailyCostLimit: 0,
		runCostLimit: 0,
		durationMs: 900_000,
		maxDurationMs: 1_800_000,
	};
	const at = Date.parse("2026-12-22T03:00:00.000Z");
	try {
		await store.write((db) => {
			for (let i = 0; i < 10; i++) {
				const req = {
					...request,
					operationId: `read-${i}`,
					runKey: `read-run-${i}`,
					target: `t-${i}`,
					method: `web-note-${i}`,
					cost: 0,
					durationMs: 900_000,
					readOnly: true,
				};
				const claimed = reserveActionInTransaction(db, req, splitLimits, at);
				expect(claimed.status).toBe("reserved");
				if (claimed.status === "reserved") {
					expect(actionRun(db, "owner", req.runKey)?.deadline).toBe(
						at + 900_000,
					);
					expect(
						advanceActionInTransaction(db, req, {
							state: "sent",
							now: at,
							basis: claimed.reservation.basis,
						}),
					).toBe(true);
					expect(
						advanceActionInTransaction(db, req, {
							state: "done",
							receipt: `rcpt-${i}`,
						}),
					).toBe(true);
				}
			}
			const eleventh = reserveActionInTransaction(
				db,
				{
					...request,
					operationId: "read-10",
					runKey: "read-run-10",
					target: "t-10",
					method: "web-note-10",
					cost: 0,
					durationMs: 900_000,
					readOnly: true,
				},
				splitLimits,
				at,
			);
			expect(eleventh).toMatchObject({ status: "refused", reason: "daily" });
			const writeReq = {
				...request,
				operationId: "write-0",
				runKey: "write-run-0",
				target: "w-0",
				method: "claude-edit-0",
				cost: 0,
				durationMs: 1_800_000,
				readOnly: false,
			};
			expect(
				reserveActionInTransaction(db, writeReq, splitLimits, at).status,
			).toBe("reserved");
		});
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
