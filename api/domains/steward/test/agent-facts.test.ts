import { expect, test } from "bun:test";
import sharp from "sharp";
import { setupSteward } from "./steward.fixture";

test("a teaching is bound to a user, picture and person; isolated from user preferences and assistant suggestions", async () => {
	const h = await setupSteward();
	try {
		const { conversation: c, store } = h;
		async function upload(background: string, conversationId = "c1") {
			const png = await sharp({
				create: { width: 2, height: 2, channels: 3, background },
			})
				.png()
				.toBuffer();
			return c.uploadAttachment(
				conversationId,
				crypto.randomUUID(),
				new File([png], "same.png", { type: "image/png" }),
			);
		}
		const attachments = [await upload("red"), await upload("blue")];
		const user = "2枚目の左があなた。右は別人。私はコートが好き。",
			agent = "今はニットが好きです。",
			runId = "fixture-image";
		const claim = {
			image: "e1.i2",
			person: "左",
			evidence: "e1",
			quote: "2枚目の左があなた",
			negated: false,
		};
		const remember = (quote: string, evidence: string) => ({
			key: "pref." + evidence,
			kind: "preference",
			text: quote,
			quote,
			evidence,
			validFrom: null,
			validUntil: null,
			negated: false,
		});
		h.inference.script("curate-memory", {
			update: [],
			resolve: [],
			remember: [remember("私はコートが好き", "e1"), remember(agent, "e2")],
			agentFacts: [
				claim,
				{ ...claim, person: "右", quote: "右は別人", negated: true },
				{ ...claim, person: "後ろ", image: "e1.i3" },
				{ ...claim, person: "中央", quote: "見当たらない" },
				{ ...claim, evidence: "e2", person: "手前", quote: agent },
			],
		});
		await c.append({
			id: "fixture-user",
			role: "user",
			text: user,
			conversationId: "c1",
			runId,
			createdAt: new Date(h.time.ms).toISOString(),
			attachments,
		});
		const a = await h.say("assistant", agent, "c1", runId);
		await store.write((db) => {
			h.recordSaid(db, "c1", "fixture-user", a, { user, agent });
			h.steward.runEndedInTransaction(db, {
				runId,
				conversationId: "c1",
				state: "completed",
			});
		});
		await h.drain();
		const data = h.inference.callsOf("curate-memory")[0]!.data;
		expect(JSON.stringify(data)).toContain("e1.i2");
		expect(data.agent).not.toHaveProperty("observations");
		expect(JSON.stringify(data)).not.toContain(attachments[0]!.id);
		expect(h.memory.list().map((x) => x.text)).toEqual(["私はコートが好き"]);
		const facts = h.memory.agentFacts;
		const view = () =>
			store.read((db) => facts.view(db, "c1", { "": "fixture-user" }));
		const v = view();
		expect(v.facts.map((f) => f.description).sort()).toEqual(
			["右はあなたではない", "左はあなたを描いた姿"].sort(),
		);
		expect(v.facts.every((f) => f.picture === attachments[1]!.digest)).toBe(
			true,
		);
		expect(
			store.read((db) => facts.view(db, "c2", { "": "fixture-user" })).facts,
		).toHaveLength(0);
		const reshare = await upload("blue", "c2");
		await c.append({
			id: "reshared",
			role: "user",
			text: "誰でしょう",
			conversationId: "c2",
			runId: "again",
			createdAt: new Date(h.time.ms).toISOString(),
			attachments: [reshare],
		});
		const shared = () =>
			store.read((db) => facts.view(db, "c2", { "": "reshared" }));
		expect(reshare.id).not.toBe(attachments[1]!.id);
		expect(shared().facts).toEqual(v.facts);
		const correction = await h.say("user", "左も別人です", "c1");
		const left = v.facts.find((f) => f.person === "左")!;
		const extra = store.read((db) => facts.view(db, "c1", {}, { all: true }));
		expect(store.read((db) => facts.current(db, extra))).toBe(true);
		await store.write((db) =>
			facts.save(
				db,
				{ ...facts.view(db, "c1", {}), facts: extra.facts },
				correction,
				{ agentRef: left.ref, quote: "左も別人です", negated: true },
				"correct",
			),
		);
		expect(store.read((db) => facts.current(db, v))).toBe(false);
		expect(view().facts.every((f) => f.description.endsWith("ではない"))).toBe(
			true,
		);
		const latest = view();
		await store.write((db) => facts.forget(db, latest, left.ref));
		const remaining = store.read((db) =>
			facts.view(db, "c1", {}, { all: true }),
		).facts;
		expect(remaining.map((f) => f.person)).toEqual(["右"]);
		expect(shared().facts).toEqual(remaining);
		expect(h.memory.list().map((x) => x.text)).toEqual(["私はコートが好き"]);
	} finally {
		await h.close();
	}
});

test("curation links adopted visual observations to their own images without exposing attachment ids", async () => {
	const h = await setupSteward();
	try {
		const { conversation: c } = h;
		const png = await sharp({
			create: { width: 2, height: 2, channels: 3, background: "purple" },
		})
			.png()
			.toBuffer();
		const image = await c.uploadAttachment(
			"c1",
			crypto.randomUUID(),
			new File([png], "figure.png", { type: "image/png" }),
		);
		const user = "この鳥もあなたの姿だよ",
			traits = "くちばしの先に丸い星",
			agent = traits + "が目印ですね。",
			runId = "image-observation",
			at = new Date(h.time.ms).toISOString();
		await c.append({
			id: "bird",
			role: "user",
			text: user,
			conversationId: "c1",
			runId,
			createdAt: at,
			attachments: [image],
		});
		const answer = await h.say("assistant", agent, "c1", runId);
		h.inference.script("curate-memory", {
			update: [],
			resolve: [],
			remember: [],
			agentFacts: [
				{
					evidence: "e1",
					quote: user,
					form: "鳥",
					person: "全体",
					image: "e1.i1",
					traits,
					negated: false,
				},
			],
		});
		await h.store.write((db) => {
			c.input.appendUtteranceInTransaction(db, {
				conversationId: "c1",
				speaker: "agent",
				text: agent,
				messageId: answer,
				at,
			});
			c.recordImageAnswerInTransaction(
				db,
				answer,
				{
					requestId: "req",
					attemptId: "try",
					inputs: [{ messageId: "bird", attachmentIds: [image.id] }],
				},
				at,
			);
			h.recordSaid(db, "c1", "bird", answer, { user, agent });
			h.steward.runEndedInTransaction(db, {
				runId,
				conversationId: "c1",
				state: "completed",
			});
		});
		await h.drain();
		const data = h.inference.callsOf("curate-memory")[0]!.data;
		expect(data.agent).toMatchObject({
			observations: [{ event: "e2", images: ["e1.i1"] }],
		});
		expect(JSON.stringify(data)).not.toContain(image.id);
		const saved = h.store.read(
			(db) => h.memory.agentFacts.view(db, "c2", {}).facts,
		);
		expect(saved).toHaveLength(1);
		expect(saved[0]).toMatchObject({
			form: "鳥",
			traits,
			picture: image.digest,
		});
		expect(h.memory.list()).toEqual([]);
	} finally {
		await h.close();
	}
});

test("curation keeps grounded clues, forms and names independent without looking at old pixels", async () => {
	const h = await setupSteward();
	try {
		const form = "月の舟",
			traits = "舳先に三つの窓",
			variant = "夕暮れの水面",
			alias = "ユラ";
		const user =
			"この絵の" +
			form +
			"があなた。" +
			traits +
			"、今日は" +
			variant +
			"。愛称は" +
			alias +
			"。もう一つは白い雲で目印は星形の目。";
		const image = await h.conversation.uploadAttachment(
			"c1",
			crypto.randomUUID(),
			new File(
				[
					await sharp({
						create: { width: 2, height: 2, channels: 3, background: "green" },
					})
						.png()
						.toBuffer(),
				],
				"moon.png",
				{ type: "image/png" },
			),
		);
		const runId = "forms-curate";
		const claim = { evidence: "e1", quote: user, negated: false };
		h.inference.script("curate-memory", {
			update: [],
			resolve: [],
			remember: [],
			agentFacts: [
				{
					...claim,
					form,
					traits,
					variant,
					alias,
					image: "e1.i1",
					person: "全体",
				},
				{ ...claim, form: "白い雲", traits: "星形の目" },
				{
					...claim,
					form: "白い雲",
					image: "e1.i1",
					person: "右",
					traits: "他の絵から借りた模様",
				},
			],
		});
		await h.conversation.append({
			id: "moon",
			role: "user",
			text: user,
			conversationId: "c1",
			runId,
			createdAt: new Date(h.time.ms).toISOString(),
			attachments: [image],
		});
		const agent = "教えてくれてありがとう。";
		const a = await h.say("assistant", agent, "c1", runId);
		await h.store.write((db) => {
			h.recordSaid(db, "c1", "moon", a, { user, agent });
			h.steward.runEndedInTransaction(db, {
				runId,
				conversationId: "c1",
				state: "completed",
			});
		});
		await h.drain();
		const learned = h.store.read(
			(db) => h.memory.agentFacts.view(db, "c2", {}).facts,
		);
		expect(learned).toHaveLength(3);
		expect(learned.find((f) => f.picture)).toMatchObject({
			picture: image.digest,
			form,
			traits,
			variant,
		});
		expect(learned.find((f) => f.alias)).toMatchObject({
			form,
			alias,
			picture: "",
		});
		expect(learned.find((f) => f.form === "白い雲")).toMatchObject({
			picture: "",
			traits: "星形の目",
		});
		expect(h.memory.list()).toHaveLength(0);
	} finally {
		await h.close();
	}
});

test("a single reply can teach an image and a nickname with independently forgettable records", async () => {
	const h = await setupSteward();
	try {
		const user = "この絵の女の子はあなたです。この姿の愛称はミナです。";
		const image = await h.conversation.uploadAttachment(
			"c1",
			crypto.randomUUID(),
			new File(
				[
					await sharp({
						create: { width: 2, height: 2, channels: 3, background: "purple" },
					})
						.png()
						.toBuffer(),
				],
				"image.png",
				{ type: "image/png" },
			),
		);
		const runId = "combined";
		h.inference.script("curate-memory", {
			update: [],
			resolve: [],
			remember: [],
			agentFacts: [
				{
					evidence: "e1",
					image: "e1.i1",
					alias: "ミナ",
					person: "全体",
					quote: user,
					negated: false,
				},
			],
		});
		await h.conversation.append({
			id: "teach",
			role: "user",
			text: user,
			conversationId: "c1",
			runId,
			createdAt: new Date(h.time.ms).toISOString(),
			attachments: [image],
		});
		const agent = "教えてくれてありがとう。";
		const a = await h.say("assistant", agent, "c1", runId);
		await h.store.write((db) => {
			h.recordSaid(db, "c1", "teach", a, { user, agent });
			h.steward.runEndedInTransaction(db, {
				runId,
				conversationId: "c1",
				state: "completed",
			});
		});
		await h.drain();
		const facts = h.memory.agentFacts;
		const v = h.store.read((db) => facts.view(db, "c1", { "": "teach" }));
		expect(v.facts).toHaveLength(2);
		expect(h.memory.list()).toHaveLength(0);
		await h.store.write((db) =>
			facts.forget(db, v, v.facts.find((f) => f.alias)!.ref),
		);
		expect(
			h.store
				.read((db) => facts.view(db, "c1", {}, { all: true }))
				.facts.map((f) => f.person),
		).toEqual(["全体"]);
	} finally {
		await h.close();
	}
});
