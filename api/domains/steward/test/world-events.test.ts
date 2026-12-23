import { afterEach, expect, spyOn, test } from "bun:test";
import { instructions as worldInstructions } from "../service/prompts/curate-world";
import { curateWorldSchema } from "../service/schemas";
import { setupSteward, type StewardHarness } from "./steward.fixture";
import { createFakeWorld, type FakeWorld } from "./world.fake";
import type { StewardWorldCuration } from "../service/types";
import { JOB_DEADLINE_MS } from "../contracts";

const harnesses: StewardHarness[] = [];
afterEach(async () => {
	for (const h of harnesses.splice(0)) await h.close();
});
async function setup(localWorldRoute?: () => string | null) {
	let fake!: FakeWorld;
	let curation!: StewardWorldCuration;
	const h = await setupSteward({
		goals: true,
		...(localWorldRoute ? { localWorldRoute } : {}),
		async world({ store, conversation, kick }) {
			const made = await createFakeWorld(store, conversation, kick);
			fake = made.fake;
			curation = made.world.curation;
			return made.world;
		},
	});
	harnesses.push(h);
	return { h, fake, curation };
}
const claim = {
	op: "assert",
	ref: null,
	subject: "w1",
	predicate: "available",
	value: { type: "boolean", text: null, flag: true, number: null, unit: null },
	relation: null,
	evidence: "e1",
	origin: "user_report",
	validFrom: null,
	validUntil: null,
};
const answerWith = (claims: unknown[]) => ({
	entities: [],
	claims,
	changed: claims.length > 0,
});
const worldUnits = (h: StewardHarness) =>
	h.units().filter((u) => u.step === "curate-world");

test("a full kick reads World events only for the pending conversations, while a single kick checks again", async () => {
	const { h, fake, curation } = await setup();
	await h.exchange("待機", "了解", { conversationId: "other" });
	const recent = await h.exchange("新着", "確認", { conversationId: "recent" });
	await fake.receive(recent.inputMessageId);
	const reads = spyOn(curation, "pendingEventsInTransaction");
	await h.kick();
	expect(reads.mock.calls.map((args) => args[3])).toEqual(["recent"]);
	await h.kick("other");
	expect(reads.mock.calls.map((args) => args[3])).toEqual(["recent", "other"]);
	reads.mockRestore();
});

test("a burst of events in a conversation that is still active cannot hide another World backlog", async () => {
	const { h, fake } = await setup(() => "local-route");
	const rested = await h.say("user", "先に処理できる", "rested");
	h.time.ms += 20_000;
	const recent = [];
	for (let i = 0; i < 200; i++)
		recent.push(await h.say("user", `最近の発言 ${i}`, "recent"));
	await fake.receiveAll([...recent, rested]);
	h.inference.script("curate-world", answerWith([claim]));
	await h.kick();
	await h.pump();
	expect(worldUnits(h)).toMatchObject([
		{ conversationId: "rested", state: "applied" },
	]);
});

test.each(["larm_control_409", "larm_inference_500", "gateway_timeout"])(
	"local World retains its input when LARM repeatedly returns %s",
	async (code) => {
		const { h, fake } = await setup(() => "local-route");
		const message = await h.say("user", "記録はまだ処理していない");
		await fake.receiveAll([message]);
		h.inference.script(
			"curate-world",
			...Array.from({ length: 4 }, () => new Error(code)),
		);
		for (
			let i = 0;
			i < 15 && h.inference.callsOf("curate-world").length < 4;
			i++
		) {
			await h.fireTimer();
			await h.pump();
		}
		expect(h.inference.callsOf("curate-world")).toHaveLength(4);
		expect(fake.events().map((event) => event.state)).toEqual(["received"]);
		expect(worldUnits(h).every((unit) => unit.attempt === 0)).toBe(true);
	},
);

test("local World yields to a different conversation and explicit requests, without adopting late results", async () => {
	const { h, fake } = await setup(() => "local-route");
	const ex = await exchangeWithEvents(h, fake);
	await ex.receive();
	await h.pump();
	for (let i = 0; i < 4; i++) {
		const late = Promise.withResolvers<Record<string, unknown>>();
		h.inference.script("curate-world", () => late.promise);
		for (
			let n = 0;
			n < 6 && h.inference.callsOf("curate-world").length <= i;
			n++
		) {
			await h.fireTimer();
			await h.pump();
		}
		expect(h.inference.callsOf("curate-world")).toHaveLength(i + 1);
		h.foreground.add("other");
		await h.store.write(h.steward.preemptLocalCurationInTransaction);
		expect(worldUnits(h).filter((u) => u.state === "open")).toHaveLength(0);
		if (i === 0) {
			h.inference.script("curate-memory", {
				resolve: [
					{
						request: "r1",
						action: "remember",
						refs: [],
						alsoIn: [],
						kind: "personal_fact",
						key: "setting",
						text: "この設定を使用する",
					},
				],
			});
			await h.run({
				user: "この設定を覚えて",
				end: "completed",
				conversationId: "request",
				requests: [{ kind: "remember", what: "設定" }],
			});
			await h.pump();
			expect(
				h.steward.decisions("request").some((d) => d.step === "curate-memory"),
			).toBe(true);
			expect(
				h.memory.list().some((item) => item.text === "この設定を使用する"),
			).toBe(true);
		}
		await h.fireTimer();
		await h.pump();
		expect(h.inference.callsOf("curate-world")).toHaveLength(i + 1);
		late.resolve(answerWith([claim]));
		await h.pump();
		expect(fake.events().map((e) => e.state)).toEqual(["received", "received"]);
		h.foreground.delete("other");
	}
	h.inference.script("curate-world", answerWith([claim]));
	for (let n = 0; n < 6 && fake.events()[0]?.state === "received"; n++) {
		await h.fireTimer();
		await h.pump();
	}
	expect(fake.events().map((e) => e.state)).toEqual(["applied", "applied"]);
	expect(fake.callsOf("settle")).toHaveLength(1);
	expect(worldUnits(h).every((u) => u.attempt === 0)).toBe(true);
});

test("ten conversations share one local World job; a timeout defers the input and gives other conversations a turn", async () => {
	const { h, fake } = await setup(() => "local-route");
	for (let i = 0; i < 10; i++) {
		const ex = await h.settledExchange("設定を記録した", "了解", `rest-${i}`);
		await fake.receiveAll([ex.inputMessageId, ex.answerMessageId!]);
	}
	const late = Promise.withResolvers<Record<string, unknown> | Error>();
	h.inference.script("curate-world", () => late.promise);
	await h.fireTimer();
	await h.fireTimer();
	await h.pump();
	const open = worldUnits(h).filter((u) => u.state === "open");
	expect(open).toHaveLength(1);
	expect(h.inference.captures.at(-1)?.route).toBe("curation");
	const job = h.store.read((db) =>
		h.queue.openJobForResourceInTransaction(db, "inference.curation"),
	);
	expect(job && h.queue.get(job)?.state).toBe("running");
	for (let n = 0; n < 4; n++) await h.fireTimer();
	expect(worldUnits(h)).toHaveLength(1);
	h.inference.script(
		"curate-world",
		...Array.from({ length: 9 }, () => answerWith([claim])),
	);
	late.resolve(new Error("local_timeout"));
	await h.pump();
	for (let n = 0; n < 25 && fake.callsOf("settle").length < 9; n++) {
		await h.fireTimer();
		await h.pump();
	}
	expect(fake.callsOf("settle").length).toBeGreaterThanOrEqual(8);
	expect(worldUnits(h).every((u) => u.attempt === 0)).toBe(true);
});

test("the three stages share the connection check and make progress one at a time after capacity returns", async () => {
	let fake!: FakeWorld;
	let pendingReview = true;
	let online = false;
	let checks = 0;
	const scope = { principal: "p1", scopeKey: "s1" };
	const h = await setupSteward({
		localWorldRoute: () => "world-route",
		localTopics: () => ({ conversationId: "c1", route: "history-route" }),
		localReview: () => ({
			scope,
			route: "review-route",
			reviews: {
				hasUnchecked: () => pendingReview,
				prepare: () =>
					pendingReview
						? {
								scope,
								pairs: new Map(),
								pairKeys: ["fixture-pair"],
								data: [],
								route: "fixture-route",
							}
						: null,
				adopt: () => {
					pendingReview = false;
					return "applied";
				},
			},
		}),
		localCurationConnection: () => "fixture-connection",
		async checkLocalCuration() {
			checks++;
			if (!online) throw new Error("larm_control_503");
			return { model: "fixture-model" };
		},
		async world({ store, conversation, kick }) {
			const made = await createFakeWorld(store, conversation, kick);
			fake = made.fake;
			return made.world;
		},
	});
	harnesses.push(h);
	h.conversation.topics.attach({
		ready: (db) => h.memory.readyInTransaction(db),
		enabled: (id) => id === "c1",
		confirmed: (db, id) =>
			h.conversation.messageInTransaction(db, id)?.message.role === "user",
		blocked: (db, ids) => h.memory.blockedMessageIdsInTransaction(db, ids),
	});
	await h.kick();
	const event = await h.say("user", "この決定を記録する");
	await fake.receiveAll([event]);
	await h.fireTimer();
	await h.pump();
	expect(checks).toBe(1);
	expect(h.units()).toEqual([]);
	expect(fake.events().map((source) => source.state)).toEqual(["received"]);
	online = true;
	const capacity = Promise.withResolvers<Error>();
	h.inference.script(
		"curate-world",
		() => capacity.promise,
		answerWith([claim]),
	);
	h.inference.script("curate-topics", { entries: [] });
	h.inference.script("review-world", {
		pairs: [{ ref: "p1", classification: "different" }],
	});
	for (let n = 0; n < 4 && !h.inference.callsOf("curate-world").length; n++) {
		await h.fireTimer();
		await h.pump();
	}
	expect(h.units().filter((unit) => unit.state === "open")).toHaveLength(1);
	expect(h.inference.captures.map((capture) => capture.route)).toEqual([
		"curation",
	]);
	capacity.resolve(new Error("larm_capacity_busy"));
	await h.pump();
	expect(h.steward.localCurationStatus()).toMatchObject({
		reason: "capacity_unavailable",
		active: false,
		uncheckedReview: true,
	});
	expect(fake.events().map((source) => source.state)).toEqual(["received"]);
	for (let n = 0; n < 12 && h.inference.captures.length < 4; n++) {
		await h.fireTimer();
		await h.pump();
		expect(
			h.units().filter((unit) => unit.state === "open").length,
		).toBeLessThanOrEqual(1);
	}
	expect(h.inference.captures.map((capture) => capture.route)).toEqual(
		Array(4).fill("curation"),
	);
	expect(h.units().map((unit) => unit.step)).toEqual([
		"curate-world",
		"curate-topics",
		"review-world",
		"curate-world",
	]);
	expect(fake.events().map((source) => source.state)).toEqual(["applied"]);
	expect(h.units().every((unit) => unit.attempt === 0)).toBe(true);
});

test("queued expiry and five generated timeouts leave the same input pending", async () => {
	const { h, fake } = await setup(() => "local-route");
	const ex = await h.settledExchange("音声サービスは使える", "了解");
	await fake.receiveAll([ex.inputMessageId, ex.answerMessageId!]);
	await h.fireTimer();
	await h.fireTimer();
	expect(worldUnits(h).filter((unit) => unit.state === "open")).toHaveLength(1);
	h.time.ms += JOB_DEADLINE_MS + 1;
	await h.pump();
	expect(h.inference.callsOf("curate-world")).toHaveLength(0);
	expect(h.steward.decisions("c1")[0]?.errorCode).toBe("deadline_exceeded");
	h.inference.script(
		"curate-world",
		...Array.from({ length: 5 }, () => new Error("local_timeout")),
	);
	for (
		let n = 0;
		n < 15 && h.inference.callsOf("curate-world").length < 5;
		n++
	) {
		await h.fireTimer();
		await h.pump();
	}
	expect(h.inference.callsOf("curate-world")).toHaveLength(5);
	expect(
		h.steward.decisions("c1").filter((d) => d.errorCode === "local_timeout"),
	).toHaveLength(5);
	expect(fake.events().map((event) => event.state)).toEqual([
		"received",
		"received",
	]);
	expect(worldUnits(h).every((unit) => unit.attempt === 0)).toBe(true);
});

async function exchangeWithEvents(
	h: StewardHarness,
	fake: FakeWorld,
	say = ["音声サービスは9月から使える", "了解しました"],
) {
	const ex = await h.run({ user: say[0]!, answer: say[1]!, end: "completed" });
	return {
		...ex,
		receive: () => fake.receiveAll([ex.inputMessageId, ex.answerMessageId!]),
	};
}

test("the events of one exchange become one world_events unit; settle, unit and decision are one result", async () => {
	const { h, fake } = await setup();
	h.inference.script("curate-world", answerWith([claim]));
	const ex = await exchangeWithEvents(h, fake);
	await h.drain();
	// The feed is later than the run: nothing was waiting for the World.
	expect(worldUnits(h)).toEqual([]);
	await ex.receive();
	await h.drain();

	const units = worldUnits(h);
	expect(units).toHaveLength(1);
	expect(units[0]).toMatchObject({
		kind: "world_events",
		slot: "world",
		state: "applied",
	});
	expect(JSON.parse(units[0]!.targets).events).toHaveLength(2);
	expect(fake.events().map((e) => e.state)).toEqual(["applied", "applied"]);
	// The model saw the window's utterances only, and its claim reached World in World's typed value.
	const call = h.inference.callsOf("curate-world")[0]!;
	expect(call.messages.map((message) => message.role)).toEqual([
		"system",
		"user",
	]);
	expect(call.messages[0]?.content).toBe(worldInstructions);
	expect(worldInstructions).toStartWith("World整理。utterancesの発言を読み");
	expect(worldInstructions).not.toContain("OUTPUT_SCHEMA=");
	expect(call.schema).toEqual(curateWorldSchema);
	expect(h.inference.captures.some((capture) => capture.structuredOutput)).toBe(
		true,
	);
	expect((call.data.utterances as unknown[]).length).toBe(2);
	expect(JSON.stringify(fake.callsOf("settle")[0]!.detail)).toContain(
		'"value":{"type":"boolean","value":true}',
	);
	// The steward's own record: one decision, standing on the window's messages and the claim.
	const decision = h.steward
		.decisions("c1")
		.find((d) => d.step === "curate-world")!;
	expect(decision.errorCode).toBeNull();
	expect(decision.results).toMatchObject([
		{ status: "applied", claimId: "claim-1" },
	]);
	expect(
		h.store.read((db) =>
			db
				.query(
					"SELECT ref_type FROM steward_decision_ref WHERE decision_id = ? ORDER BY ref_type, ref_id",
				)
				.all(decision.id),
		),
	).toEqual([
		{ ref_type: "claim" },
		{ ref_type: "message" },
		{ ref_type: "message" },
	]);
	// A cloud-capable route, like every step of the steward.
	expect(h.inference.captures.every((c) => c.route === "conversation")).toBe(
		true,
	);
});

test("World is edited only while the user leaves the conversation: the interval the user chose must pass after their last words", async () => {
	const { h, fake } = await setup();
	h.inference.script("curate-world", answerWith([claim]));
	const ex = await exchangeWithEvents(h, fake);
	await ex.receive();
	// The clock does not move: World waits for the conversation to rest, and the timer is the interval running out.
	await h.pump(16);
	expect(worldUnits(h)).toEqual([]);
	expect(h.timerTimes()).toEqual([h.time.ms + 10_000]);
	// The user has left the conversation for the interval: the timer kicks, and World is edited.
	await h.fireTimer();
	await h.pump(16);
	expect(worldUnits(h).map((u) => u.state)).toEqual(["applied"]);
	expect(fake.events().map((e) => e.state)).toEqual(["applied", "applied"]);
});

test("an event whose run is still going waits; no unit is made and no model is asked", async () => {
	const { h, fake } = await setup();
	h.inference.script("curate-world", answerWith([claim]));
	const ex = await exchangeWithEvents(h, fake);
	h.runStates[ex.runId] = "active";
	await ex.receive();
	await h.drain();
	expect(worldUnits(h)).toEqual([]);
	expect(h.inference.callsOf("curate-world")).toHaveLength(0);
	// The run ends: its end kicks the steward and the window is curated.
	h.runStates[ex.runId] = "completed";
	await h.kick();
	await h.drain();
	expect(worldUnits(h).map((u) => u.state)).toEqual(["applied"]);
});

test("a cancelled run's message and an ordinary exchange are both curated", async () => {
	const { h, fake } = await setup();
	h.inference.script("curate-world", answerWith([]), answerWith([]));
	// A cancelled run registers no exchange.
	const cancelled = await h.run({ user: "取り消した発言", end: "cancelled" });
	await fake.receive(cancelled.inputMessageId);
	await h.drain();
	expect(worldUnits(h).map((u) => u.state)).toEqual(["applied"]);
	const second = await h.run({
		user: "普通の往復",
		answer: "了解",
		end: "completed",
	});
	await fake.receive(second.inputMessageId);
	await h.drain();
	expect(worldUnits(h).map((u) => u.state)).toEqual(["applied", "applied"]);
	expect(fake.callsOf("settleEmpty")).toHaveLength(0);
});

test("prepare that is not ready closes the unit and the timer tries again; events World finalized are done", async () => {
	const { h, fake } = await setup();
	h.inference.script("curate-world", answerWith([]));
	const ex = await exchangeWithEvents(h, fake);
	await h.drain();
	let first = true;
	fake.onPrepare = () => {
		if (!first) return undefined;
		first = false;
		return { status: "not_ready", reason: "world_unavailable", finalized: [] };
	};
	await ex.receive();
	await h.fireTimer();
	await h.pump();
	expect(worldUnits(h).map((u) => u.state)).toEqual(["stale"]);
	expect(h.inference.callsOf("curate-world")).toHaveLength(0);
	// Nothing is enqueued for later: the wake timer carries the wait.
	expect(h.futureJobs()).toEqual([]);
	expect(h.timerTimes().length).toBeGreaterThan(0);
	await h.drain();
	expect(worldUnits(h).map((u) => u.state)).toEqual(["stale", "applied"]);
});

test("a window held three times is given up and the events after it go on", async () => {
	const { h, fake } = await setup();
	h.inference.script(
		"curate-world",
		answerWith([]),
		answerWith([]),
		answerWith([]),
		answerWith([]),
	);
	const first = await exchangeWithEvents(h, fake);
	await h.drain();
	let holds = 0;
	fake.onSettle = (db, prepared) => {
		const ids = prepared.host.events.map((e) => e.eventId);
		if (!ids.some((id) => id.includes(first.inputMessageId))) return undefined;
		holds++;
		// World holds the window until the entities change: out of the pending list.
		for (const id of ids)
			db.query("UPDATE fake_world_event SET held = 0 WHERE event_id = ?").run(
				id,
			);
		return {
			status: "held",
			reasonCodes: ["SUBJECT_UNRESOLVED"],
			elements: [],
		};
	};
	await first.receive();
	await h.drain();
	expect(holds).toBe(3);
	expect(fake.callsOf("giveUp")).toHaveLength(1);
	expect(fake.events().map((e) => [e.state, e.reason])).toEqual([
		["rejected", "STEWARD_GAVE_UP"],
		["rejected", "STEWARD_GAVE_UP"],
	]);
	// The later exchange is not held back by it.
	const later = await exchangeWithEvents(h, fake, ["次の話", "うん"]);
	await h.drain();
	await later.receive();
	await h.drain();
	expect(
		fake
			.events()
			.slice(2)
			.map((e) => e.state),
	).toEqual(["applied", "applied"]);
});

test("a World forget since prepare voids the answer; a memory forget does too (stale, nothing applied)", async () => {
	const { h, fake } = await setup();
	h.inference.script(
		"curate-world",
		() => {
			fake.bumpEpoch();
			return answerWith([claim]);
		},
		answerWith([]),
	);
	const ex = await exchangeWithEvents(h, fake);
	await h.drain();
	await ex.receive();
	await h.drain();
	expect(worldUnits(h).map((u) => u.state)).toEqual(["stale", "applied"]);
	// The first answer never reached World's settle.
	expect(fake.callsOf("settle")).toHaveLength(1);
	const stale = h.steward
		.decisions("c1")
		.find((d) => d.errorCode === "world_forget_epoch_changed")!;
	expect(stale).toMatchObject({ step: "curate-world", output: null });
	// What the stale unit had registered was given back.
	expect(fake.callsOf("release").length).toBeGreaterThan(0);
});

test("a settle that fails half way leaves nothing: events stay pending, the unit fails, the dependents are released", async () => {
	const { h, fake } = await setup();
	h.inference.script(
		"curate-world",
		answerWith([claim]),
		answerWith([claim]),
		answerWith([claim]),
	);
	const ex = await exchangeWithEvents(h, fake);
	await h.drain();
	fake.onSettle = (db, prepared) => {
		// World wrote (the events are settled) and then something failed.
		for (const e of prepared.host.events)
			db.query(
				"UPDATE fake_world_event SET state = 'applied' WHERE event_id = ?",
			).run(e.eventId);
		throw new Error("world_write_failed");
	};
	await ex.receive();
	await h.drain();
	// Three tries, each rolled back whole; then the events are given up and the queue is free again.
	expect(worldUnits(h).map((u) => u.state)).toEqual([
		"failed",
		"failed",
		"failed",
	]);
	expect(fake.callsOf("giveUp")).toHaveLength(1);
	expect(fake.events().map((e) => e.state)).toEqual(["rejected", "rejected"]);
	const failed = h.steward
		.decisions("c1")
		.filter((d) => d.step === "curate-world");
	expect(
		failed.every((d) => d.errorCode === "apply_failed" && d.output === null),
	).toBe(true);
	expect(failed).toHaveLength(3);
});

test("an unusable answer counts against the events; after a restart the startup kick makes units for pending events", async () => {
	const { h, fake } = await setup();
	h.inference.script("curate-world", "not json", answerWith([]));
	const ex = await exchangeWithEvents(h, fake);
	await h.drain();
	await ex.receive();
	await h.drain();
	expect(worldUnits(h).map((u) => [u.state, u.attempt])).toEqual([
		["failed", 0],
		["applied", 1],
	]);
	// A conversation the steward never worked for: only the World has pending events (the notice was lost).
	const lonely = await h.say("user", "世界の話", "c9", "run-lonely");
	await h.store.write((db) => {
		db.query(
			`INSERT INTO fake_world_event (event_id, message_id, revision, digest, speaker, conversation_id, seq, state)
			 SELECT 'ev-lonely', ?, '1', 'd', 'user', 'c9', 99, 'received'`,
		).run(lonely);
	});
	h.inference.script("curate-world", answerWith([]));
	await h.kick();
	await h.drain();
	expect(
		h
			.units()
			.filter((u) => u.conversationId === "c9" && u.step === "curate-world"),
	).toHaveLength(1);
});

const releasedIds = (fake: FakeWorld) =>
	fake.callsOf("release").flatMap((c) => c.detail as string[]);

test("a world_events unit cancelled in the queue gives back what World registered for it", async () => {
	const { h, fake } = await setup();
	const ex = await exchangeWithEvents(h, fake);
	await h.drain();
	await ex.receive();
	await h.fireTimer();
	const [unit] = worldUnits(h);
	expect(unit).toMatchObject({ kind: "world_events", state: "open" });
	const job = h.store.read(
		(db) =>
			db
				.query(
					"SELECT id FROM queue_jobs WHERE json_extract(payload_json,'$.unitId') = ?",
				)
				.get(unit!.id) as { id: string },
	);
	await h.queue.cancel(job.id);
	expect(worldUnits(h)[0]!.state).toBe("stale");
	const events = JSON.parse(unit!.targets).events as string[];
	expect([...releasedIds(fake)].sort()).toEqual([...events].sort());
	expect(fake.events().every((e) => e.registered === 0)).toBe(true);
});

test("a retried world_events unit gives back its registration before the next try", async () => {
	const { h, fake } = await setup();
	h.inference.script(
		"curate-world",
		new Error("network_unavailable"),
		answerWith([claim]),
	);
	const ex = await exchangeWithEvents(h, fake);
	await h.drain();
	await ex.receive();
	await h.drain();
	expect(worldUnits(h).map((u) => u.state)).toEqual(["applied"]);
	expect(h.inference.callsOf("curate-world")).toHaveLength(2);
	// Two prepares, and the first one was given back at the retry.
	expect(fake.callsOf("prepare")).toHaveLength(2);
	expect(releasedIds(fake)).toHaveLength(2);
	expect(fake.events().map((e) => e.state)).toEqual(["applied", "applied"]);
});

test("an oversized World window stays received while the next window is applied", async () => {
	const { h, fake } = await setup(() => "local-route");
	const first = await h.say("user", "保留する発言");
	const later = await h.say("user", "後続の発言");
	h.inference.script(
		"curate-world",
		new Error("context_budget_exceeded"),
		answerWith([]),
	);
	await fake.receiveAll([first, later]);
	for (let i = 0; i < 8; i++) {
		await h.fireTimer();
		await h.pump();
	}
	expect(fake.events().map((event) => event.state)).toEqual([
		"received",
		"applied",
	]);
	expect(worldUnits(h).map((unit) => unit.state)).toEqual([
		"failed",
		"applied",
	]);
	expect(h.inference.callsOf("curate-world")).toHaveLength(2);
	expect(h.steward.localCurationStatus().holds).toMatchObject([
		{ step: "curate-world", count: 1, reason: "context_budget_exceeded" },
	]);
});

test("an invalid review batch isolates the failing pair, applies later pairs and becomes idle without writer wakes", async () => {
	const scope = { principal: "p1", scopeKey: "s1" };
	const pending = new Set(["first", "second", "third"]);
	let writes = 0;
	const h = await setupSteward({
		localReview: () => ({
			scope,
			route: "review-route",
			reviews: {
				hasUnchecked: (_db, _scope, options) =>
					[...pending].some((key) => !options?.skipPairs?.has(key)),
				prepare: (_db, _scope, options) => {
					const pairKeys = [...pending]
						.filter((key) => !options?.skipPairs?.has(key))
						.slice(0, options?.maxPairs ?? 6);
					return pairKeys.length
						? {
								scope,
								pairKeys,
								route: "review-route",
								pairs: new Map(
									pairKeys.map((_key, index) => [
										`p${index + 1}`,
										undefined as never,
									]),
								),
								data: [],
							}
						: null;
				},
				adopt: (_db, input) => {
					for (const key of input.pairKeys) pending.delete(key);
					return "applied";
				},
			},
		}),
	});
	harnesses.push(h);
	h.inference.script(
		"review-world",
		{},
		{},
		{},
		{},
		{ pairs: [{ ref: "p1", classification: "different" }] },
		{ pairs: [{ ref: "p1", classification: "different" }] },
	);
	await h.kick();
	for (let i = 0; i < 12 && pending.size > 1; i++) {
		await h.fireTimer();
		await h.pump();
	}
	expect([...pending]).toEqual(["first"]);
	expect(h.inference.callsOf("review-world")).toHaveLength(6);
	expect(h.steward.localCurationStatus()).toMatchObject({
		uncheckedReview: false,
		holds: [{ step: "review-world", count: 1, reason: "invalid_output" }],
	});
	const stop = h.store.onTransaction!({
		begin: () => {
			writes++;
		},
		savepoint() {},
		release() {},
		rollbackTo() {},
		commit() {},
		rollback() {},
	});
	try {
		await h.store.write((db) =>
			db.exec("CREATE TABLE unrelated_fixture_write (n INTEGER)"),
		);
		writes = 0;
		for (let i = 0; i < 4; i++) await h.fireTimer();
		expect(writes).toBe(0);
		expect(h.units().filter((u) => u.step === "review-world")).toHaveLength(6);
	} finally {
		stop();
	}
});

test("an idle extraction reports no work, and prepare rearms when the conversation stops resting", async () => {
	let fake!: FakeWorld;
	let checks = 0;
	const h = await setupSteward({
		localWorldRoute: () => "local-route",
		localCurationConnection: () => "fixture-connection",
		async checkLocalCuration() {
			checks++;
			return { model: "fixture-model" };
		},
		async world({ store, conversation, kick }) {
			const fixture = await createFakeWorld(store, conversation, kick);
			fake = fixture.fake;
			return fixture.world;
		},
	});
	harnesses.push(h);
	await h.kick();
	expect(h.steward.localCurationStatus().reason).toBe("idle");
	expect(checks).toBe(0);
	const first = await h.say("user", "後で整理する発言");
	await fake.receiveAll([first]);
	await h.kick();
	for (let i = 0; i < 6 && worldUnits(h).length === 0; i++) await h.fireTimer();
	expect(worldUnits(h)[0]?.state).toBe("open");
	await h.say("user", "休止の期限を延ばす発言");
	await h.pump();
	expect(worldUnits(h)[0]?.state).toBe("stale");
	expect(h.inference.callsOf("curate-world")).toHaveLength(0);
	h.inference.script("curate-world", answerWith([]));
	for (
		let i = 0;
		i < 6 && h.inference.callsOf("curate-world").length === 0;
		i++
	) {
		await h.fireTimer();
		await h.pump();
	}
	expect(h.inference.callsOf("curate-world")).toHaveLength(1);
	expect(fake.events()[0]?.state).toBe("applied");
});
