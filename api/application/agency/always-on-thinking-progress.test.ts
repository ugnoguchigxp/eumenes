import { expect, test } from "bun:test";
import { SET_QUIET } from "eumenes-agency/agenda";
import { agendaFixture, planNothing, replyWith } from "./always-on.fixture";
import { THINK_INTERVAL_MS } from "./always-on-thinking";
import { followUpPlanSchema, type NextCheck } from "./background-plan";

type Input = {
	user: { plans?: { id: string }[] };
	previousCheck?: string;
	checkOrigin?: NextCheck & { assessment: string };
	recentChecks?: NextCheck[];
	stoppedCheck?: NextCheck;
	nothingToSay?: boolean;
	refusedLastDig?: unknown[];
	pending?: unknown;
	review?: unknown;
};

const progress = (id: string | number) => ({
	...planNothing(),
	assessment: `費用を比較。条件${id}を確認済み。`,
	nextCheck: { change: `条件${id}を確認`, question: "総額は変わるか" },
});

async function trial(
	answer: (n: number, data: Input) => unknown,
	screenWork?: () => string | null,
	reviewDelay?: number,
) {
	const inputs: Input[] = [];
	const f = await agendaFixture({
		screenWork,
		script(kind, request) {
			if (kind !== "plan") return;
			const data = JSON.parse(request.prompt.split("\n")[0]!);
			if (!data.conversation.some((s: { id: string }) => s.id === "reply"))
				return;
			inputs.push(data);
			return answer(inputs.length, data);
		},
	});
	const status = () => f.host.status("ao").agenda!;
	const tick = async (times = 1) => {
		for (let i = 0; i < times; i++) await f.advance(0);
	};
	try {
		await f.start();
		f.setBusy(true);
		await f.user("u", "ao", "初期費用を含めて比較してください。");
		if (reviewDelay)
			await f.h.store.write((db) =>
				f.deps.continuity.plans.addInTransaction(db, {
					conversationId: "ao",
					kind: "plan",
					text: "予定の見直し",
					dueAt: new Date(f.now + reviewDelay).toISOString().slice(0, 19) + "Z",
					evidence: { messages: [{ messageId: "u" }] },
				}),
			);
		await f.assistant("reply", "見積もりを確認します。");
		f.setBusy(false);
		return { f, inputs, tick, status };
	} catch (error) {
		await f.close();
		throw error;
	}
}

test.each(["settled", "empty", "no-summary", "answer"] as const)(
	"%s on the first plan leaves no dig queued, even on a later wake",
	async (mode) => {
		const { f, inputs, status, tick } = await trial(() => {
			if (mode === "empty") return planNothing();
			if (mode === "no-summary") return { ...progress(0), assessment: null };
			if (mode === "answer")
				return {
					...progress(0),
					add: [
						{
							kind: "talk",
							text: "比較結果です",
							refs: ["u"],
							value: 5,
							reason: "比較済み",
							topic: "料金",
						},
					],
				};
			return { ...planNothing(), assessment: "料金の比較は完了。" };
		});
		try {
			await tick(4);
			expect(inputs).toHaveLength(1);
			expect(status()).toMatchObject({
				thinking: false,
				nextPlanAt: f.now + THINK_INTERVAL_MS,
				lastPlan: { result: mode === "answer" ? "updated" : "unchanged" },
			});
			await f.advance(THINK_INTERVAL_MS - 1);
			expect(inputs).toHaveLength(1);
			await f.advance(1);
			expect(inputs).toHaveLength(2);
			expect(inputs[1]?.nothingToSay).toBeUndefined();
			expect(inputs[1]?.checkOrigin).toBeUndefined();
		} finally {
			await f.close();
		}
	},
);

test.each(["unsaved", "expired"] as const)(
	"an %s first result cannot leave a dig or a reservation opportunity for a later check",
	async (mode) => {
		let screen = "元の見積もり";
		const { f, inputs, status, tick } = await trial(
			(n) => (n === 1 ? progress(1) : planNothing()),
			() => screen,
		);
		try {
			const save = f.deps.state.saveInTransaction;
			let denied = 0;
			f.deps.state.saveInTransaction = (...args) => {
				if (mode === "unsaved" && inputs.length === 1 && !denied) {
					denied++;
					return false;
				}
				return save(...args);
			};
			await tick();
			expect(f.calls("plan").at(-1)?.schema).toBe(followUpPlanSchema);
			expect(status().thinking).toBe(mode === "expired");
			expect(denied).toBe(mode === "unsaved" ? 1 : 0);
			screen = "訂正後の見積もり";
			await tick(3);
			expect(inputs).toHaveLength(1);
			expect(status().nextPlanAt).toBe(f.now + THINK_INTERVAL_MS);
			await f.advance(THINK_INTERVAL_MS);
			expect(inputs).toHaveLength(2);
			expect(inputs[1]?.nothingToSay).toBeUndefined();
			expect(inputs[1]?.checkOrigin).toBeUndefined();
			expect(f.calls("plan").at(-1)?.schema).not.toBe(followUpPlanSchema);
		} finally {
			await f.close();
		}
	},
);

test.each([1, 4, 32, 128])(
	"continues for %i distinct results at a fixed time and stops on the answer",
	async (count) => {
		const { f, inputs, tick, status } = await trial((n) =>
			n <= count
				? progress(n)
				: { ...planNothing(), assessment: "比較は完了。" },
		);
		try {
			const start = f.now;
			await tick(count + 3);
			expect(inputs).toHaveLength(count + 1);
			expect(inputs[1]?.nothingToSay).toBe(true);
			for (let n = 1; n <= count; n++) {
				const input = inputs[n]!;
				expect(input.checkOrigin).toEqual({
					assessment: progress(1).assessment,
					...progress(1).nextCheck,
				});
				expect(input.previousCheck).toBe(progress(n).assessment);
				expect(input.recentChecks ?? []).toEqual(
					Array.from(
						{ length: Math.min(2, n - 1) },
						(_, i) => progress(Math.max(2, n - 1) + i).nextCheck,
					),
				);
				if (n > 1) expect(input.nothingToSay).toBeUndefined();
			}
			expect(f.now).toBe(start);
			expect(status()).toMatchObject({
				thinking: false,
				nextPlanAt: start + THINK_INTERVAL_MS,
			});
			expect(f.calls("compose")).toHaveLength(0);
			expect(
				JSON.stringify([f.host.inspect("ao"), status(), f.host.thoughts("ao")]),
			).not.toContain("総額は変わるか");
		} finally {
			await f.close();
		}
	},
	30_000,
);

test("a repeat outside the recent window stays stopped across idle checks, a new fact can restart the same question", async () => {
	const repeated = progress("B");
	const { f, inputs, status, tick } = await trial((n) => {
		if (n <= 4) return progress("ABCD"[n - 1]!);
		if (n === 6 || n === 9) return planNothing();
		if (n === 8) return progress("E");
		return {
			...repeated,
			nextCheck: {
				...repeated.nextCheck,
				change: " " + repeated.nextCheck.change + "　",
			},
		};
	});
	try {
		await tick(8);
		expect(inputs).toHaveLength(5);
		expect(inputs[4]!.recentChecks).toEqual([
			progress("C").nextCheck,
			progress("D").nextCheck,
		]);
		expect(status().nextPlanAt).toBe(f.now + THINK_INTERVAL_MS);
		for (const n of [6, 7, 8]) {
			await f.advance(THINK_INTERVAL_MS);
			expect(inputs).toHaveLength(n);
			expect(inputs[n - 1]!.checkOrigin).toBeUndefined();
			expect(inputs[n - 1]!.stoppedCheck).toEqual(repeated.nextCheck);
			expect(inputs[n - 1]!.previousCheck).toBe(repeated.assessment);
		}
		await tick(3);
		expect(inputs).toHaveLength(9);
		expect(inputs[8]!.checkOrigin?.change).toBe(progress("E").nextCheck.change);
		expect(status().thinking).toBe(false);
	} finally {
		await f.close();
	}
});

test.each(["resume", "changed", "switch", "new"] as const)(
	"a held continuation is checked before use (%s)",
	async (mode) => {
		let screen = "見積もりA";
		const { f, inputs, tick, status } = await trial(
			(n) => (n <= 2 ? progress(n - 1) : planNothing()),
			() => screen,
		);
		try {
			await tick(2);
			expect(inputs).toHaveLength(2);
			for (let i = 0; i < 3; i++)
				expect(status()).toMatchObject({ thinking: true, nextPlanAt: f.now });
			f.setBusy(true);
			await tick(2);
			expect(status()).toMatchObject({ thinking: false, nextPlanAt: null });
			expect(inputs).toHaveLength(2);
			if (mode === "changed") screen = "見積もりB";
			if (mode === "switch") {
				await f.host.attend("other");
				await f.host.attend("ao");
			}
			if (mode === "new") {
				await f.advance(1);
				await f.user("new", "ao", "利用期間を変更します。");
				await f.assistant("new-reply", "条件を変更します。");
			}
			f.setBusy(false);
			await tick(3);
			expect(inputs).toHaveLength(mode === "resume" || mode === "new" ? 3 : 2);
			if (mode === "new") expect(inputs[2]?.previousCheck).toBeUndefined();
			if (mode === "resume")
				expect(inputs[2]!.previousCheck).toBe(progress(1).assessment);
			expect(status().nextPlanAt).toBe(f.now + THINK_INTERVAL_MS);
		} finally {
			await f.close();
		}
	},
);

test("restart runs only the ordinary startup plans, without restoring a continuation", async () => {
	for (const pending of [false, true]) {
		const { f, inputs, tick, status } = await trial((n) =>
			n === 1 || (pending && n === 2) ? progress(n - 1) : planNothing(),
		);
		try {
			await tick(2);
			expect(status().thinking).toBe(pending);
			await f.restart();
			await f.host.attend("ao");
			await tick(4);
			expect(
				inputs
					.slice(2)
					.map((d) => [d.nothingToSay, d.previousCheck, d.checkOrigin]),
			).toEqual([[undefined, undefined, undefined]]);
			expect(status().thinking).toBe(false);
		} finally {
			await f.close();
		}
	}
});

test.each(["speech", "all"] as const)(
	"an existing %s pause governs the next check",
	async (scope) => {
		const { f, inputs, tick, status } = await trial((n) =>
			n <= 2 ? progress(n - 1) : planNothing(),
		);
		try {
			await tick(2);
			await replyWith(
				f,
				[{ name: SET_QUIET, arguments: { scope, kind: "said", minutes: 1 } }],
				{ messageIds: ["u"] },
			);
			await tick(3);
			expect(inputs).toHaveLength(scope === "speech" ? 3 : 2);
			expect(status().thinking).toBe(false);
			expect(f.calls("compose")).toHaveLength(0);
			await f.advance(60_000);
			// The SDK requests one ordinary plan when quiet ends.
			await tick(2);
			expect(inputs).toHaveLength(scope === "speech" ? 4 : 3);
			expect(inputs.at(-1)?.checkOrigin).toBeUndefined();
			if (scope === "all") expect(inputs.at(-1)?.previousCheck).toBeUndefined();
		} finally {
			await f.close();
		}
	},
);

test("a pending review has its own prompt, then immediately returns to the same check", async () => {
	const { f, inputs, tick, status } = await trial(
		(n, data) => {
			if (n === 1)
				return {
					...progress(0),
					followUp: {
						kind: "time",
						sourceId: "u",
						intent: "予定の見直し",
						planRef: data.user.plans?.[0]?.id ?? null,
					},
				};
			if (n === 2 || n === 3) return progress(n);
			return planNothing();
		},
		undefined,
		2 * THINK_INTERVAL_MS,
	);
	const screenId = crypto.randomUUID();
	let revision = 0;
	const attend = () =>
		f.host.attend("ao", {
			screenId,
			revision: ++revision,
			visible: true,
			playing: false,
			typing: false,
			sentAt: f.now,
		});
	try {
		await attend();
		await tick(2);
		expect(inputs).toHaveLength(1);
		// A reservation alone never digs. The regular check precedes the timed review.
		expect(inputs[0]?.user.plans?.[0]?.id).toBeDefined();
		for (let i = 0; i < 10; i++) {
			await attend();
			await f.advance(30_000);
		}
		expect(inputs[1]?.pending).toBeDefined();
		expect(inputs[1]?.checkOrigin).toBeUndefined();
		expect(status().thinking).toBe(true);
		f.setBusy(true);
		for (let i = 0; i < 10; i++) {
			await attend();
			await f.advance(30_000);
		}
		expect(inputs).toHaveLength(2);
		f.setBusy(false);
		await tick();
		expect(inputs[2]?.review).toBeDefined();
		expect(inputs[2]?.checkOrigin).toBeUndefined();
		expect(inputs[2]?.previousCheck).toBeUndefined();
		expect(status().thinking).toBe(true);
		await tick(3);
		expect(inputs).toHaveLength(4);
		expect(inputs[3]!.previousCheck).toBe(progress(2).assessment);
		expect(inputs[3]!.checkOrigin?.question).toBe(
			progress(2).nextCheck.question,
		);
		expect(status()).toMatchObject({
			thinking: false,
			nextPlanAt: f.now + THINK_INTERVAL_MS,
		});
	} finally {
		await f.close();
	}
});

test("a failed checkpoint cannot mark a pair as seen or create an immediate plan", async () => {
	const { f, inputs, tick, status } = await trial((n) =>
		n === 1 ? progress(1) : n === 2 || n === 3 ? progress(2) : planNothing(),
	);
	try {
		await tick();
		const save = f.deps.state.saveInTransaction;
		let denied = 0;
		f.deps.state.saveInTransaction = (...args) => {
			if (inputs.length === 2 && !denied) {
				denied++;
				return false;
			}
			return save(...args);
		};
		await tick(4);
		expect(denied).toBe(1);
		expect(inputs).toHaveLength(2);
		expect(status().nextPlanAt).toBe(f.now + THINK_INTERVAL_MS);
		await f.advance(THINK_INTERVAL_MS);
		expect(inputs[2]?.previousCheck).toBe(progress(1).assessment);
		expect(status().thinking).toBe(true);
		await tick(2);
		expect(inputs).toHaveLength(4);
		expect(inputs[3]?.checkOrigin?.change).toBe(progress(2).nextCheck.change);
	} finally {
		await f.close();
	}
});

test("a failed continuation retries on the original retry clock and keeps its last saved result", async () => {
	const { f, inputs, tick, status } = await trial((n) => {
		if (n === 3) throw Error("fixture");
		return n <= 2 ? progress(n) : planNothing();
	});
	try {
		await tick(4);
		expect(inputs).toHaveLength(3);
		const retry = status().nextPlanAt!;
		expect(status().thinking).toBe(false);
		expect(retry).toBeGreaterThan(f.now);
		expect(retry).toBeLessThan(f.now + THINK_INTERVAL_MS);
		await f.advance(retry - f.now - 1);
		expect(inputs).toHaveLength(3);
		await f.advance(1);
		expect(inputs).toHaveLength(4);
		expect(inputs[3]?.previousCheck).toBe(progress(2).assessment);
	} finally {
		await f.close();
	}
});

test.each(["proposal", "filtered", "drop", "rejected", "empty"] as const)(
	"a %s cannot cause immediate planning",
	async (mode) => {
		const { f, inputs, tick, status } = await trial((n) => {
			if (n === 1) return progress(1);
			if (n === 3 && mode === "rejected") return progress(n);
			if (n !== 2) return planNothing();
			const result = progress(2);
			if (mode === "empty") return { ...result, assessment: null };
			if (mode === "drop")
				return { ...result, drop: [{ id: "missing", reason: "不要" }] };
			return {
				...result,
				add: [
					{
						kind: mode === "filtered" ? "research" : "talk",
						text: "月額差は400円です",
						refs: [mode === "rejected" ? "missing" : "u"],
						value: 5,
						reason: "計算済み",
						topic: "費用",
						researchSource: null,
					},
				],
			};
		});
		try {
			await tick(2);
			expect(inputs).toHaveLength(2);
			expect(status().thinking).toBe(false);
			if (mode === "proposal")
				expect(status().lastPlan?.result).toBe("updated");
			if (mode === "filtered")
				expect(status().lastPlan?.result).toBe("unchanged");
			if (mode === "rejected")
				expect(status().lastPlan?.result).toBe("declined");
			await tick(3);
			expect(inputs).toHaveLength(mode === "rejected" ? 3 : 2);
			if (mode === "rejected") {
				expect(inputs[2]?.refusedLastDig).toHaveLength(1);
				expect(inputs[2]?.checkOrigin).toBeUndefined();
			}
			expect(status().nextPlanAt).toBe(f.now + THINK_INTERVAL_MS);
		} finally {
			await f.close();
		}
	},
);

test("an input replaced during inference or checkpoint never schedules or seeds the next plan", async () => {
	for (const phase of ["model", "save"]) {
		let screen = "見積もりA";
		const { f, inputs, tick, status } = await trial(
			(n) => {
				if (n === 1) return progress(1);
				if (n !== 2) return planNothing();
				if (phase === "model") screen = "見積もりB";
				return progress(2);
			},
			() => screen,
		);
		try {
			const save = f.deps.state.saveInTransaction;
			f.deps.state.saveInTransaction = (...args) => {
				if (phase === "save" && inputs.length === 2) screen = "見積もりB";
				return save(...args);
			};
			await tick(5);
			expect(inputs).toHaveLength(2);
			expect(status().thinking).toBe(false);
			expect(status().nextPlanAt).toBe(f.now + THINK_INTERVAL_MS);
			screen = "見積もりA";
			await f.advance(THINK_INTERVAL_MS);
			expect(inputs).toHaveLength(3);
			expect(inputs[2]?.previousCheck).toBeUndefined();
			expect(inputs[2]?.checkOrigin).toBeUndefined();
		} finally {
			await f.close();
		}
	}
});

test("each of four two-second plans begins at the preceding completion time", async () => {
	const starts: number[] = [];
	const { f, inputs, tick, status } = await trial((n) => {
		if (n >= 3) {
			starts.push(f.now);
			f.elapse(2000);
		}
		return n < 6 ? progress(n) : planNothing();
	});
	try {
		const base = f.now;
		await tick(8);
		expect(starts.map((at) => at - base)).toEqual([0, 2000, 4000, 6000]);
		expect(inputs).toHaveLength(6);
		expect(status().nextPlanAt).toBe(base + 8000 + THINK_INTERVAL_MS);
	} finally {
		await f.close();
	}
});

test("status shows a live plan before any result, and an interruption cannot revive it", async () => {
	const waiting = Promise.withResolvers<void>();
	const { f, inputs, tick, status } = await trial(async (n) => {
		if (n !== 1) return planNothing();
		await waiting.promise;
		return progress(1);
	});
	try {
		await tick();
		expect(status()).toMatchObject({ thinking: true, lastPlan: null });
		f.setBusy(true);
		await f.user("replace", "ao", "その話はここで終わります。");
		waiting.resolve();
		await tick();
		expect(status().thinking).toBe(false);
		await f.assistant("replace-reply", "わかりました。");
		f.setBusy(false);
		await tick(4);
		expect(
			inputs.slice(1).some((data) => data.previousCheck || data.checkOrigin),
		).toBe(false);
		expect(status().nextPlanAt).toBe(f.now + THINK_INTERVAL_MS);
	} finally {
		waiting.resolve();
		await f.close();
	}
});
