import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test } from "bun:test";
import { setupSteward, type StewardHarness } from "./steward.fixture";

const step = "review-memory";
const answer = {
	bounds: "same",
	period: "same",
	conditions: "same",
	relation: "equivalent",
	left: "L1",
	right: "R1",
};
let h: StewardHarness;
afterEach(async () => {
	await h?.close();
});

async function setup() {
	h = await setupSteward({
		restMs: 0,
		conversationOnLarm: false,
		memoryReview: { conversationIds: ["c1"], route: () => "selected" },
		localCurationConnection: () => "saved",
		checkLocalCuration: async () => ({ model: "fixture-model" }),
	});
	h.inference.answer(step, answer);
}
const seed = (key: string, text: string) =>
	h.seedMemory({ user: text, key, text });
async function untilCall(n: number) {
	for (let i = 0; i < 12 && h.inference.callsOf(step).length < n; i++) {
		await h.kick();
		await h.fireTimer();
		await h.pump();
	}
	expect(h.inference.callsOf(step)).toHaveLength(n);
}

test("identical summaries retain the different limits in their original messages through review", async () => {
	await setup();
	const text = "別便で発送する";
	const quotes = ["重さが2kg以上なら", "重さが2kgを超えたら"].map(
		(condition) => condition + text,
	);
	for (const [i, user] of quotes.entries())
		await h.seedMemory({ key: `shipping.${i}`, user, text });
	h.inference.answer(step, {
		...answer,
		bounds: "unequal",
		relation: "conditional",
	});
	await h.kick();
	await h.drain();
	const calls = h.inference.callsOf(step);
	expect(calls).toHaveLength(1);
	const call = calls[0]!;
	// "different" is reserved for unrelated facts, not for a change in a limit.
	const comparison = { enum: ["same", "unequal", "unknown"] };
	expect(call.schema).toMatchObject({
		additionalProperties: false,
		properties: {
			bounds: comparison,
			period: comparison,
			conditions: comparison,
		},
		required: expect.arrayContaining([
			"bounds",
			"period",
			"conditions",
			"relation",
			"left",
			"right",
		]),
	});
	expect(call.data).toMatchObject({
		left: { text, source: { label: "L1" } },
		right: { text, source: { label: "R1" } },
	});
	for (const quote of quotes)
		expect(JSON.stringify(call.data)).toContain(quote);
	expect(h.store.read(h.review!.list)).toMatchObject([
		{ relation: "conditional" },
	]);
});

test("50 shared comparisons survive unrelated writes and only the 50 dependent pairs expire on correction", async () => {
	await setup();
	const words = Array.from(
		{ length: 50 },
		(_, i) => String.fromCodePoint(0x4e00 + i) + "報",
	);
	const common = words.join(" ");
	const hub = await seed("hub", common);
	for (const [i, text] of words.entries())
		await seed(
			String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)),
			text,
		);
	await seed("xx", "辛い料理が好き");
	await seed("yy", "辛い料理が好きです");
	h.inference.answer(step, { ...answer, relation: "different" });
	await h.kick();
	await h.drain(900);
	const count = () => h.inference.callsOf(step).length;
	const before = count();
	expect(before).toBe(51);
	const decisions = () => h.store.read((db) => h.review!.list(db));
	const initial = decisions();
	expect(initial.length).toBe(before);
	const touches = initial.filter((row) => row.ids.includes(hub.itemId));
	expect(touches).toHaveLength(50);
	expect(
		h.units().filter((row) => row.step === step && row.state !== "applied"),
	).toEqual([]);
	await h.store.write((db) => {
		const window = h.memory.publishWindowInTransaction(db, "c1", {});
		if (!window) throw Error("no_window");
		h.memory.recordUsageInTransaction(
			db,
			"read",
			"c1",
			h.memory.preparedWindow(window),
		);
		h.memory.republishWindowInTransaction(db, "c1");
	});
	await seed("zy", "抹茶味");
	await h.kick();
	await h.drain();
	expect(count()).toBe(before);
	const correction = await h.say("user", "新しい内容だけです");
	const [updated] = await h.store.write((db) =>
		h.memory.applyCurationInTransaction(db, {
			conversationId: "c1",
			items: [
				{
					op: "update",
					itemId: hub.itemId,
					revision: 1,
					text: "新しい内容だけです",
					messageId: correction,
					quote: "新しい内容だけです",
				},
			],
		}),
	);
	expect(updated?.status).toBe("applied");
	expect(decisions()).toEqual(
		initial.filter((row) => !row.ids.includes(hub.itemId)),
	);
	await h.kick();
	await h.drain(900);
	expect(
		decisions().filter((row) => row.ids.includes(hub.itemId)),
	).toHaveLength(0);
	expect(h.inference.captures.every((c) => c.route === "curation")).toBe(true);
}, 30000);

test("four preemptions keep one pair pending, the fifth attempt commits once despite an unrelated new memory", async () => {
	await setup();
	await seed("first", "報告は結論から");
	await seed("second", "報告は結論を先に");
	for (let i = 1; i <= 5; i++) {
		const late = Promise.withResolvers<typeof answer>();
		h.inference.script(step, () => late.promise);
		await untilCall(i);
		if (i < 5) {
			h.time.ms += 15000;
			h.foreground.add("other");
			await h.store.write(h.steward.preemptLocalCurationInTransaction);
		} else await seed("x", "猫好き");
		h.time.ms += i < 5 ? 5000 : 20000;
		late.resolve(answer);
		await h.pump();
		expect(h.store.read((db) => h.review!.list(db))).toHaveLength(
			i === 5 ? 1 : 0,
		);
		h.foreground.clear();
	}
	await h.kick();
	await h.drain();
	const units = h.units().filter((u) => u.step === step);
	expect(units.filter((u) => u.state === "applied")).toHaveLength(1);
	expect(units.filter((u) => u.state === "failed")).toHaveLength(0);
	expect(h.inference.callsOf(step)).toHaveLength(5);
	expect(h.inference.captures.every((c) => c.route === "curation")).toBe(true);
});

test("an offline backlog survives three days and restart while requests use only the main route", async () => {
	let online = false;
	const opts = {
		restMs: 0,
		goals: true,
		conversationOnLarm: false,
		memoryReview: { conversationIds: ["c1"], route: () => "selected" },
		localCurationConnection: () => "saved",
		checkLocalCuration: async () => {
			if (!online) throw Error("network_unavailable");
			return { model: "fixture-model" };
		},
	};
	h = await setupSteward(opts);
	await seed("report.first", "普段の報告は結論から");
	await seed("report.alias", "いつもの報告は結論を先に");
	await h.kick();
	await h.pump();
	expect(h.steward.localCurationStatus().memoryReview?.count).toBe(1);
	expect(h.inference.calls).toHaveLength(0);
	h.inference.answer("curate-memory", {
		resolve: [
			{
				request: "r1",
				action: "remember",
				refs: [],
				alsoIn: [],
				text: "私の誕生日は5月1日",
				kind: "personal_fact",
				key: "kz",
			},
		],
	});
	await h.run({
		user: "私の誕生日は5月1日だと覚えて",
		end: "cancelled",
		requests: [{ kind: "remember", what: "私の誕生日は5月1日" }],
	});
	await h.drain(50, { timers: false });
	expect(h.memory.list().some((m) => m.text === "私の誕生日は5月1日")).toBe(
		true,
	);
	h.inference.answer("curate-goals", {
		goals: [
			{
				op: "adopt",
				ref: null,
				text: "毎月本を読む",
				priority: null,
				evidence: "e1",
				entities: [],
				request: "r1",
			},
		],
	});
	await h.run({
		user: "毎月本を読むのが目標",
		end: "cancelled",
		requests: [{ kind: "goal", what: "毎月本を読む" }],
	});
	await h.drain(50, { timers: false });
	expect(h.inbox().filter((r) => r.state === "done")).toHaveLength(2);
	expect(h.inference.captures.map((it) => it.route)).toEqual([
		"conversation",
		"conversation",
	]);
	const dir = h.dir,
		startMs = h.time.ms + 3 * 86400000;
	await h.close(true);
	h = await setupSteward({ ...opts, dir, startMs });
	await h.kick();
	await h.pump();
	expect(h.inference.calls).toHaveLength(0);
	expect(h.steward.localCurationStatus().memoryReview?.count).toBe(1);
	online = true;
	h.inference.answer(step, answer);
	await h.drain();
	expect(h.inference.callsOf(step)).toHaveLength(1);
	expect(h.inference.captures.map((it) => it.route)).toEqual(["curation"]);
	expect(h.store.read(h.review!.list)).toHaveLength(1);
	expect(h.timerTimes()).toHaveLength(0);
});

test("only two deadlines after generation hold one pair, and unrelated work advances first", async () => {
	await setup();
	await seed("ab", "紅茶好き");
	await seed("cd", "紅茶大好き");
	await seed("ef", "海辺散歩");
	await seed("gh", "海辺散歩です");
	const timeout = () => {
		const call = h.inference.calls.at(-1)!;
		const session = call.session as {
			onGeneration: (event: "started") => void;
		};
		session.onGeneration("started");
		throw Error("local_timeout");
	};
	h.inference.script(
		step,
		new Error("local_timeout"),
		timeout,
		timeout,
		answer,
		timeout,
	);
	await h.kick();
	await h.drain(350);
	const calls = h.inference.callsOf(step);
	expect(
		calls
			.map((c) => c.session)
			.every(
				(x) =>
					(x as { limitIncludesReasoning?: boolean }).limitIncludesReasoning,
			),
	).toBe(true);
	expect(calls).toHaveLength(5);
	expect(h.steward.localCurationStatus().holds).toMatchObject([
		{ step, reason: "review_generation_timeout", count: 1 },
	]);
	expect(h.store.read(h.review!.list)).toHaveLength(1);
	expect(h.steward.localCurationStatus().reason).not.toBe(
		"connection_unavailable",
	);
	expect(h.inference.captures.every((c) => c.maxOutputTokens === 1200)).toBe(
		true,
	);
});

test("a replaced selection, a forgotten source and late responses cannot publish stale results", async () => {
	let route: string | null = "v1";
	h = await setupSteward({
		restMs: 0,
		memoryReview: { conversationIds: ["c1"], route: () => route },
		localCurationConnection: () => "saved",
		checkLocalCuration: async () => ({ model: "fixture-model" }),
	});
	const a = await seed("ab", "紅茶好き");
	await seed("cd", "紅茶大好き");
	const first = Promise.withResolvers<typeof answer>();
	h.inference.script(step, () => first.promise);
	await untilCall(1);
	route = null;
	await h.store.write(h.steward.localCurationRouteChangedInTransaction);
	route = "v2";
	first.resolve(answer);
	await h.pump();
	expect(h.store.read(h.review!.list)).toEqual([]);
	const second = Promise.withResolvers<typeof answer>();
	h.inference.script(step, () => second.promise);
	await untilCall(2);
	await h.memory.forget({
		conversationId: "c1",
		itemIds: [a.itemId],
		messageIds: [],
	});
	second.resolve(answer);
	await h.pump();
	await h.drain();
	expect(h.store.read(h.review!.list)).toEqual([]);
	expect(h.store.read(h.review!.pending)).toEqual([]);
	expect(h.inference.calls).toHaveLength(2);
});

test.each([undefined, "unexpected"])(
	"a missing or different response model (%s) is held without publication",
	async (model) => {
		await setup();
		await seed("ab", "紅茶好き");
		await seed("cd", "紅茶大好き");
		h.inference.state.reviewModel = model;
		await h.kick();
		await h.drain();
		expect(h.store.read(h.review!.list)).toEqual([]);
		expect(h.steward.localCurationStatus().holds).toMatchObject([
			{
				step,
				count: 1,
				reason: model ? "review_model_changed" : "review_model_unknown",
			},
		]);
	},
);

test("journal replay after restoring an older DB protects the other witness and resets completed work; normal restart does not", async () => {
	await setup();
	const a = await seed("aa", "報告は結論から"),
		b = await seed("bb", "報告は結論を先に");
	await seed("cc", "猫好き");
	await seed("dd", "猫好きです");
	await h.kick();
	await h.drain();
	expect(h.store.read(h.review!.list)).toHaveLength(2);
	const preview = () =>
		h.store.write((db) =>
			h.review!.preview(db, {
				surface: "search",
				ordered: [a, b].map((row) => ({ id: row.itemId, revision: 1 })),
				fits: () => true,
			}),
		);
	expect(await preview()).toHaveLength(1);
	const { dir } = h,
		backup = join(dir, "earlier.sqlite3"),
		dbPath = join(dir, "db.sqlite3");
	const restart = async () => {
		h = await setupSteward({
			dir,
			restMs: 0,
			memoryReview: { conversationIds: ["c1"], route: () => "selected" },
			localCurationConnection: () => "saved",
			checkLocalCuration: async () => ({ model: "fixture-model" }),
		});
		h.inference.answer(step, answer);
	};
	await h.close(true);
	copyFileSync(dbPath, backup);
	await restart();
	await h.kick();
	await h.drain();
	expect(h.store.read(h.review!.list)).toHaveLength(2);
	expect(h.inference.calls).toHaveLength(0);
	await h.memory.forget({
		conversationId: "c1",
		itemIds: [a.itemId],
		messageIds: [],
	});
	expect(await preview()).toHaveLength(0);
	await h.close(true);
	copyFileSync(backup, dbPath);
	await restart();
	expect(h.store.read(h.review!.list)).toHaveLength(0);
	expect(await preview()).toHaveLength(0);
	await h.kick();
	await h.drain();
	expect(h.inference.callsOf(step)).toHaveLength(1);
	expect(h.store.read(h.review!.list)).toHaveLength(1);
	expect(h.memory.list().map((m) => m.id)).not.toContain(a.itemId);
	expect(await preview()).toHaveLength(0);
	const peer = { id: b.itemId, revision: 1 };
	expect(h.memory.review.holds()).toContainEqual(peer);
	await h.memory.review.retain(peer);
	expect(h.memory.list().map((m) => m.id)).toContain(b.itemId);
});

test("a single insufficient judgement remains a held pair; a changed assignment retries it once", async () => {
	let route = "old";
	h = await setupSteward({
		restMs: 0,
		memoryReview: { conversationIds: ["c1"], route: () => route },
		localCurationConnection: () => "saved",
		checkLocalCuration: async () => ({ model: "fixture-model" }),
	});
	await seed("ab", "会議は午前中");
	await seed("cd", "会議は午前");
	h.inference.script(step, { ...answer, relation: "insufficient" }, answer);
	const before = h.time.ms;
	await h.kick();
	await h.drain();
	expect(h.inference.captures[0]!.deadline - before).toBe(90000);
	expect(h.inference.callsOf(step)).toHaveLength(1);
	expect(h.steward.localCurationStatus().holds).toMatchObject([
		{ reason: "review_insufficient", count: 1 },
	]);
	expect(h.store.read(h.review!.list)).toHaveLength(0);
	route = "new";
	await h.kick();
	await h.drain();
	expect(h.inference.callsOf(step)).toHaveLength(2);
	expect(h.store.read(h.review!.list)).toHaveLength(1);
});

test("a missing connection leaves durable work but no retries, and a recent conversation does not block a rested pair", async () => {
	let connected = false;
	h = await setupSteward({
		restMs: 10000,
		memoryReview: { conversationIds: ["c1", "other"], route: () => "epoch" },
		localCurationConnection: () => (connected ? "saved" : null),
		checkLocalCuration: async () => ({ model: "fixture-model" }),
	});
	h.inference.answer(step, answer);
	await seed("aa", "紅茶好き");
	await seed("bb", "紅茶大好き");
	await h.kick();
	await h.drain();
	expect(h.inference.calls).toHaveLength(0);
	expect(h.store.read(h.review!.pending)).toHaveLength(1);
	h.time.ms += 12000;
	await h.seedMemory({
		key: "cc",
		user: "山道散歩",
		text: "山道散歩",
		conversationId: "other",
	});
	await h.seedMemory({
		key: "dd",
		user: "山道散歩です",
		text: "山道散歩です",
		conversationId: "other",
	});
	connected = true;
	await h.kick();
	await h.pump();
	await h.fireTimer();
	await h.pump();
	expect(h.inference.callsOf(step)).toHaveLength(1);
	expect(JSON.stringify(h.inference.calls[0]?.data)).not.toContain("山道");
	await h.drain();
	expect(h.inference.callsOf(step)).toHaveLength(2);
	expect(h.store.read(h.review!.list)).toHaveLength(2);
});
