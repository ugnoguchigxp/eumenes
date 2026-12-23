import { expect, test } from "bun:test";
import { setupSteward } from "./steward.fixture";
import { createFakeWorld, type FakeWorld } from "./world.fake";
import { shrinkLocalBatch } from "../repository/local-holds";

const different = {
	bounds: "same",
	period: "same",
	conditions: "same",
	left: "L1",
	right: "R1",
	relation: "different",
};

test("three quiet hours clear 60 new comparisons while all four stages and the old backlog advance", async () => {
	const scope = { principal: "p1", scopeKey: "s1" };
	let world!: FakeWorld;
	let unchecked = 20;
	const h = await setupSteward({
		restMs: 0,
		conversationOnLarm: false,
		memoryReview: { conversationIds: ["c1"], route: () => "selected" },
		localCurationConnection: () => "saved",
		checkLocalCuration: async () => ({ model: "fixture-model" }),
		localWorldRoute: () => "world-route",
		localTopics: () => ({
			conversationId: "topics",
			route: "history-route",
			backfillFrom: "2026-10-14T00:00:00.000Z",
		}),
		localReview: () => ({
			scope,
			route: "review-route",
			reviews: {
				hasUnchecked: () => unchecked > 0,
				prepare: () =>
					unchecked > 0
						? {
								scope,
								pairs: new Map(),
								pairKeys: [`pair-${unchecked}`],
								data: [],
								route: "review-route",
							}
						: null,
				adopt: () => {
					unchecked--;
					return "applied";
				},
			},
		}),
		async world({ store, conversation, kick }) {
			const made = await createFakeWorld(store, conversation, kick);
			world = made.fake;
			return made.world;
		},
	});
	try {
		h.foreground.add("setup");
		async function insert(
			start: number,
			size: number,
			material: (index: number) => number,
		) {
			const items: Parameters<
				typeof h.memory.applyCurationInTransaction
			>[1]["items"][number][] = [];
			for (let n = start; n < start + size; n++) {
				const text = String.fromCodePoint(0x6600 + material(n)) + "語";
				items.push({
					op: "remember" as const,
					kind: "preference" as const,
					key: n.toString(36).padStart(2, "0"),
					text,
					messageId: await h.say("user", text),
					quote: null,
				});
			}
			const saved = await h.store.write((db) =>
				h.memory.applyCurationInTransaction(db, {
					conversationId: "c1",
					items,
				}),
			);
			expect(saved.every((result) => result.status === "applied")).toBe(true);
		}
		await insert(0, 1000, (i) => (i < 20 ? Math.floor(i / 2) : i));
		while (h.store.read(h.review!.dirty)) await h.store.write(h.review!.sync);
		expect(h.store.read(h.review!.pending)).toHaveLength(10);
		await insert(1000, 120, (i) => 1000 + Math.floor((i - 1000) / 2));
		await h.store.write((db) =>
			shrinkLocalBatch(db, "history-route", "curate-topics", "topics", 2),
		);
		h.conversation.topics.attach({
			ready: (db) => h.memory.readyInTransaction(db),
			enabled: (id) => id === "topics",
			confirmed: (db, id) =>
				h.conversation.messageInTransaction(db, id)?.message.role === "user",
			blocked: (db, ids) => h.memory.blockedMessageIdsInTransaction(db, ids),
		});
		const events: string[] = [];
		for (let i = 0; i < 20; i++) {
			await h.say("user", `話題 ${i} を確認した`, "topics");
			events.push(await h.say("user", `資料 ${i} を受領した`, `world-${i}`));
		}
		await world.receiveAll(events);
		const delay = (answer: Record<string, unknown>) => () => {
			h.time.ms += 60_000;
			return answer;
		};
		h.inference.answer("review-memory", delay(different));
		h.inference.answer(
			"curate-world",
			delay({ claims: [], entities: [], changed: false }),
		);
		h.inference.answer(
			"review-world",
			delay({ pairs: [{ ref: "p1", classification: "different" }] }),
		);
		h.inference.answer("curate-topics", delay({ entries: [] }));
		const start = h.time.ms;
		h.foreground.clear();
		await h.kick();
		await h.drain(2400);
		const steps = [
			"review-memory",
			"curate-world",
			"curate-topics",
			"review-world",
		] as const;
		expect(
			Object.fromEntries(
				steps.map((step) => [step, h.inference.callsOf(step).length]),
			),
		).toEqual({
			"review-memory": 70,
			"curate-world": 20,
			"curate-topics": 20,
			"review-world": 20,
		});
		expect(h.time.ms - start).toBeLessThanOrEqual(3 * 3600_000);
		expect(h.store.read(h.review!.pending)).toEqual([]);
		expect(h.store.read(h.review!.list)).toHaveLength(70);
		expect(h.units().filter(({ state }) => state === "failed")).toEqual([]);
	} finally {
		await h.close();
	}
}, 120000);

test("one isolated day with 1,000 existing records, short breaks, all four stages and a new correction", async () => {
	let world!: FakeWorld;
	let unchecked = true;
	const scope = { principal: "p1", scopeKey: "s1" };
	const h = await setupSteward({
		restMs: 0,
		conversationOnLarm: false,
		memoryReview: { conversationIds: ["c1"], route: () => "assigned" },
		localWorldRoute: () => "world-route",
		localTopics: () => ({ conversationId: "topics", route: "history-route" }),
		localReview: () => ({
			scope,
			route: "review-route",
			reviews: {
				hasUnchecked: () => unchecked,
				prepare: () =>
					unchecked
						? {
								scope,
								pairs: new Map(),
								pairKeys: ["pair"],
								data: [],
								route: "review-route",
							}
						: null,
				adopt: () => {
					unchecked = false;
					return "applied";
				},
			},
		}),
		localCurationConnection: () => "saved",
		checkLocalCuration: async () => ({ model: "fixture-model" }),
		async world({ store, conversation, kick }) {
			const made = await createFakeWorld(store, conversation, kick);
			world = made.fake;
			return made.world;
		},
	});
	try {
		const start = h.time.ms;
		const items: Array<{
			op: "remember";
			kind: "preference";
			key: string;
			text: string;
			messageId: string;
			quote: null;
		}> = [];
		// Two-character keys and terms keep the expected pairs enumerable. The last
		// twelve repeat the first twelve; the remaining 976 have no candidate.
		for (let i = 0; i < 1000; i++) {
			const text = String.fromCodePoint(0x6000 + (i % 988)) + "語";
			const key = i.toString(36).padStart(2, "0");
			const messageId = await h.say("user", text);
			items.push({
				op: "remember" as const,
				kind: "preference" as const,
				text,
				key,
				messageId,
				quote: null,
			});
		}
		const results = await h.store.write((db) =>
			h.memory.applyCurationInTransaction(db, { conversationId: "c1", items }),
		);
		const saved = results.filter((it) => it.status === "applied");
		expect(saved).toHaveLength(1000);
		h.conversation.topics.attach({
			ready: (db) => h.memory.readyInTransaction(db),
			enabled: (id) => id === "topics",
			confirmed: (db, id) =>
				h.conversation.messageInTransaction(db, id)?.message.role === "user",
			blocked: (db, ids) => h.memory.blockedMessageIdsInTransaction(db, ids),
		});
		const step = "review-memory";
		const answer = different;
		const interrupted = Promise.withResolvers<typeof answer>();
		h.inference.script(step, () => interrupted.promise);
		const durations = [20, 40, 60];
		let completed = 0;
		h.inference.answer(step, () => {
			h.time.ms += 1000 * durations[completed++ % 3]!;
			return answer;
		});
		for (let n = 0; n < 24 && !h.inference.callsOf(step).length; n++) {
			await h.kick();
			await h.fireTimer();
			await h.pump();
		}
		expect(h.inference.callsOf(step)).toHaveLength(1);
		h.time.ms += 15000;
		h.foreground.add("active");
		await h.store.write(h.steward.preemptLocalCurationInTransaction);
		interrupted.resolve(answer);
		await h.pump();
		expect(h.store.read(h.review!.list)).toHaveLength(0);
		h.time.ms = start + 8 * 3600000;
		const event = await h.say("user", "会議室が使えます", "world");
		await world.receiveAll([event]);
		await h.say("user", "上半期の履歴", "topics");
		h.inference.answer("curate-world", {
			claims: [],
			entities: [],
			changed: false,
		});
		h.inference.answer("review-world", {
			pairs: [{ ref: "p1", classification: "different" }],
		});
		h.inference.answer("curate-topics", { entries: [] });
		await h.kick();
		await h.pump();
		expect(h.inference.calls).toHaveLength(1);
		h.foreground.clear();
		await h.kick();
		await h.drain(550);
		expect(
			h.inference.calls
				.filter((c) => c.step !== step)
				.map((c) => c.step)
				.sort(),
		).toEqual(["curate-topics", "curate-world", "review-world"]);
		expect(completed).toBe(12);
		expect(h.store.read(h.review!.list)).toHaveLength(12);
		expect(h.memory.list()).toHaveLength(1000);
		h.time.ms = start + 16 * 3600000;
		const corrected = "青空";
		const messageId = await h.say("user", corrected);
		const [update] = await h.store.write((db) =>
			h.memory.applyCurationInTransaction(db, {
				conversationId: "c1",
				items: [
					{
						op: "update",
						itemId: saved[0]!.id!,
						revision: 1,
						messageId,
						text: corrected,
						quote: corrected,
					},
				],
			}),
		);
		expect(update?.status).toBe("applied");
		await h.conversation.retract({ messageId: items[1]!.messageId });
		await h.memory.forget({
			conversationId: "c1",
			itemIds: [saved[2]!.id!],
			messageIds: [],
		});
		expect(h.store.read(h.review!.list)).toHaveLength(9);
		await h.seedMemory({ key: "zz", text: corrected, user: corrected });
		await h.kick();
		await h.drain(350);
		h.time.ms = start + 24 * 3600000;
		await h.kick();
		await h.drain();
		expect(h.store.read(h.review!.list)).toHaveLength(10);
		expect(h.store.read(h.review!.pending)).toHaveLength(0);
		expect(completed).toBe(13);
		expect(h.inference.captures.every((c) => c.route === "curation")).toBe(
			true,
		);
		expect(h.units().filter((row) => row.state === "failed")).toEqual([]);
	} finally {
		await h.close();
	}
}, 120000);

test("60 arrivals with four neighbors each: overload preserves the unprocessed tail across restart", async () => {
	const opts = {
		restMs: 0,
		memoryReview: { conversationIds: ["c1"], route: () => "selected" },
		localCurationConnection: () => "saved",
		checkLocalCuration: async () => ({ model: "fixture-model" }),
	};
	let h = await setupSteward(opts);
	try {
		const word = (i: number) => String.fromCodePoint(0x6000 + i) + "語";
		async function insert(from: number, count: number) {
			const items = [];
			for (let n = from; n < from + count; n++) {
				const text =
					n < 240
						? word(n)
						: Array.from({ length: 4 }, (_, j) => word((n - 240) * 4 + j)).join(
								" ",
							);
				items.push({
					op: "remember" as const,
					kind: "preference" as const,
					messageId: await h.say("user", text),
					text,
					key: n.toString(36).padStart(2, "0"),
					quote: null,
				});
			}
			const input = { conversationId: "c1", items };
			const results = await h.store.write((db) =>
				h.memory.applyCurationInTransaction(db, input),
			);
			expect(results.every((r) => r.status === "applied")).toBe(true);
		}
		await insert(0, 240);
		await h.kick();
		await h.drain();
		expect(h.inference.calls).toHaveLength(0);
		await insert(240, 60);
		const step = "review-memory",
			answer = different;
		const at = h.time.ms,
			stop = at + 3 * 3600_000;
		const generate = () => {
			h.time.ms += 60000;
			return answer;
		};
		h.inference.answer(step, generate);
		// The foreground becomes busy only after the final transaction of the idle period.
		h.store.onCommit(() => {
			if (
				h.time.ms >= stop &&
				!h.foreground.size &&
				!h.units().some((u) => u.state === "open")
			)
				h.foreground.add("busy");
		});
		await h.kick();
		await h.drain(2400);
		const completed = h.store.read(h.review!.list);
		const waiting = h.store.read(h.review!.pending).map((p) => p.key);
		expect(completed).toHaveLength(h.inference.callsOf(step).length);
		expect(completed).toHaveLength(180);
		expect(waiting).toHaveLength(60);
		expect(new Set([...waiting, ...completed.map((r) => r.key)]).size).toBe(
			240,
		);
		const dir = h.dir,
			startMs = h.time.ms;
		await h.close(true);
		h = await setupSteward({ ...opts, dir, startMs });
		expect(h.store.read(h.review!.pending).map((p) => p.key)).toEqual(waiting);
		h.inference.answer(step, generate);
		await h.kick();
		await h.drain(2400);
		expect(h.inference.callsOf(step)).toHaveLength(waiting.length);
		expect(h.store.read(h.review!.list)).toHaveLength(240);
		expect(h.store.read(h.review!.pending)).toHaveLength(0);
	} finally {
		await h.close();
	}
}, 120000);
