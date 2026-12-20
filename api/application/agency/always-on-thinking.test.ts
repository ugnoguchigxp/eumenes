import type { AgencyHostDeps } from "./host-types";
import { expect, test } from "bun:test";
import { followUpPlanSchema } from "./background-plan";
import { SET_QUIET } from "eumenes-agency/agenda";
import {
	agendaFixture,
	composeSay,
	planNothing,
	replyWith,
} from "./always-on.fixture";

const interval = 300_000;
const note = "担当から試験結果は未着。";
async function world(
	mode: "none" | "repeat" | "failure" | "question" = "none",
) {
	const calls: { previousCheck?: string; nothingToSay?: boolean }[] = [];
	let fail = false;
	const f = await agendaFixture({
		script(kind, request) {
			if (kind === "compose") return composeSay("比較結果を表にできます。");
			if (kind !== "plan") return;
			const data = JSON.parse(request.prompt.split("\n")[0]!);
			calls.push(data);
			if (fail) {
				fail = false;
				throw Error("fixture");
			}
			if (mode === "repeat" && calls.length >= 4)
				return {
					...planNothing(),
					focus: "確認",
					add: [
						{
							kind: "talk",
							text: "比較結果を表にする",
							refs: ["user-a"],
							value: 5,
							reason: "fixture",
							topic: "確認",
						},
					],
				};
			return { ...planNothing(), assessment: note };
		},
	});
	const id = crypto.randomUUID();
	let revision = 0;
	const attend = () =>
		f.host.attend("ao", {
			screenId: id,
			revision: ++revision,
			sentAt: f.now,
			typing: false,
			playing: false,
			visible: true,
		});
	async function pass(ms: number) {
		while (ms > 0) {
			await attend();
			const step = Math.min(ms, 30_000);
			await f.advance(step);
			ms -= step;
		}
	}
	try {
		await f.start();
		f.setBusy(true);
		await attend();
		calls.length = 0;
		await f.user("user-a", "ao", "担当の確認結果が気になります。");
		await f.assistant(
			"reply-a",
			mode === "question" ? "表にまとめますか？" : "担当の報告を確認します。",
		);
		f.setBusy(false);
		for (let i = 0; i < 6; i++) await f.advance(1000);
		fail = mode === "failure";
		return {
			f,
			pass,
			calls,
			status: () => f.host.status("ao").agenda!,
			lines: () =>
				f.h.conversation
					.get("ao")
					.messages.filter((m) => m.id.startsWith("agency:")),
		};
	} catch (e) {
		await f.close();
		throw e;
	}
}

test.each(["none", "question", "repeat"] as const)(
	"an idle hour checks every five minutes without repeating work or questions (%s)",
	async (mode) => {
		const { f, pass, calls, status, lines } = await world(mode);
		try {
			const initial = calls.length;
			const thoughts = f.host.thoughts("ao").length;
			const first = status().nextPlanAt!;
			expect(first).toBe(status().lastPlan!.at + interval);
			if (mode === "question") expect(status().waitingForAnswer).toBe(true);
			const published = f.published;
			for (let i = 0; i < 12; i++) {
				const due = first + i * interval;
				await pass(due - f.now - 1);
				expect(calls).toHaveLength(initial + i);
				await pass(1);
				expect(calls).toHaveLength(initial + i + 1);
				expect(status().lastPlan?.at).toBe(due);
				expect(calls.at(-1)?.nothingToSay).toBeUndefined();
				if (!i) expect(calls.at(-1)?.previousCheck).toBe(note);
				expect(f.calls("plan").at(-1)?.schema).not.toBe(followUpPlanSchema);
			}
			expect(f.published).toBeGreaterThan(published);
			expect(lines()).toHaveLength(mode === "repeat" ? 1 : 0);
			if (mode !== "repeat") {
				expect(status().lastPlan?.result).toBe("unchanged");
				expect(f.host.thoughts("ao")).toHaveLength(thoughts);
			}
			expect(
				JSON.stringify([f.host.inspect("ao"), status(), f.host.thoughts("ao")]),
			).not.toContain(note);
			expect(f.h.toolchain.agents.executions.list("ao")).toHaveLength(0);
		} finally {
			await f.close();
		}
	},
);

test.each(["all", "speech"] as const)(
	"an explicit untimed quiet uses its own clock (%s)",
	async (scope) => {
		const { f, pass, calls, status, lines } = await world();
		try {
			await replyWith(f, [
				{ name: SET_QUIET, arguments: { scope, kind: "asked" } },
			]);
			await f.advance(1);
			const start = calls.length;
			const end = f.now + 3_600_000 - 1;
			expect(
				scope === "all" ? status().pausedUntil : status().speechQuietUntil,
			).toBe(end);
			await pass(end - f.now - 1);
			expect(calls.length - start).toBe(scope === "all" ? 0 : 11);
			expect(lines()).toHaveLength(0);
			await pass(1);
			expect(calls.length - start).toBe(scope === "all" ? 1 : 12);
			expect(status().nextPlanAt).toBe(end + interval);
		} finally {
			await f.close();
		}
	},
);

test("a foreground turn delays a due check once and invalidates the previous note", async () => {
	const { f, pass, calls, status } = await world();
	try {
		const count = calls.length;
		const initialPlans = f.calls("plan").length;
		f.setBusy(true);
		await pass(3 * interval);
		expect(status().nextPlanAt).toBeNull();
		expect(calls).toHaveLength(count);
		await f.user("new", "ao", "別件です。");
		f.setBusy(false);
		await f.advance(1);
		expect(calls.length).toBeGreaterThan(count);
		expect(calls[count]?.previousCheck).toBeUndefined();
		expect(f.calls("plan")[initialPlans]?.schema).toBe(followUpPlanSchema);
		await f.advance(1);
		expect(status().nextPlanAt).toBeGreaterThan(f.now);
	} finally {
		await f.close();
	}
});

test("forgetting and restarting cannot restore a working note", async () => {
	const { f, pass, calls, status } = await world();
	try {
		await pass(interval);
		expect(calls.at(-1)?.previousCheck).toBe(note);
		const before = calls.length;
		const result = await f.h.memory!.forget({
			conversationId: "ao",
			messageIds: ["user-a"],
			itemIds: [],
		});
		expect(result.completed).toBe(true);
		await pass(interval);
		expect(calls.length).toBeGreaterThan(before);
		expect(calls[before]?.previousCheck).toBeUndefined();
		const after = calls.length;
		await f.restart();
		await f.host.attend("ao");
		await pass(interval);
		expect(calls.length).toBeGreaterThan(after);
		expect(calls[after]?.previousCheck).toBeUndefined();
		expect(status().lastPlan).toBeTruthy();
	} finally {
		await f.close();
	}
});

test("a failed check preserves the last completed time and retries before the next interval", async () => {
	const { f, pass, status } = await world("failure");
	try {
		const last = status().lastPlan;
		await pass(status().nextPlanAt! - f.now);
		expect(status().lastPlan).toEqual(last);
		const retry = status().nextPlanAt!;
		expect(retry).toBeGreaterThan(f.now);
		expect(retry).toBeLessThan(f.now + interval);
		await pass(retry - f.now);
		expect(status().lastPlan?.at).toBe(retry);
		expect(status().nextPlanAt).toBe(retry + interval);
	} finally {
		await f.close();
	}
});

test("a speech pause with a concrete proposal stays silent until re-evaluation", async () => {
	const { f, pass, lines, calls } = await world("repeat");
	try {
		await replyWith(f, [
			{
				name: SET_QUIET,
				arguments: { scope: "speech", kind: "said", minutes: 20 },
			},
		]);
		await pass(1199999);
		// One initial check and three regular checks. No idle dig while speech is quiet.
		expect(calls).toHaveLength(4);
		expect(calls.some((call) => call.nothingToSay)).toBe(false);
		expect(lines()).toHaveLength(0);
		expect(f.calls("compose")).toHaveLength(0);
		await pass(1);
		await f.advance(1000);
		expect(f.calls("compose")).toHaveLength(1);
		expect(lines()).toHaveLength(1);
	} finally {
		await f.close();
	}
});

test("a new terminal result wakes the planner and invalidates the previous assessment", async () => {
	let seq = 1;
	const f = await agendaFixture({
		script(kind) {
			if (kind === "plan")
				return {
					...planNothing(),
					assessment: seq === 1 ? note : "画面試験の失敗を確認。",
				};
		},
	});
	const deps: AgencyHostDeps = f.deps;
	deps.terminalObservationInTransaction = () => ({
		alive: true,
		activity: "working",
		recentEvents: [
			{
				seq,
				kind: "progress",
				source: "fixture",
				reason: null,
				summary: seq === 1 ? "画面試験未着" : "画面試験失敗",
				files: ["ui.ts"],
				attemptId: "fixture",
			},
		],
	});
	try {
		await f.start();
		f.setBusy(true);
		await f.user("user-a", "ao", "完了の条件は全試験の成功です。");
		await f.assistant("reply-a", "担当の結果を確認します。");
		f.setBusy(false);
		for (let i = 0; i < 6; i++) await f.advance(1000);
		await f.advance(interval);
		const before = f.calls("plan");
		expect(before.at(-1)!.prompt).toContain(note);
		expect(before.at(-1)!.prompt).toContain("画面試験未着");
		// Publish a real commit without a new conversation turn.
		await f.h.store.write((db) => {
			const feed = f.port.feedInTransaction(db)!;
			seq++;
			f.port.saveFeedInTransaction(db, feed.cursor, feed.activeId);
		});
		await f.advance(0);
		await f.advance(1);
		const next = f.calls("plan")[before.length]!;
		expect(next.prompt).toContain("画面試験失敗");
		expect(next.prompt).not.toContain("画面試験未着");
		expect(next.prompt).not.toContain(note);
		expect(f.h.toolchain.agents.executions.list("ao")).toHaveLength(0);
		expect(f.calls("compose")).toHaveLength(0);
	} finally {
		await f.close();
	}
});
