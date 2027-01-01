import { afterEach, expect, test } from "bun:test";
import { setupSteward, type StewardHarness } from "./steward.fixture";
import { JOB_DEADLINE_MS, LOCAL_CURATION_RESOURCE } from "../contracts";

let harness: StewardHarness | undefined;
afterEach(async () => {
	await harness?.close();
	harness = undefined;
});

function attachTopicProtection(h: StewardHarness) {
	h.conversation.topics.attach({
		ready: (db) => h.memory.readyInTransaction(db),
		enabled: (id) => id === "c1",
		confirmed: (db, id) =>
			h.conversation.messageInTransaction(db, id)?.message.role === "user",
		blocked: (db, ids) => h.memory.blockedMessageIdsInTransaction(db, ids),
	});
	h.memory.registerForgetPurge((db, purge) =>
		h.conversation.topics.purge(db, purge.messageIds),
	);
}

test("only the selected conversation's backlog requests a catalog check", async () => {
	let checks = 0;
	const h = (harness = await setupSteward({
		localTopics: () => ({ conversationId: "c1", route: "local" }),
		localCurationConnection: () => "fixture-connection",
		checkLocalCuration: async () => {
			checks++;
			return { model: "fixture-model" };
		},
	}));
	attachTopicProtection(h);
	await h.kick();
	await h.say("user", "別の会話の発言", "elsewhere");
	await h.kick();
	await h.fireTimer();
	await h.pump();
	expect(checks).toBe(0);
	expect(h.units()).toEqual([]);
	expect(h.steward.localCurationStatus().history?.count).toBe(0);
	await h.say("user", "対象の会話の発言");
	await h.kick();
	expect(checks).toBe(1);
});

test("local curation waits for intake even before a run exists, then resumes without a run end", async () => {
	const h = (harness = await setupSteward({
		localTopics: () => ({ conversationId: "c1", route: "local" }),
	}));
	attachTopicProtection(h);
	await h.kick();
	await h.say("user", "整理待ちの発言");
	h.time.ms += 20_000;
	h.inference.script("curate-topics", { entries: [] });
	h.inference.state.foregroundBusy = true;
	await h.kick();
	expect(h.units()).toHaveLength(0);
	// A second input can arrive after enqueue but before the worker claims the job.
	h.inference.state.foregroundBusy = false;
	await h.kick();
	expect(h.units()).toHaveLength(1);
	h.inference.state.foregroundBusy = true;
	await h.pump();
	expect(h.inference.captures).toHaveLength(0);
	h.inference.state.foregroundBusy = false;
	await h.fireTimer();
	await h.pump();
	expect(h.inference.callsOf("curate-topics")).toHaveLength(1);
});

test("an idle topic cursor resumes after an outbox change without a dialogue completion", async () => {
	const h = (harness = await setupSteward({
		localTopics: () => ({ conversationId: "c1", route: "local" }),
	}));
	attachTopicProtection(h);
	await h.kick();
	const message = await h.say("user", "最初の決定");
	h.inference.script("curate-topics", { entries: [] }, { entries: [] });
	await h.kick("c1");
	for (
		let i = 0;
		i < 4 && h.inference.callsOf("curate-topics").length < 1;
		i++
	) {
		await h.fireTimer();
		await h.pump();
	}
	expect(h.inference.callsOf("curate-topics")).toHaveLength(1);
	await h.fireTimer(); // The consumer is idle after processing its first notification.
	await h.conversation.correct({ messageId: message, text: "訂正した決定" });
	for (
		let i = 0;
		i < 4 && h.inference.callsOf("curate-topics").length < 2;
		i++
	) {
		await h.fireTimer();
		await h.pump();
	}
	expect(h.inference.callsOf("curate-topics")).toHaveLength(2);
	expect(h.inference.callsOf("curate-topics")[1]?.data).toMatchObject({
		utterances: [{ text: "訂正した決定" }],
	});
});

test("topics use only confirmed sources, reject late results and revisit surviving evidence after a forget", async () => {
	const h = (harness = await setupSteward({
		localTopics: () => ({
			conversationId: "c1",
			route: "local",
			backfillFrom: "2026-10-01T00:00:00Z",
		}),
	}));
	attachTopicProtection(h);
	const one = await h.say("user", "出発日は金曜に決めた");
	const two = await h.say("user", "帰りは未定");
	await h.say("assistant", "採用されていない回答");
	await h.say("user", "別の案件", "c2");
	const late = Promise.withResolvers<Record<string, unknown>>();
	const answer = (evidence: string[]) => ({
		entries: [
			{
				existing: null,
				group: "g1",
				title: "出張",
				kind: "decision",
				text: "金曜出発",
				evidence,
			},
		],
	});
	h.inference.script("curate-topics", answer(["e1", "e2"]), () => late.promise);
	const pump = async (count: number) => {
		await h.kick("c1");
		for (
			let i = 0;
			i < 6 && h.inference.callsOf("curate-topics").length < count;
			i++
		) {
			await h.fireTimer();
			await h.pump();
		}
	};
	await pump(1);
	expect(h.conversation.topics.list("c1")).toMatchObject([
		{ sources: [{ id: one }, { id: two }] },
	]);
	expect(h.conversation.topics.list("c2")).toEqual([]);
	await h.say("user", "切符について補足");
	await pump(2);
	await h.store.write((db) =>
		h.memory.forgetInTransaction(db, {
			conversationId: "c1",
			itemIds: [],
			messageIds: [one],
		}),
	);
	expect(h.conversation.topics.list("c1")).toEqual([]);
	late.resolve(answer(["e1"]));
	await h.pump();
	expect(h.conversation.topics.list("c1")).toEqual([]);
	h.inference.script("curate-topics", {
		entries: [
			{
				existing: null,
				group: "g1",
				title: "出張",
				kind: "pending",
				text: "帰りは未定",
				evidence: ["e1"],
			},
		],
	});
	await pump(3);
	expect(h.conversation.topics.list("c1")).toMatchObject([
		{ text: "帰りは未定", sources: [{ id: two }] },
	]);
	expect(
		h.inference.captures.every((request) => request.route === "curation"),
	).toBe(true);
});

test("unconfigured and offline topic work survives a restart and resumes from valid sources", async () => {
	let route: string | null = null;
	let online = false;
	const checks: string[] = [];
	const options = {
		localTopics: () => ({
			conversationId: "c1",
			route: route ?? "unconfigured",
		}),
		localCurationConnection: () => route,
		async checkLocalCuration() {
			checks.push(route!);
			if (!online) throw new Error("network_unavailable");
			return { model: "fixture-model" };
		},
	};
	let h = (harness = await setupSteward(options));
	attachTopicProtection(h);
	await h.store.write((db) => h.steward.kickInTransaction(db));
	const forgotten = await h.say("user", "破棄する決定");
	const kept = await h.say("user", "残す決定");
	await h.store.write((db) => h.steward.kickInTransaction(db));
	expect(checks).toEqual([]);
	expect(h.steward.localCurationStatus()).toMatchObject({
		reason: "unconfigured",
		history: { count: 2, oldestAt: expect.any(String) },
	});
	route = "saved-selection";
	await h.store.write((db) => h.steward.kickInTransaction(db));
	for (let i = 0; i < 10; i++) {
		await h.kick("c1");
		await h.fireTimer();
	}
	expect(checks).toEqual(["saved-selection"]);
	const firstRetry = h.time.ms;
	await h.fireTimer();
	expect(checks).toEqual(["saved-selection", "saved-selection"]);
	expect(h.time.ms - firstRetry).toBe(15_000);
	const secondRetry = h.time.ms;
	await h.fireTimer();
	expect(h.time.ms - secondRetry).toBe(30_000);
	expect(h.inference.callsOf("curate-topics")).toEqual([]);
	expect(h.units().filter((u) => u.step === "curate-topics")).toEqual([]);
	expect(
		h.store.read((db) =>
			h.queue.openJobForResourceInTransaction(db, LOCAL_CURATION_RESOURCE),
		),
	).toBeNull();
	const { dir } = h;
	const startMs = h.time.ms + JOB_DEADLINE_MS + 1;
	await h.close(true);
	h = harness = await setupSteward({ ...options, dir, startMs });
	attachTopicProtection(h);
	await h.store.write((db) => h.steward.kickInTransaction(db));
	await h.store.write((db) =>
		h.memory.forgetInTransaction(db, {
			conversationId: "c1",
			itemIds: [],
			messageIds: [forgotten],
		}),
	);
	expect(h.steward.localCurationStatus()).toMatchObject({
		reason: "connection_unavailable",
		active: false,
	});
	online = true;
	h.inference.script("curate-topics", {
		entries: [
			{
				existing: null,
				group: "g1",
				title: "議事",
				kind: "decision",
				text: "残す決定",
				evidence: ["e1"],
			},
		],
	});
	for (let i = 0; i < 6 && !h.inference.callsOf("curate-topics").length; i++) {
		await h.fireTimer();
		await h.pump();
	}
	expect(h.inference.callsOf("curate-topics")).toHaveLength(1);
	expect(
		h.inference.captures.filter((c) => c.route === "curation"),
	).toHaveLength(1);
	expect(h.conversation.topics.list("c1")).toMatchObject([
		{ sources: [{ id: kept }] },
	]);
	expect(h.steward.localCurationStatus()).toMatchObject({
		reason: "ready",
		history: { count: 0 },
	});
});

test("topic batches shrink across restart and retain a held source while later sources are indexed", async () => {
	const options = {
		localTopics: () => ({ conversationId: "c1", route: "local" }),
	};
	let h = (harness = await setupSteward(options));
	attachTopicProtection(h);
	await h.kick();
	const first = await h.say("user", "入力上限で保留する決定");
	const later = await h.say("user", "後から処理できる決定");
	h.inference.script("curate-topics", new Error("context_budget_exceeded"));
	await h.rest();
	expect(h.inference.callsOf("curate-topics")[0]?.data).toMatchObject({
		utterances: [
			{ text: "入力上限で保留する決定" },
			{ text: "後から処理できる決定" },
		],
	});
	const { dir } = h;
	const startMs = h.time.ms + 60_000;
	await h.close(true);
	h = harness = await setupSteward({ ...options, dir, startMs });
	attachTopicProtection(h);
	h.inference.script("curate-topics", new Error("context_window_exceeded"), {
		entries: [
			{
				existing: null,
				group: "fixture",
				title: "後続",
				kind: "decision",
				text: "後から処理できる決定",
				evidence: ["e1"],
			},
		],
	});
	await h.kick();
	for (let i = 0; i < 8; i++) {
		await h.fireTimer();
		await h.pump();
	}
	expect(
		h.inference.callsOf("curate-topics").map((call) => call.data.utterances),
	).toMatchObject([
		[{ text: "入力上限で保留する決定" }],
		[{ text: "後から処理できる決定" }],
	]);
	expect(h.conversation.topics.list("c1")).toMatchObject([
		{ sources: [{ id: later }] },
	]);
	expect(h.steward.localCurationStatus()).toMatchObject({
		history: { count: 0, hasRevisits: true },
		holds: [
			{ step: "curate-topics", count: 1, reason: "context_window_exceeded" },
		],
	});
	const source = h.store.read((db) =>
		h.conversation.sourceInTransaction(db, first),
	);
	expect(source.state).toBe("available");
});

test("a single source above the static budget is retained and later sources still reach the topic index", async () => {
	const h = (harness = await setupSteward({
		localTopics: () => ({ conversationId: "c1", route: "local" }),
	}));
	attachTopicProtection(h);
	await h.kick();
	await h.say("user", "字".repeat(8500));
	const later = await h.say("user", "後続の決定");
	h.inference.script("curate-topics", {
		entries: [
			{
				existing: null,
				group: "fixture",
				title: "後続",
				kind: "decision",
				text: "後続の決定",
				evidence: ["e1"],
			},
		],
	});
	for (let i = 0; i < 6; i++) {
		await h.fireTimer();
		await h.pump();
	}
	expect(h.inference.callsOf("curate-topics")).toHaveLength(1);
	expect(h.conversation.topics.list("c1")).toMatchObject([
		{ sources: [{ id: later }] },
	]);
	expect(h.steward.localCurationStatus()).toMatchObject({
		history: { count: 0, hasRevisits: true },
		holds: [{ step: "curate-topics", count: 1, reason: "body_too_large" }],
	});
});
