import { expect, test } from "bun:test";
import { createCuriosityHost } from "./curiosity-host";
import { withCuriosity } from "./curiosity-host.fixture";
import { GOAL_IDLE_AFTER_MS } from "./registered-goals";

test("two notifications share one idle slot; a new question cannot spend it again", () =>
	withCuriosity(async (f) => {
		const host = f.host();
		const first = host.step();
		expect(await host.step()).toMatchObject({ reason: "in_flight" });
		expect((await first).status).toBe("adopted");
		expect(await f.host().step()).toMatchObject({ reason: "closed" });
		f.candidate.questionId = "next";
		f.candidate.operationKey = "op-2";
		expect(await f.host().step()).toMatchObject({ reason: "idle_used" });
		expect(f.db.cost()).toBe(1);
		f.availability.idleId = "window-2";
		expect((await host.step()).status).toBe("adopted");
		f.availability.idleId = "window-3";
		f.candidate.operationKey = "op-3";
		expect(await host.step()).toMatchObject({ reason: "budget" });
		expect(f.state.reads).toBe(2);
		expect(f.db.cost()).toBe(2);
	}));

test("reservation rollback sends nothing; activity after commit still prevents the read", async () => {
	await withCuriosity(async (f) => {
		const p = f.ports(),
			reserve = p.reserve;
		p.reserve = (...args) => {
			reserve(...args);
			throw new Error("rollback");
		};
		expect((await createCuriosityHost(p).step()).status).toBe("held");
		expect(f.state.reads).toBe(0);
		expect(f.db.status("op-1")).toBeNull();
	});
	await withCuriosity(async (f) => {
		const unsubscribe = f.db.store.onCommit(() => {
			f.availability.work = "runnable";
		});
		try {
			expect((await f.host().step()).status).toBe("held");
			expect(f.state.reads).toBe(0);
			expect(f.db.status("op-1")?.status).toBe("discarded");
		} finally {
			unsubscribe();
		}
	});
});

test("owner accepted but host lost its receipt; unknown stays parked, recovery only looks up the same key", () =>
	withCuriosity(async (f) => {
		const p = f.ports();
		p.remember = () => {
			throw new Error("crash before receipt commit");
		};
		expect((await createCuriosityHost(p).step()).status).toBe("held");
		expect(f.db.status("op-1")?.receipt).toBeNull();
		expect(f.state.reads).toBe(1);
		await f.db.reopen();
		const recovering = f.ports();
		recovering.lookup = async () => {
			throw new Error("owner offline");
		};
		expect(await createCuriosityHost(recovering).step()).toMatchObject({
			reason: "receipt_unknown",
		});
		recovering.lookup = async () => ({ status: "unknown" });
		expect(await createCuriosityHost(recovering).step()).toMatchObject({
			reason: "receipt_unknown",
		});
		expect(f.state.reads).toBe(1);
		expect(f.state.resolutions).toBe(0);
		expect((await f.host().step()).status).toBe("adopted");
		expect(f.db.status("op-1")).toMatchObject({
			receipt: "receipt-op-1",
			status: "adopted",
			result_ref: "verified-ref",
		});
		await f.db.reopen();
		expect(await f.host().step()).toMatchObject({ reason: "closed" });
		expect([f.state.reads, f.state.resolutions, f.db.cost()]).toEqual([
			1, 1, 1,
		]);
	}));

test("only authoritative absence before any acceptance allows a new send on the original key", () =>
	withCuriosity(async (f) => {
		const p = f.ports();
		p.read = async () => {
			throw new Error("not sent");
		};
		expect((await createCuriosityHost(p).step()).status).toBe("held");
		await f.db.reopen();
		expect((await f.host().step()).status).toBe("adopted");
		expect(f.state.lookups).toBe(1);
		expect([...f.state.owner.keys()]).toEqual(["op-1"]);
		expect(f.db.cost()).toBe(1);
	}));

test("pending receipts survive reopen; disappearance, wrong receipt or result key cannot authorize adoption", () =>
	withCuriosity(async (f) => {
		const p = f.ports(),
			read = p.read;
		p.read = async (c, signal) => {
			const { operationKey, receiptId } = await read(c, signal);
			return { status: "pending", operationKey, receiptId };
		};
		expect(await createCuriosityHost(p).step()).toMatchObject({
			reason: "pending",
		});
		await f.db.reopen();
		const receipt = f.state.owner.get("op-1");
		if (receipt?.status !== "complete")
			throw new Error("fixture receipt missing");
		const recovery = f.ports();
		for (const answer of [
			{ status: "absent" as const },
			{ ...receipt, receiptId: "another" },
			{ ...receipt, operationKey: "another" },
			{ ...receipt, result: { ...receipt.result, operationKey: "another" } },
			{
				...receipt,
				result: {
					...receipt.result,
					method: { id: "mock", version: "changed" },
				},
			},
		]) {
			recovery.lookup = async () => answer;
			expect((await createCuriosityHost(recovery).step()).status).toBe("held");
		}
		expect(f.state.resolutions).toBe(0);
		expect((await f.host().step()).status).toBe("adopted");
		expect(f.state.reads).toBe(1);
		expect(f.db.cost()).toBe(1);
	}));

test("rolling back acceptance leaves no result; same receipt is finalized once", () =>
	withCuriosity(async (f) => {
		const p = f.ports(),
			finish = p.finish;
		p.finish = (...args) => {
			finish(...args);
			throw new Error("rollback");
		};
		expect((await createCuriosityHost(p).step()).status).toBe("held");
		expect(f.db.status("op-1")).toMatchObject({
			status: "reserved",
			result_ref: null,
		});
		await f.db.reopen();
		expect((await f.host().step()).status).toBe("adopted");
		expect(f.db.cost()).toBe(1);
		expect(f.state.reads).toBe(1);
		expect(f.db.status("op-1")).toMatchObject({
			status: "adopted",
			result_ref: "verified-ref",
		});
	}));

test("invalidated scope, resource, source, priority, permission or budget between lookup and adoption discards the late result", async () => {
	for (const change of [
		"scope",
		"principal",
		"target",
		"grant",
		"source",
		"work",
		"budget",
		"reserved",
		"stopped",
		"idle",
		"deadline",
	]) {
		await withCuriosity(async (f) => {
			const p = f.ports(),
				read = p.read;
			p.read = async (c, signal) => {
				const receipt = await read(c, signal);
				switch (change) {
					case "scope":
						f.context.scope = "other";
						break;
					case "principal":
						f.context.principal = "other";
						break;
					case "target":
						f.context.target = "other";
						break;
					case "grant":
						f.state.permitted = false;
						break;
					case "source":
						f.state.revision = "corrected";
						break;
					case "work":
						f.availability.work = "report";
						break;
					case "budget":
						f.limits.maxCost = 0;
						break;
					case "reserved":
						f.availability.resources = "reserved";
						break;
					case "stopped":
						f.availability.stopped = true;
						break;
					case "idle":
						f.availability.idleId = "other";
						break;
					case "deadline":
						f.state.now += p.maxDurationMs;
						break;
				}
				return receipt;
			};
			expect((await createCuriosityHost(p).step()).status).toBe("held");
			expect(f.state.resolutions).toBe(0);
			expect(f.db.status("op-1")).toMatchObject({
				status: "discarded",
				result_ref: null,
			});
		});
	}
});

test("a foreground interruption, speech, screen input or host closure cancels immediately, even when the owner ignores it", async () => {
	for (const change of ["foreground", "speech", "screen", "close"]) {
		await withCuriosity(async (f) => {
			const p = f.ports(),
				read = p.read;
			const started = Promise.withResolvers<AbortSignal>();
			const release = Promise.withResolvers<void>();
			p.read = async (c, signal) => {
				const receipt = await read(c, signal);
				started.resolve(signal);
				await release.promise;
				return receipt;
			};
			const host = createCuriosityHost(p);
			const pending = host.step();
			const signal = await started.promise;
			if (change === "foreground") {
				f.setBusy(true);
				f.setBusy(false);
			}
			if (change === "speech") f.speech();
			if (change === "screen") host.interrupt();
			if (change === "close") host.close();
			expect(signal.aborted).toBe(true);
			f.state.now += GOAL_IDLE_AFTER_MS;
			release.resolve();
			expect(await pending).toMatchObject({ reason: "interrupted" });
			expect(f.db.status("op-1")?.status).toBe("discarded");
			await f.db.reopen();
			expect((await f.host().step()).status).toBe("held");
			expect(f.state.resolutions).toBe(0);
			expect(f.state.reads).toBe(1);
		});
	}
});

test("a rejected observation cannot be adopted or retried after restart", () =>
	withCuriosity(async (f) => {
		const p = f.ports();
		p.engine!.resolve = () => ({ status: "rejected", reason: "mismatch" });
		expect(await createCuriosityHost(p).step()).toEqual({
			status: "rejected",
			reason: "mismatch",
		});
		await f.db.reopen();
		expect(await f.host().step()).toMatchObject({ reason: "closed" });
		expect(f.db.status("op-1")).toMatchObject({
			status: "rejected",
			result_ref: null,
			rejection: "mismatch",
		});
		expect(f.state.reads).toBe(1);
	}));

test("two hosts cannot redispatch while the owner is still accepting a read", () =>
	withCuriosity(async (f) => {
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const p = f.ports(),
			read = p.read;
		p.read = async (...args) => {
			started.resolve();
			await release.promise;
			return read(...args);
		};
		const first = createCuriosityHost(p).step();
		await started.promise;
		const other = await f.host().step();
		const dispatched = f.state.reads;
		release.resolve();
		const completed = await first;
		expect(other).toMatchObject({ status: "held", reason: "in_flight" });
		expect(dispatched).toBe(0);
		expect(completed.status).toBe("adopted");
		expect([f.state.reads, f.state.resolutions, f.db.cost()]).toEqual([
			1, 1, 1,
		]);
	}));

test("a known unsent reservation releases its cost, while an uncertain send still reserves it", async () => {
	for (const sent of [false, true]) {
		await withCuriosity(async (f) => {
			f.limits.maxCost = 1;
			const p = f.ports();
			const stop = f.db.store.onCommit(() => {
				if (!sent) f.availability.work = "runnable";
			});
			p.read = async () => {
				throw new Error("in doubt");
			};
			try {
				expect((await createCuriosityHost(p).step()).status).toBe("held");
			} finally {
				stop();
			}
			expect(f.state.reads).toBe(0);
			f.availability.work = "clear";
			f.availability.idleId = "window-2";
			f.candidate.operationKey = "op-2";
			const next = await f.host().step();
			expect(next.status).toBe(sent ? "held" : "adopted");
			expect(f.db.cost()).toBe(sent ? 0 : 1);
		});
	}
});

test("a reduced aggregate budget prevents both recovery and adoption after earlier spending", async () => {
	for (const at of ["recovery", "adoption"]) {
		await withCuriosity(async (f) => {
			expect((await f.host().step()).status).toBe("adopted");
			f.availability.idleId = "window-2";
			f.candidate.operationKey = "op-2";
			const p = f.ports(),
				read = p.read;
			p.read = async (...args) => {
				if (at === "recovery") throw new Error("before acceptance");
				const receipt = await read(...args);
				f.limits.maxCost = 1;
				return receipt;
			};
			let next = await createCuriosityHost(p).step();
			if (at === "recovery") {
				await f.db.reopen();
				f.limits.maxCost = 1;
				next = await f.host().step();
			}
			expect(next).toMatchObject({ status: "held", reason: "budget" });
			expect(f.state.resolutions).toBe(1);
			expect(f.state.reads).toBe(at === "recovery" ? 1 : 2);
		});
	}
});

test("interrupting receipt recovery cancels the lookup and never adopts its late answer", () =>
	withCuriosity(async (f) => {
		const p = f.ports();
		p.remember = () => {
			throw new Error("crash");
		};
		await createCuriosityHost(p).step();
		await f.db.reopen();
		const recovering = f.ports();
		const started = Promise.withResolvers<AbortSignal>();
		const release = Promise.withResolvers<void>();
		recovering.lookup = async (key, signal) => {
			started.resolve(signal);
			await release.promise;
			return f.state.owner.get(key)!;
		};
		const host = createCuriosityHost(recovering);
		const step = host.step();
		const signal = await started.promise;
		host.close();
		release.resolve();
		expect((await step).status).toBe("held");
		expect(signal?.aborted).toBe(true);
		expect(f.state.resolutions).toBe(0);
		expect(f.db.status("op-1")?.status).toBe("discarded");
	}));

test("cancelling inside the writer or refusing the final write cannot leave an adopted result", async () => {
	for (const stop of ["cancel", "refuse"]) {
		await withCuriosity(async (f) => {
			const p = f.ports(),
				finish = p.finish;
			const host = createCuriosityHost(p);
			p.finish = (...args) => {
				const ok = finish(...args);
				if (stop === "cancel") host.interrupt();
				return stop !== "refuse" && ok;
			};
			expect((await host.step()).status).toBe("held");
			expect(f.db.status("op-1")?.result_ref).toBeNull();
			expect(f.db.status("op-1")?.status).toBe(
				stop === "cancel" ? "discarded" : "reserved",
			);
			await f.db.reopen();
			expect((await f.host().step()).status).toBe(
				stop === "cancel" ? "held" : "adopted",
			);
			expect(f.db.cost()).toBe(1);
			expect(f.state.reads).toBe(1);
		});
	}
});

test("a pending receipt invalidated before it is recorded cannot be adopted after re-enabling", () =>
	withCuriosity(async (f) => {
		const p = f.ports(),
			read = p.read;
		p.read = async (c, signal) => {
			const receipt = await read(c, signal);
			f.availability.enabled = false;
			return {
				status: "pending",
				operationKey: c.operationKey,
				receiptId: receipt.receiptId,
			};
		};
		expect((await createCuriosityHost(p).step()).status).toBe("held");
		f.availability.enabled = true;
		await f.db.reopen();
		expect((await f.host().step()).status).toBe("held");
		expect(f.db.status("op-1")?.status).toBe("discarded");
		expect(f.state.reads).toBe(1);
		expect(f.state.resolutions).toBe(0);
	}));

test("an interrupted reservation known never sent can resume in a new idle interval", () =>
	withCuriosity(async (f) => {
		const unsubscribe = f.db.store.onCommit(() => {
			f.availability.stopped = true;
		});
		try {
			expect((await f.host().step()).status).toBe("held");
		} finally {
			unsubscribe();
		}
		expect(f.db.status("op-1")?.unsent).toBe(1);
		f.availability.stopped = false;
		expect((await f.host().step()).status).toBe("held");
		expect(f.state.reads).toBe(0);
		f.availability.idleId = "window-2";
		expect((await f.host().step()).status).toBe("adopted");
		expect(f.state.reads).toBe(1);
		expect(f.db.cost()).toBe(1);
	}));
