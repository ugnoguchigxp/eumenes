import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { agendaFixture } from "./always-on.fixture";
import { createAgendaScope } from "./always-on-scope";
import { createGoalAgenda } from "./goal-agenda";
import { GOAL_IDLE_AFTER_MS } from "./registered-goals";
import { createCuriosityHost } from "./curiosity-host";
import { withCuriosity } from "./curiosity-host.fixture";
import {
	curiosityConversations,
	type CuriosityAvailability,
} from "./curiosity-input";

test("an absent package or disabled host never reads, writes, evaluates or starts work", async () => {
	expect(await createCuriosityHost().step()).toEqual({ status: "disabled" });
	await withCuriosity(async (f) => {
		const ports = f.ports();
		let reads = 0,
			writes = 0;
		ports.availability = () => {
			reads++;
			return null;
		};
		const stop = f.db.store.onCommit(() => {
			writes++;
		});
		try {
			for (const host of [
				createCuriosityHost({ ...ports, mode: "off" }),
				createCuriosityHost({ ...ports, engine: undefined }),
				createCuriosityHost({ ...ports, mode: "observe", engine: undefined }),
			])
				expect(await host.step()).toEqual({ status: "disabled" });
			expect([
				reads,
				writes,
				f.state.snapshots,
				f.state.evaluations,
				f.state.reads,
			]).toEqual([0, 0, 0, 0, 0]);
		} finally {
			stop();
		}
	});
});

test("observing one offered candidate doesn't wake the empty goal host, change the conversation or commit data", async () => {
	const f = await agendaFixture({ goals: { analysisMs: 30_000 } });
	try {
		await f.start();
		const goals = createGoalAgenda({
			deps: f.deps,
			now: () => f.now,
			active: () => undefined,
			scope: () => undefined,
			idle: () => true,
		})!;
		expect(goals.registered()).toBe(0);
		expect(goals.nextAt()).toBeNull();
		const before = structuredClone(f.host.inspect("ao")!.snapshot);
		const requests = f.requests.length;
		let writes = 0;
		const stop = f.h.store.onCommit(() => {
			writes++;
		});
		try {
			await withCuriosity(async (fixture) => {
				const observer = createCuriosityHost({
					...fixture.ports(),
					mode: "observe",
					store: f.h.store,
				});
				expect(await observer.step()).toMatchObject({
					status: "candidate",
					candidate: fixture.candidate,
				});
				expect(fixture.state.reads).toBe(0);
				expect(fixture.state.resolutions).toBe(0);
			});
			expect(f.host.inspect("ao")!.snapshot).toEqual(before);
			expect(goals.registered()).toBe(0);
			expect(goals.tick(new AbortController().signal)).toBeUndefined();
			expect(existsSync(join(f.h.dir, "goal-mock"))).toBe(false);
			expect(f.h.toolchain.agents.executions.list("ao")).toHaveLength(0);
			expect(f.requests).toHaveLength(requests);
			expect(writes).toBe(0);
		} finally {
			stop();
			await goals.close();
		}
	} finally {
		await f.close();
	}
});

test("the screen cannot hide a promise in another conversation, or downgrade foreground work", async () => {
	const f = await agendaFixture();
	try {
		const scopes = ["active", "away"].map((id) =>
			createAgendaScope({
				id,
				deps: f.deps,
				epoch: 0,
				now: () => f.now,
				text: () => null,
				kick() {},
			}),
		);
		const away = scopes[1]!;
		const attention = { busy: () => false, paused: () => false };
		expect(curiosityConversations(scopes, attention)).toBe("clear");
		const unrequested = away.agent.requestResearch({
			text: "fixture",
			at: f.now,
			requested: false,
		});
		expect(unrequested).toMatchObject({ rejected: "needs_user_request" });
		away.agent.observe({
			id: "saved-user",
			who: "user",
			text: "fixture request",
			at: f.now,
		});
		const promised = away.agent.requestResearch({
			text: "fixture task",
			at: f.now,
			requested: false,
		});
		expect(promised).toMatchObject({ item: { promised: true } });
		expect(curiosityConversations(scopes, attention)).toBe("promised");
		expect(
			curiosityConversations(scopes, { ...attention, busy: (c) => c === away }),
		).toBe("foreground");
		expect(
			curiosityConversations(scopes, {
				...attention,
				paused: (c) => c === away,
			}),
		).toBe("stopped");
	} finally {
		await f.close();
	}
});

test("busy, paused, reserved, uncertain or higher priority work prevents even evaluation", () =>
	withCuriosity(async (f) => {
		const prior = { ...f.availability };
		const blockers: Partial<CuriosityAvailability>[] = [
			{ enabled: false },
			{ stopped: true },
			{ idleId: "" },
			{ conversations: "foreground" },
			{ conversations: "stopped" },
			{ conversations: "promised" },
			{ conversations: "unknown" },
			{ work: "runnable" },
			{ work: "promised" },
			{ work: "report" },
			{ work: "unknown" },
			{ resources: "reserved" },
			{ resources: "unknown" },
		];
		for (const blocker of blockers) {
			Object.assign(f.availability, prior, blocker);
			expect((await f.host().step()).status).toBe("held");
		}
		expect(
			await createCuriosityHost({
				...f.ports(),
				availability: () => null,
			}).step(),
		).toEqual({ status: "held", reason: "unknown" });
		expect(f.state.evaluations).toBe(0);
		expect(f.state.reads).toBe(0);
	}));

test("speech and foreground inference reset the actual registered-goal idle watch", () =>
	withCuriosity(async (f) => {
		const host = f.host();
		f.speech();
		f.state.now += GOAL_IDLE_AFTER_MS - 1;
		expect(await host.step()).toMatchObject({ reason: "foreground" });
		f.setBusy(true);
		f.state.now += GOAL_IDLE_AFTER_MS;
		expect(await host.step()).toMatchObject({ reason: "foreground" });
		f.setBusy(false);
		f.state.now += GOAL_IDLE_AFTER_MS - 1;
		expect(await host.step()).toMatchObject({ reason: "foreground" });
		f.state.now++;
		expect((await host.step()).status).toBe("adopted");
		expect(f.state.reads).toBe(1);
	}));

test("budget, scope, grant and revision must still hold after evaluation and immediately before dispatch", async () => {
	for (const change of [
		"budget",
		"scope",
		"permit",
		"method",
		"revision",
		"limit",
		"deadline",
		"work",
	]) {
		await withCuriosity(async (f) => {
			const ports = f.ports();
			const original = ports.engine!.evaluate;
			ports.engine!.evaluate = (input) => {
				const ev = original(input);
				switch (change) {
					case "budget":
						f.limits.maxCost = 0;
						break;
					case "scope":
						f.context.scope = "other";
						break;
					case "permit":
						f.state.permitted = false;
						break;
					case "method":
						if (ev.status === "candidate") ev.candidate.method.version = "v2";
						break;
					case "revision":
						f.state.revision = "2";
						break;
					case "limit":
						f.limits.maxNodes = 0;
						break;
					case "deadline":
						f.state.now += ports.maxDurationMs;
						break;
					case "work":
						f.availability.work = "runnable";
						break;
				}
				return ev;
			};
			expect((await createCuriosityHost(ports).step()).status).toBe("held");
			expect(f.state.reads).toBe(0);
			expect(f.db.status("op-1")).toBeNull();
		});
	}
});

test("no method, no question or a broken evaluator never falls back to another action", () =>
	withCuriosity(async (f) => {
		const p = f.ports();
		for (const status of ["deferred", "none"] as const) {
			p.engine!.evaluate = () => ({ status, reason: "fixture" });
			expect(await createCuriosityHost(p).step()).toEqual({
				status,
				reason: "fixture",
			});
		}
		p.engine!.evaluate = () => {
			throw new Error("private payload");
		};
		expect(await createCuriosityHost(p).step()).toEqual({
			status: "held",
			reason: "unavailable",
		});
		expect(f.state.reads).toBe(0);
		expect(f.db.status("op-1")).toBeNull();
	}));

test("a mismatched trace, clock, unit or condition cannot be observed or sent", async () => {
	for (const key of ["trace", "clock", "unit", "condition"] as const) {
		await withCuriosity(async (f) => {
			f.candidate.check.context[key] = "another";
			const p = f.ports();
			for (const host of [
				createCuriosityHost({ ...p, mode: "observe" }),
				createCuriosityHost(p),
			]) {
				expect(await host.step()).toMatchObject({
					status: "held",
					reason: "mismatch",
				});
			}
			expect(f.state.reads).toBe(0);
			expect(f.db.status("op-1")).toBeNull();
		});
	}
});

test("an unavailable idle watch or invalid clock stops the turn before reading evidence", () =>
	withCuriosity(async (f) => {
		const p = f.ports();
		const fail = () => {
			throw new Error("private state");
		};
		for (const change of [
			{ idle: { ...p.idle, until: fail } },
			{ idle: { ...p.idle, generation: fail } },
			{ now: fail },
			{ now: () => NaN },
		]) {
			expect(
				(await createCuriosityHost({ ...p, ...change }).step()).status,
			).toBe("held");
		}
		expect(f.state.snapshots).toBe(0);
		expect(f.state.evaluations).toBe(0);
		expect(f.state.reads).toBe(0);
	}));
