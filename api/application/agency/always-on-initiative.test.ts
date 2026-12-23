import { expect, test } from "bun:test";
import { SET_QUIET } from "eumenes-agency/agenda";
import { saveItem } from "../../domains/memory/test/memory.fixture";
import { settle, waitFor } from "../../infrastructure/wait-for";
import {
	agendaFixture,
	composeSay,
	planNothing,
	replyWith,
} from "./always-on.fixture";

type Fixture = Awaited<ReturnType<typeof agendaFixture>>;
type Plan = {
	nothingToSay?: boolean;
	refusedLastDig?: Array<{ why: string }>;
	user: { memory: Array<{ id: string; text: string }> };
	notes: Array<{ id: string; summary: string }>;
};
const planOf = (prompt: string): Plan => JSON.parse(prompt.split("\n")[0]!);
const initiative = (
	kind: "research" | "ask" | "talk",
	text: string,
	refs: string[],
	topic = "",
) => ({
	add: [{ kind, text, refs, value: 5, reason: "fixture", topic }],
	drop: [],
	focus: topic,
});
const noteText =
	"題: 北側の歩道\n要約: 北側の歩道は利用可能です。\n---\n確認した範囲での結論です。";
const publicNote = () => ({ text: noteText, searches: 1, usage: null });
const ownLines = (f: Fixture) =>
	f.h.conversation.get("ao").messages.filter((m) => m.id.startsWith("agency:"));
const preference = (f: Fixture, key: string, text: string) =>
	saveItem(f.h.store, f.h.memory!, {
		conversationId: "ao",
		messageId: "user-a",
		kind: "preference",
		semanticKey: key,
		text,
	});

async function conversation(
	f: Fixture,
	answer = "散歩は気分転換になりますね。",
) {
	await f.start();
	await f.user(
		"user-a",
		"ao",
		"公園を歩くのが好きです。川沿いも好きです。検証専用の機微記録と検証専用の第三者記録もあります。",
	);
	await f.assistant("reply-a", answer);
	await f.advance(20_000);
	await f.advance(1);
}

test.each(["active", "speech", "all", "keep_note", "covered"] as const)(
	"a Memory commit can lead to one admitted research and a separately delivered report (%s)",
	async (mode) => {
		let work = 0;
		let proposed = false;
		let offered = false;
		let checkedAgain = false;
		const finish = Promise.withResolvers<void>();
		const f = await agendaFixture({
			webNote: {
				turn: async () => {
					work++;
					await finish.promise;
					return publicNote();
				},
			},
			script: (kind, request) => {
				if (kind === "compose")
					return composeSay("散歩には北側の歩道を使えます。");
				if (kind === "check" && mode === "covered") {
					const notes = JSON.parse(request.prompt.split("\n")[0]!) as Pick<
						Plan,
						"notes"
					>;
					return {
						verdict: "covered",
						coveredBy: notes.notes[0]!.id,
						request: null,
						reason: "同じ歩道",
					};
				}
				if (kind !== "plan") return undefined;
				const data = planOf(request.prompt);
				const memory = data.user.memory.find(
					(item) => item.text === "公園を歩くのが好き",
				);
				if (memory && !proposed) {
					proposed = true;
					return initiative(
						"research",
						"公園の北側の歩道が利用できるか調べる",
						[memory.id],
						"公園",
					);
				}
				if (mode === "covered" && data.notes.length && !checkedAgain) {
					if (!data.nothingToSay)
						return {
							...planNothing(),
							assessment: "北側は通行可。散歩に使える範囲を確認。",
							nextCheck: {
								change: "調査結果が届き、北側が使えると判明。",
								question: "手元のメモは遊歩道のどこまでを含むか。",
							},
						};
					checkedAgain = true;
					return initiative(
						"research",
						"遊歩道の通行可否の追跡",
						[data.notes[0]!.id],
						"公園",
					);
				}
				if (
					mode !== "keep_note" &&
					data.notes.length &&
					!offered &&
					(mode !== "covered" ||
						data.refusedLastDig?.some((r) => r.why === "covered"))
				) {
					offered = true;
					return initiative(
						"talk",
						"散歩に使える道を知らせる",
						[data.notes[0]!.id],
						"公園",
					);
				}
				return planNothing();
			},
		});
		try {
			await conversation(f);
			if (mode === "speech" || mode === "all") {
				await replyWith(f, [
					{
						name: SET_QUIET,
						arguments: { scope: mode, kind: "said", minutes: 10 },
					},
				]);
				await f.advance(1);
			}
			const before = f.calls("plan").length;
			const item = await preference(f, "walk.park", "公園を歩くのが好き");
			await f.advance(1000);
			if (mode === "all") {
				await f.advance(90_000);
				expect(f.calls("plan")).toHaveLength(before);
				expect(work).toBe(0);
				expect(f.host.inspect("ao")?.snapshot.tickets).toEqual([]);
				expect(ownLines(f)).toEqual([]);
				expect(f.host.status("ao").agenda).toMatchObject({
					pausedBy: "quiet",
					nextPlanAt: null,
				});
				return;
			}
			expect(
				f
					.calls("plan")
					.slice(before)
					.some((r) => r.prompt.includes("memory:" + item.id)),
			).toBe(true);
			const tickets = () => f.host.inspect("ao")?.snapshot.tickets ?? [];
			await waitFor(
				() => work > 0 && tickets().some((t) => !t.pendingAdmission),
			);
			expect(tickets()).toHaveLength(1);
			expect(work).toBe(1);
			finish.resolve();
			await waitFor(() => f.host.inspect("ao")?.snapshot.notes.length === 1);
			expect(work).toBe(1);
			expect(f.host.inspect("ao")?.snapshot.tickets).toEqual([]);
			for (let i = 0; i < 6; i++) await f.advance(15_000);
			const afterResearch = f
				.calls("plan")
				.map((r) => planOf(r.prompt))
				.find((p) => p.notes.length > 0);
			expect(afterResearch?.notes).toMatchObject([
				{ summary: "北側の歩道は利用可能です。", talkedAbout: false },
			]);
			if (mode === "active" || mode === "covered") {
				const drafts = f.calls("compose");
				expect(drafts).toHaveLength(1);
				expect(JSON.parse(drafts[0]!.prompt.split("\n")[0]!)).toMatchObject({
					item: { kind: "talk", text: "散歩に使える道を知らせる" },
					note: { summary: "北側の歩道は利用可能です。" },
				});
				expect(ownLines(f).map((m) => m.text)).toEqual([
					"散歩には北側の歩道を使えます。",
				]);
				if (mode === "covered") {
					expect(f.calls("check")).toHaveLength(1);
					expect(f.host.status("ao").agenda?.lastRejection).toMatchObject({
						stage: "check",
						reason: "covered",
					});
					expect(
						f
							.calls("plan")
							.filter((r) => planOf(r.prompt).refusedLastDig?.length),
					).toHaveLength(1);
				}
			} else {
				expect(ownLines(f)).toEqual([]);
				if (mode === "speech")
					expect(f.host.status("ao").agenda?.speechQuietUntil).toBeGreaterThan(
						f.now,
					);
			}
		} finally {
			finish.resolve();
			await f.close();
		}
	},
);

test("while the foreground is busy, Memory writes coalesce and marked or unrelated writes do not wake the plan", async () => {
	const f = await agendaFixture();
	try {
		await conversation(f);
		const before = f.calls("plan").length;
		const marked = await f.h.store.write((db) =>
			[
				{
					semanticKey: "mark.secret",
					text: "検証専用の機微記録",
					sensitive: true,
				},
				{
					semanticKey: "mark.other",
					text: "検証専用の第三者記録",
					aboutOther: true,
				},
			].map((item) =>
				f.h.memory!.rememberExplicitInTransaction(db, {
					conversationId: "ao",
					sourceRunId: item.semanticKey,
					messageId: "user-a",
					kind: "personal_fact",
					subject: "self",
					quote: item.text,
					polarity: "affirmed",
					...item,
				}),
			),
		);
		expect(marked.map((m) => m.status)).toEqual(["applied", "applied"]);
		await f.advance(1000);
		expect(f.calls("plan")).toHaveLength(before);
		f.setBusy(true);
		await preference(f, "walk.park", "公園を歩くのが好き");
		const newest = await preference(f, "walk.river", "川沿いを歩くのが好き");
		await f.advance(1000);
		expect(f.calls("plan")).toHaveLength(before);
		f.setBusy(false);
		await f.advance(1000);
		const after = f
			.calls("plan")
			.slice(before)
			.map((r) => planOf(r.prompt))
			.filter((p) => !p.nothingToSay);
		expect(after).toHaveLength(1);
		expect(after[0]!.user.memory.map((m) => m.id)).toContain(
			"memory:" + newest.id,
		);
		expect(after[0]!.user.memory).toHaveLength(2);
		await f.advance(1);
		const final = f.calls("plan").length;
		expect(final).toBe(before + 1);
		await f.h.store.write(() => {});
		await f.advance(120_000);
		expect(f.calls("plan")).toHaveLength(final);
	} finally {
		await f.close();
	}
});

test("forgetting a Memory source while a plan is out prevents new work on that version", async () => {
	const finish = Promise.withResolvers<void>();
	let entered = false;
	let work = 0;
	const f = await agendaFixture({
		webNote: {
			turn: async () => {
				work++;
				return publicNote();
			},
		},
		script: (kind, req) => {
			const old =
				kind === "plan"
					? planOf(req.prompt).user.memory.find(
							(m) => m.text === "公園を歩くのが好き",
						)
					: undefined;
			if (!old) return undefined;
			entered = true;
			return finish.promise.then(() =>
				initiative("research", "公園への別の道を確認する", [old.id], "公園"),
			);
		},
	});
	try {
		await conversation(f);
		const oldId = (await preference(f, "walk.park", "公園を歩くのが好き")).id;
		await f.advance(1000);
		await waitFor(() => entered, { timeout: 1000 });
		const forgetting = f.h.memory!.forget({
			conversationId: "ao",
			itemIds: [oldId],
			messageIds: [],
		});
		await waitFor(() => !f.h.memory!.list().some((item) => item.id === oldId), {
			timeout: 1000,
		});
		finish.resolve();
		expect((await forgetting).completed).toBe(true);
		await settle();
		for (let i = 0; i < 4; i++) await f.advance(1000);
		expect(work).toBe(0);
		expect(f.host.inspect("ao")?.snapshot.tickets).toEqual([]);
		expect(ownLines(f)).toEqual([]);
		expect(f.calls("plan").at(-1)?.prompt).not.toContain("memory:" + oldId);
	} finally {
		finish.resolve();
		await f.close();
	}
});

test("a Memory mark added after composing keeps the held line out of the conversation", async () => {
	let planned = false;
	const f = await agendaFixture({
		script: (kind, req) => {
			if (kind === "compose") return composeSay("公園を歩くのがお好きですね。");
			if (
				kind !== "plan" ||
				planned ||
				!planOf(req.prompt).user.memory.some(
					(m) => m.text === "公園を歩くのが好き",
				)
			)
				return undefined;
			planned = true;
			// The line also uses Memory while drafting, without citing its id in the model's proposal.
			return initiative("talk", "公園を歩く話", ["user-a"], "公園");
		},
	});
	const remember = (marked: boolean) =>
		f.h.store.write((db) =>
			f.h.memory!.rememberExplicitInTransaction(db, {
				conversationId: "ao",
				sourceRunId: marked ? "marked" : "unmarked",
				messageId: "user-a",
				quote: "公園を歩くのが好き",
				kind: "preference",
				semanticKey: "walk.park",
				subject: "self",
				text: "公園を歩くのが好き",
				polarity: "affirmed",
				sensitive: marked,
			}),
		);
	try {
		await f.start();
		await f.user("user-a", "ao", "公園を歩くのが好きです。");
		await f.assistant("reply-a", "いいですね。");
		expect((await remember(false)).status).toBe("applied");
		await f.advance(2000);
		expect(f.calls("compose")).toHaveLength(1);
		expect(ownLines(f)).toEqual([]);
		expect((await remember(true)).status).toBe("unchanged");
		for (let i = 0; i < 3; i++) await f.advance(15_000);
		expect(ownLines(f)).toEqual([]);
	} finally {
		await f.close();
	}
});

test.each([false, true])(
	"the status reports question-only waiting until the user next speaks (%s)",
	async (asked) => {
		let ready = false;
		let proposed = false;
		const question = "どの公園が好きですか？";
		const f = await agendaFixture({
			script: (kind, request) => {
				if (kind === "compose")
					return { ...composeSay(question), questions: 1 };
				if (kind !== "plan" || !ready) return undefined;
				if (request.prompt.includes('"id":"user-b"'))
					return { ...planNothing(), focus: "公園" };
				if (proposed) return undefined;
				proposed = true;
				return initiative("ask", question, ["user-a"], "公園");
			},
		});
		try {
			await f.start();
			await f.user("user-a", "ao", "よく公園を散歩します。");
			await f.assistant(
				"reply-a",
				asked ? "いつも朝に歩いていますか？" : "朝の散歩はいいですね。",
			);
			for (let i = 0; i < 21; i++)
				await f.assistant("extra-" + i, "散歩の話の続きです。");
			ready = true;
			await f.advance(1000);
			await f.advance(90_000);
			expect(f.host.status("ao").agenda?.waitingForAnswer).toBe(true);
			if (!asked) {
				expect(ownLines(f)).toHaveLength(1);
				return;
			}
			expect(ownLines(f)).toHaveLength(0);
			expect(f.host.status("ao").idle?.blockedBy).toBeNull();
			await f.user("user-b", "ao", "朝です。");
			expect(f.host.status("ao").agenda?.waitingForAnswer).toBe(false);
			await f.assistant("reply-b", "朝の散歩は気持ちよさそうですね。");
			await waitFor(async () => {
				await f.advance(1000);
				return ownLines(f).length > 0;
			});
			expect(ownLines(f).map((m) => m.text)).toEqual([question]);
		} finally {
			await f.close();
		}
	},
);

test("set_quiet persists a scoped stop only on a quoted current instruction and does not confuse a greeting with a release", async () => {
	const f = await agendaFixture();
	const { readInitiativeControl } = await import("../../domains/dialogue");
	const active = () =>
		f.h.store.read((db) =>
			readInitiativeControl(db, f.now, { conversationId: "ao" }),
		);
	try {
		await f.start();
		const issue = async (
			id: string,
			kind: string,
			text: string,
			quote: string,
		) => {
			await f.user(id, "ao", text);
			return replyWith(
				f,
				[
					{
						name: SET_QUIET,
						arguments: { scope: "experience", kind, quote, target: "profile" },
					},
				],
				{ runId: "run-" + id, messageIds: [id] },
			);
		};
		const phrase = "どの会話でも経験からの先回りは休んで";
		await issue("quiet-a", "stop", "今は雑談しよう", phrase);
		expect(active().experience).toBe(false);
		await issue("quiet-b", "stop", phrase, phrase);
		expect(active()).toMatchObject({
			all: false,
			speech: false,
			experience: true,
		});
		await f.restart();
		await issue("quiet-c", "resume", "ただいま", "再開して");
		expect(active().experience).toBe(true);
		await issue(
			"quiet-d",
			"resume",
			"全体の先回りを再開して",
			"全体の先回りを再開して",
		);
		expect(active().experience).toBe(false);
	} finally {
		await f.close();
	}
});

test("settings save finishes before curiosity starts and notices in one turn start one exploration", async () => {
	let steps = 0;
	let wake: (() => void) | undefined;
	const f = await agendaFixture({
		curiosity: {
			judgment: () => null,
			connect: () => ({
				async step() {
					steps++;
				},
				subscribe(listener) {
					wake = listener;
					return () => {
						wake = undefined;
					};
				},
				interrupt() {},
				close() {},
			}),
		},
	});
	try {
		await f.start();
		const before = steps;
		let notified = false;
		const unsubscribe = f.h.store.onCommit(() => {
			if (notified) return;
			notified = true;
			wake?.();
			wake?.();
		});
		try {
			const settings = f.h.settings.get();
			settings.agency.emotion = true;
			await f.h.settings.apply({
				requestId: crypto.randomUUID(),
				expectedRevision: settings.revision,
				settings,
				keys: [],
			});
			expect(notified).toBe(true);
			expect(f.h.settings.get().agency.emotion).toBe(true);
			expect(steps).toBe(before);
			await settle();
			expect(steps).toBe(before + 1);
		} finally {
			unsubscribe();
		}
	} finally {
		await f.close();
	}
});

test("a stop that invalidates its own experience returns only the committed receipt and no stale continuation", async () => {
	const { readInitiativeControl } = await import("../../domains/dialogue");
	const f = await agendaFixture({
		curiosity: {
			experienceInTransaction(db, id) {
				const c = readInitiativeControl(db, 0, { conversationId: id });
				return c.experience
					? null
					: {
							version: c.version,
							refs: ["memory:memory-a"],
							data: [{ topic: "example private interest" }],
						};
			},
			judgment: () => null,
			connect: () => ({
				step: async () => {},
				subscribe: () => () => {},
				interrupt() {},
				close() {},
			}),
		},
	});
	try {
		await f.start();
		const words = "この会話では先回りを休んで";
		await f.user("user-a", "ao", words);
		const { reply, seen } = await replyWith(f, [
			{
				name: SET_QUIET,
				arguments: {
					kind: "stop",
					scope: "experience",
					quote: words,
					target: "conversation",
				},
			},
		]);
		expect(JSON.stringify(seen[0])).toContain("example private interest");
		expect(seen).toHaveLength(1);
		expect(reply.text).toContain("停止しました");
		expect(reply.text).not.toContain("example private interest");
		expect(
			f.h.store.read(
				(db) =>
					readInitiativeControl(db, f.now, { conversationId: "ao" }).experience,
			),
		).toBe(true);
	} finally {
		await f.close();
	}
});
