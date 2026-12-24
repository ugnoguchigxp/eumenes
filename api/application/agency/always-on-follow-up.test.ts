import { expect, test } from "bun:test";
import { waitFor } from "../../infrastructure/wait-for";
import {
	agendaFixture,
	composeSay,
	noRecords,
	planNothing,
} from "./always-on.fixture";
import { followUpPlanSchema } from "./background-plan";
import { imageFixture } from "../media/image.fixture";

const proposal = {
	kind: "talk",
	refs: ["u"],
	topic: "案内",
	value: 5,
	text: "花壇の当番を紹介します。",
	reason: "冒頭の一文",
};
async function trial(
	mode: "time" | "lookup",
	options: {
		delay?: number;
		hidden?: boolean;
		source?: string;
		declined?: boolean;
		expired?: boolean;
		unavailable?: boolean;
		empty?: boolean;
		revoke?: boolean;
		dig?: boolean;
		combined?: boolean;
	} = {},
) {
	let requested = 0,
		reviewed = 0,
		early = 0,
		revision = 0,
		plans = 0;
	const original = { messages: [{ messageId: "u" }] };
	const screenId = crypto.randomUUID();
	let found: string[] = [];
	let stale = false;
	let searches = 0;
	const f = await agendaFixture({
		...(mode === "lookup" ? { media: imageFixture() } : {}),
		script(kind, r) {
			if (kind === "compose") {
				if (options.revoke) stale = true;
				return composeSay(proposal.text);
			}
			if (kind !== "plan") return;
			const data = JSON.parse(r.prompt.split("\n")[0]!);
			if (!data.conversation.some((s: { id: string }) => s.id === "reply"))
				return;
			plans++;
			if (data.review) {
				reviewed++;
				found = (data.review.candidates ?? []).map((c: { id: string }) => c.id);
				if (options.declined) return planNothing();
				return {
					...planNothing(),
					focus: proposal.topic,
					add: [
						proposal,
						{ ...proposal, kind: "research", text: "should not run" },
					],
				};
			}
			if (data.pending) {
				early++;
				return { ...planNothing(), focus: proposal.topic, add: [proposal] };
			}
			if (options.dig && plans === 1)
				return {
					...planNothing(),
					assessment: "花壇の案内に使える素材を確認中。",
					nextCheck: {
						change: "紹介する当番を特定した。",
						question: "案内を仕上げるために残る条件は何か。",
					},
				};
			if (
				Object.is(r.schema, followUpPlanSchema) &&
				(!options.dig || data.nothingToSay)
			) {
				requested++;
				return {
					...planNothing(),
					focus: proposal.topic,
					add: options.combined ? [proposal] : [],
					followUp: {
						kind: mode,
						sourceId: options.source ?? "u",
						intent: mode === "time" ? "冒頭の一文" : "イラストを画像生成する",
						planRef: options.expired
							? "plan:missing@1"
							: (data.user.plans?.[0]?.id ?? null),
					},
				};
			}
		},
	});
	const read = f.deps.previewWorkInTransaction;
	f.deps.previewWorkInTransaction = (...args) => {
		if (!args[4]) searches++;
		if (options.unavailable) throw Error("unavailable");
		const preview = read(...args);
		if (options.empty && preview) return { ...preview, candidates: [] };
		if (stale && preview)
			return {
				...preview,
				candidates: preview.candidates.map((c) => ({
					...c,
					revisionId: "updated",
				})),
			};
		return preview;
	};
	const attend = (visible = true) =>
		f.host.attend("ao", {
			screenId,
			revision: ++revision,
			visible,
			playing: false,
			typing: false,
			sentAt: f.now,
		});
	try {
		await f.start();
		f.setBusy(true);
		await attend(!options.hidden);
		await f.user("u", "ao", "案内の相談");
		const plan =
			options.delay === undefined
				? null
				: await f.h.store.write((db) =>
						f.deps.continuity.plans.addInTransaction(db, {
							conversationId: "ao",
							kind: "plan",
							text: "休憩に入る",
							dueAt:
								new Date(f.now + options.delay!).toISOString().slice(0, 19) +
								"Z",
							evidence: original,
						}),
					);
		await f.assistant("reply", "案内ですね。");
		f.setBusy(false);
		for (let i = 0; i < 6; i++) await f.advance(1000);
		return {
			f,
			attend,
			plan,
			original,
			stats: () => ({ requested, reviewed, early, plans, found, searches }),
			lines: () =>
				f.h.conversation
					.get("ao")
					.messages.filter((m) => m.id.startsWith("agency:")),
			async pass(ms: number) {
				while (ms > 0) {
					const gap = Math.min(ms, 30000);
					await attend();
					await f.advance(gap);
					ms -= gap;
				}
			},
		};
	} catch (e) {
		await f.close();
		throw e;
	}
}
test.each(["scheduled", "dig", "decline"] as const)(
	"one timed review with no new input (%s)",
	async (mode) => {
		const { f, stats, lines, pass } = await trial("time", {
			dig: mode === "dig",
			declined: mode === "decline",
		});
		try {
			expect(stats().requested).toBe(1);
			const due = f.host.status("ao").agenda!.nextPlanAt!;
			expect(due - f.now).toBeGreaterThan(290000);
			expect(due - f.now).toBeLessThanOrEqual(300000);
			await pass(due - f.now - 1);
			expect(stats().reviewed).toBe(0);
			expect(lines()).toHaveLength(0);
			await pass(1);
			await f.advance(1);
			expect(stats().reviewed).toBe(1);
			expect(lines()).toHaveLength(mode === "decline" ? 0 : 1);
			// The displayed line awaits the browser reading it for up to three seconds.
			await pass(4000);
			const afterReview = stats().plans;
			const next = f.host.status("ao").agenda!.nextPlanAt!;
			expect(next).toBe(due + 300000);
			await pass(next - f.now - 1);
			expect(stats().plans).toBe(afterReview);
			await pass(1);
			expect(stats().plans).toBe(afterReview + 1);
			expect(stats().reviewed).toBe(1);
			expect(stats().requested).toBe(1);
			expect(lines()).toHaveLength(mode === "decline" ? 0 : 1);
			expect(f.host.status("ao").agenda!.nextPlanAt!).toBe(next + 300000);
		} finally {
			await f.close();
		}
	},
);
test.each([
	"expiry",
	"hidden",
	"restart",
	"superseded",
	"invalid",
	"late",
	"outdated",
	"changed",
	"busy",
] as const)(
	"a review never survives stale input or interrupts work (%s)",
	async (mode) => {
		const { f, attend, plan, original, stats, lines, pass } = await trial(
			"time",
			{
				hidden: mode === "hidden",
				source: mode === "invalid" ? "old" : "u",
				expired: mode === "outdated",
				delay:
					mode === "late" ? 3700000 : mode === "changed" ? 90000 : undefined,
			},
		);
		try {
			if (mode === "restart") await f.restart();
			if (mode === "superseded")
				await f.user("other", "ao", "予定を取り消します。");
			if (mode === "busy") f.setBusy(true);
			if (mode === "changed")
				await f.h.store.write((db) =>
					f.deps.continuity.plans.updateInTransaction(db, plan!.id, {
						expectedRevision: 1,
						text: "休憩は延期",
						evidence: original,
					}),
				);
			if (mode === "expiry") {
				await attend(false);
				await f.advance(320000);
			} else await pass(320000);
			expect(stats().reviewed).toBe(0);
			expect(lines()).toHaveLength(0);
		} finally {
			await f.close();
		}
	},
);
test("a periodic plan does not consume or repeat a later dated review", async () => {
	const { f, stats, lines, pass } = await trial("time", { delay: 780000 });
	try {
		const due = Math.floor((f.now + 774000) / 1000) * 1000;
		const before = stats().plans;
		await pass(620000);
		expect(stats().plans).toBe(before + 2);
		expect(stats().reviewed).toBe(0);
		expect(lines()).toHaveLength(0);
		expect(f.host.status("ao").agenda!.nextPlanAt).toBe(due);
		await pass(due - f.now);
		await f.advance(1);
		expect(stats().reviewed).toBe(1);
		expect(lines()).toHaveLength(1);
		await pass(640000);
		expect(stats().reviewed).toBe(1);
		expect(lines()).toHaveLength(1);
	} finally {
		await f.close();
	}
});

test("a matching plan revision supplies the time instead of five minutes", async () => {
	const { f, stats, lines, pass } = await trial("time", { delay: 90000 });
	try {
		const due = f.host.status("ao").agenda!.nextPlanAt!;
		expect(due).toBe(Math.floor((f.now + 84000) / 1000) * 1000);
		await pass(due - f.now - 1);
		expect(lines()).toHaveLength(0);
		await pass(1);
		await f.advance(1);
		expect(stats().reviewed).toBe(1);
		expect(lines()).toHaveLength(1);
	} finally {
		await f.close();
	}
});
test.each(["ready", "lost", "failure", "mixed", "dig", "empty"] as const)(
	"read-only lookup checks availability again at speech (%s)",
	async (mode) => {
		const { f, stats, lines } = await trial("lookup", {
			revoke: mode === "lost",
			unavailable: mode === "failure",
			empty: mode === "empty",
			combined: mode === "mixed",
			dig: mode === "dig",
		});
		try {
			await f.advance(90000);
			expect(stats().requested).toBe(1);
			const unavailable = mode === "failure" || mode === "empty";
			expect(stats().reviewed).toBe(mode === "mixed" || unavailable ? 0 : 1);
			expect(stats().searches).toBe(mode === "mixed" ? 0 : 1);
			if (unavailable) {
				expect(stats().plans).toBe(1);
				expect(stats().found).toHaveLength(0);
			} else if (stats().reviewed) {
				expect(stats().found).toContain("image.create");
				expect(stats().found.length).toBeLessThanOrEqual(3);
			}
			expect(lines()).toHaveLength(
				["failure", "lost", "empty"].includes(mode) ? 0 : 1,
			);
			expect(f.h.toolchain.agents.executions.list("ao")).toHaveLength(0);
		} finally {
			await f.close();
		}
	},
);

test("a refused checkpoint cannot start a lookup, even if a later checkpoint succeeds", async () => {
	let checks = 0,
		attempted = false,
		refused = 0,
		savedAfterRefusal = false;
	// The records writer checkpoints the same scope. Let the plan be refused
	// first, then allow that independent write to succeed.
	const records = Promise.withResolvers<ReturnType<typeof noRecords>>();
	const f = await agendaFixture({
		script(kind, request) {
			if (kind === "records") return records.promise;
			if (
				kind !== "plan" ||
				!Object.is(request.schema, followUpPlanSchema) ||
				attempted
			)
				return;
			attempted = true;
			return {
				...planNothing(),
				followUp: {
					kind: "lookup",
					sourceId: "u",
					intent: "イラストを生成する",
					planRef: null,
				},
			};
		},
	});
	try {
		const save = f.deps.state.saveInTransaction;
		f.deps.state.saveInTransaction = (...args) => {
			if (attempted && !refused) {
				refused++;
				return false;
			}
			const saved = save(...args);
			if (refused && saved) savedAfterRefusal = true;
			return saved;
		};
		f.deps.previewWorkInTransaction = () => {
			checks++;
			return null;
		};
		await f.start();
		f.setBusy(true);
		await f.user("u");
		await f.assistant("answer", "イラストですね。");
		f.setBusy(false);
		for (let i = 0; i < 10; i++) await f.advance(2000);
		expect(refused).toBe(1);
		expect(checks).toBe(0);
		records.resolve(noRecords());
		await waitFor(() => savedAfterRefusal);
		await f.advance(2000);
		expect(checks).toBe(0);
	} finally {
		records.resolve(noRecords());
		await f.close();
	}
});

test("the dialogue preview does not write a search slot or grant an offer", async () => {
	const f = await agendaFixture({ media: imageFixture() });
	try {
		await f.start();
		f.setBusy(true);
		await f.user("u");
		f.h.store.readSnapshot((db) => {
			const changes = () => db.query("SELECT total_changes() AS n").get();
			const before = changes();
			const lookup = (id: string) =>
				f.h.dialogue.previewWorkInTransaction(db, id, "u", "画像生成");
			const hit = lookup("ao");
			expect(hit?.candidates.map((c) => c.id)).toContain("image.create");
			expect(hit?.origin).toEqual([]);
			expect(lookup("other")).toBeNull();
			expect(
				f.h.dialogue.previewWorkInTransaction(db, "ao", "missing", "画像生成"),
			).toBeNull();
			expect(changes()).toEqual(before);
		});
	} finally {
		await f.close();
	}
});
