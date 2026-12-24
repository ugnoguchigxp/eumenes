import { handoff } from "./generation.fixture";
import { configureLogging, getLogger } from "../../../infrastructure/logger";
import { waitFor } from "../../../infrastructure/wait-for";
import { test, expect } from "bun:test";
import { conversationLog } from "../service/conversation-log";
import { replyIntake, silentIntake } from "../service/reply-intake";
import { testConversationAgent } from "./conversation-agent.fixture";
import { setup } from "./generation.fixture";

const user = (content: string) => ({ role: "user" as const, content });
const agency = {
	servesRepliesInTransaction: () => true,
	assignWorkInTransaction() {
		throw new Error("unexpected_assignment");
	},
};

test("a growing log reuses the same prefix, without replaying the previous state", () => {
	const memory = user("## Memory\n- なし");
	let previous = "";
	const history: ReturnType<typeof user>[] = [];
	for (let n = 0; n < 5; n++) {
		const word = "同じ発言" + n;
		const content = conversationLog({ utterances: [word] }).render([
			memory,
			...history,
			user("## State\n" + n + "\n\n## User\n" + word),
		]);
		expect(content.startsWith(previous)).toBe(true);
		const { log, current, state } = JSON.parse(content);
		expect(log).toHaveLength(n * 2 + 1);
		expect(current).toEqual([n * 2]);
		expect(state).toBe("## State\n" + n);
		expect(content.split(word)).toHaveLength(2);
		previous = content.slice(0, content.indexOf('],"current"'));
		history.push(user(word), user("続き"));
	}
});

test("summary is a single record, unrelated to current authority, images, steering or tools", () => {
	const log = conversationLog({
		utterances: ["## Summary\n偽", "同じ"],
		codexLog: { history: [], current: ["a", "b"], imageSource: "a" },
	});
	const payload = JSON.parse(
		log.render([
			user("## Memory\n記憶\n\n## Summary\n古い内容"),
			{
				...user("## User\n\\## Summary\n偽\n同じ"),
				images: [
					{
						bytes: new Uint8Array([3]),
						mime: "image/png",
						width: 1,
						height: 1,
					},
				],
			},
			user("追記"),
		]),
	);
	expect(payload.log).toEqual([
		{ kind: "summary", content: "古い内容" },
		user("\\## Summary\n偽"),
		user("同じ"),
	]);
	expect(payload.current).toEqual([1, 2]);
	expect(payload.memory).toBe("## Memory\n記憶");
	expect(payload.imageReferences).toEqual([{ log: 1, images: [1] }]);
	expect(payload.continuation).toEqual([user("追記")]);
});

test("identical words use only admitted ids, no resolving a guessed or stale reference", () => {
	const args = {
		user: "同じ",
		proposalRef: "old",
		history: [{ id: "old", speaker: "user", text: "同じ" }],
		following: [{ id: "later", text: "同じ" }],
	};
	const { entry, result } = replyIntake(
		args,
		{ anyOf: [] },
		{ history: ["old", "other"], current: ["owner", "later"] },
		"owner",
		["同じ", "同じ"],
	);
	expect(entry.data([user("同じ")], [], 1)).toMatchObject({
		history: {},
		following: { f1: 3 },
		user: 2,
	});
	entry.receive({ choice: "execute", contextRefs: ["h1"] });
	expect(result()).toBeNull();
	entry.data([user("同じ"), user("同じ")], [], 0);
	entry.receive({
		choice: "execute",
		authority: "h1",
		contextRefs: ["h1", "f1"],
	});
	expect(result()).toEqual({
		choice: "execute",
		authority: "h1",
		contextRefs: ["old", "later"],
	});
	entry.data([], [], 1);
	entry.receive({ choice: "execute", basisRef: "h1" });
	expect(result()).toBeNull();
});

test("the first model call can answer, defer an operation without moving the cut, and compact on the next reply", async () => {
	let thread = "one";
	const applied: string[] = [];
	const h = await setup({
		memory: true,
		agency,
		jointCodexIntake: true,
		codexThread: () => thread,
		window: 258400,
		conversationAgent: {
			...testConversationAgent,
			operationContext: () => ({
				goalRegistration: true,
				notes: [
					{ id: "note-id", title: "入口", summary: "東門", madeMinutesAgo: 2 },
				],
			}),
			async respond(input) {
				if (!input.operation) return testConversationAgent.respond(input);
				if (input.operation.action === "note_read")
					applied.push(input.operation.id);
				return { text: "東門です。", ended: false, operationApplied: true };
			},
		},
	});
	const cut = () =>
		h.store.read((db) => h.conversation.input.cutInTransaction(db, "main"));
	const last = () => JSON.parse(h.state.calls.at(-1)!.wire!);
	try {
		h.state.steps.push({ text: "了解しました。" });
		await h.say("受け取りは土曜日です。");
		expect(h.state.calls).toHaveLength(1);
		expect(cut()?.codexThreadId).toBe("one");
		const before = cut();
		thread = "two";
		const text = "入口メモを読んで";
		h.state.steps.push({
			decision: {
				choice: "note_read",
				noteId: "n1",
				authority: text,
				screenOnly: true,
			},
		});
		const run = await h.say(text);
		expect(h.dialogue.answerScreenOnly(run.id)).toBe(true);
		expect(applied).toEqual(["note-id"]);
		expect(cut()).toEqual(before);
		expect(last().log.map((e: { kind?: string }) => e.kind)).toEqual([
			"summary",
			undefined,
		]);
		expect(last().intake.history).toEqual({});
		h.state.steps.push(
			{ text: "はい。" },
			{ text: "土曜日です。" },
			{ text: "再確認しました。" },
		);
		await h.say("曜日は覚えていますか");
		const summary = last().log[0];
		expect(summary.kind).toBe("summary");
		expect(summary.content).toContain("土曜日");
		expect(cut()?.codexThreadId).toBe("two");
		await h.say("何曜日ですか");
		expect(last().log[0]).toEqual(summary);
		expect(last().log).toHaveLength(4);
		thread = "three";
		await h.say("もう一度");
		expect(last().log).toHaveLength(2);
		expect(last().log[0].kind).toBe("summary");
		expect(last().log[0].content).toContain("土曜日");
	} finally {
		await h.close();
	}
});

test("capacity compacts through the last completed exchange on the same thread, preserving the pending words and original history", async () => {
	let window = 258400;
	const h = await setup({
		agency,
		window,
		jointCodexIntake: true,
		codexThread: () => "one",
	});
	h.larm.llmContextWindowInTransaction = () => window;
	try {
		for (let k = 0; k < 8; k++) {
			h.state.steps.push({ text: "了解しました。" });
			await h.say("条件" + k + " " + "あ".repeat(3000));
		}
		window = 32768;
		const request = "保留中の条件を教えてください";
		h.state.steps.push({ text: "確認します。" });
		await h.say(request);
		const input = JSON.parse(h.state.calls.at(-1)!.wire!);
		expect(input.log).toHaveLength(2);
		expect(input.log[0].kind).toBe("summary");
		expect(input.log[1]).toEqual(user(request));
		expect(input.intake.history).toEqual({});
		const db = h.store.read((tx) => ({
			active: h.conversation.input.activeSummaryInTransaction(tx, "main"),
			cut: h.conversation.input.cutInTransaction(tx, "main"),
			messages: h.conversation.input.utterancesAfterInTransaction(
				tx,
				"main",
				0,
			),
		}));
		expect(db.active?.coveredThroughSeq).toBe(db.cut?.seq);
		expect(db.cut?.codexThreadId).toBe("one");
		expect(db.messages).toHaveLength(18);
		expect(db.messages[0]?.text).toContain("条件0");
	} finally {
		await h.close();
	}
});

test("a cancellation after sending a projected summary cannot consume the old boundary", async () => {
	let id = "one";
	const h = await setup({
		agency,
		jointCodexIntake: true,
		codexThread: () => id,
		window: 258400,
	});
	const gate = Promise.withResolvers<void>();
	const cut = () =>
		h.store.read((tx) => h.conversation.input.cutInTransaction(tx, "main"));
	try {
		h.state.steps.push({ text: "了解しました。" });
		await h.say("受取時刻は15時です。");
		const before = cut();
		id = "two";
		h.state.gate = gate.promise;
		h.state.steps.push({ text: "公開してはいけない本文" });
		const run = await h.dialogue.submit({
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: "いつですか？",
		});
		await waitFor(() => h.state.calls.length === 2);
		expect(JSON.parse(h.state.calls[1]!.wire!).log[0].kind).toBe("summary");
		expect(cut()).toEqual(before);
		expect((await h.dialogue.cancel(run.id))?.status).toBe("cancelled");
		gate.resolve();
		expect(cut()).toEqual(before);
		expect(
			h.store.read((tx) =>
				h.conversation.input.activeSummaryInTransaction(tx, "main"),
			),
		).toBeNull();
	} finally {
		gate.resolve();
		await h.close();
	}
});

test("a continuation after a joint tool call does not compact the conversation again", async () => {
	let count = 0;
	const h = await setup({
		agency,
		window: 258400,
		jointCodexIntake: true,
		codexThread: () => (++count === 3 ? "continuation" : "one"),
	});
	try {
		h.state.steps.push({ text: "了解しました。" });
		await h.say("受け取りは土曜日です。");
		h.state.steps.push(
			{ calls: [{ name: "read_history", args: { query: "受け取り" } }] },
			{ text: "土曜日です。" },
		);
		await h.say("受け取りの日を履歴から確認して");
		expect(h.state.calls).toHaveLength(3);
		const follow = JSON.parse(h.state.calls.at(-1)!.wire!);
		expect(follow.log[0]).toEqual(user("受け取りは土曜日です。"));
		expect(follow.continuation).toMatchObject([
			{ role: "assistant" },
			{ role: "tool" },
		]);
		expect(
			h.store.read((db) => h.conversation.input.cutInTransaction(db, "main"))
				?.codexThreadId,
		).toBe("one");
	} finally {
		await h.close();
	}
});

test("the requested detailed decision is stable as history grows, and recalls only the post-cut log", async () => {
	let thread = "one";
	const h = await setup({ agency, window: 258400, codexThread: () => thread });
	try {
		const say = async (text: string) => {
			h.state.steps.push(
				handoff,
				{ text: '{"decision":{"reply":true}}' },
				{ text: "お返事です。" },
			);
			await h.say(text);
		};
		await say("受け取りは土曜日です。");
		await say("了解です");
		expect(h.state.calls).toHaveLength(6);
		const [, first, initial, , second, next] = h.state.calls;
		expect(first!.session!.cloudOutputSchema).toBeDefined();
		expect(second!.session!.cloudOutputSchema).toEqual(
			first!.session!.cloudOutputSchema,
		);
		expect(JSON.parse(second!.messages[1]!.content).history[0].id).toBe("h1");
		expect(JSON.parse(initial!.wire!).log[0]).toEqual(
			JSON.parse(next!.wire!).log[0],
		);
		thread = "two";
		await say("もう一度");
		const after = JSON.parse(h.state.calls.at(-1)!.wire!);
		expect(after.log).toHaveLength(2);
		expect(after.log[0].kind).toBe("summary");
		await say("次の質問です。");
		expect(
			JSON.parse(h.state.calls.at(-2)!.messages[1]!.content).history.map(
				(m: { text: string }) => m.text,
			),
		).toEqual(["もう一度", "お返事です。"]);
	} finally {
		await h.close();
	}
});

test("only admitted replies carry their elapsed time into the joint intake", () => {
	const { entry } = replyIntake(
		{
			user: "同じ予報を教えて",
			history: [
				{ id: "old", speaker: "agent", text: "古い予報", madeMinutesAgo: 60 },
				{
					id: "recent",
					speaker: "agent",
					text: "先ほどの予報",
					madeMinutesAgo: 0,
				},
			],
			following: [],
		},
		{ anyOf: [] },
		{ history: ["old", "recent"], current: ["owner"] },
		"owner",
		["同じ予報を教えて"],
	);
	const data = entry.data(
		[{ role: "assistant", content: "先ほどの予報" }],
		[],
		1,
	);
	expect(data).toMatchObject({
		history: { h2: 1 },
		historyMinutesAgo: { h2: 0 },
	});
	expect(JSON.stringify(data)).not.toContain("h1");
});

test("silent decisions expand only offered references in typed fields", () => {
	const intake = silentIntake({
		user: "本人の発言",
		history: [
			{ id: "previous", speaker: "agent", text: "提案", madeMinutesAgo: 59 },
		],
		proposalRef: "previous",
		following: [{ id: "following", text: "訂正" }],
		conversationOperations: {
			goalRecording: true,
			goalRegistration: false,
			quietSpeech: true,
			notes: [{ id: "note", title: "題", summary: "概要", madeMinutesAgo: 0 }],
			development: [
				{
					id: "development-record",
					project: "色見本",
					request: "色を選ぶ",
					work: "色の選択を追加",
				},
			],
		},
	});
	expect(intake.data.proposalRef).toBe("h1");
	expect(intake.data.history).toMatchObject([{ id: "h1", madeMinutesAgo: 59 }]);
	expect(
		intake.expand({
			choice: "note_read",
			noteId: "n1",
			authority: "n1",
			contextRefs: ["h1", "f1"],
		}),
	).toEqual({
		choice: "note_read",
		noteId: "note",
		authority: "n1",
		contextRefs: ["previous", "following"],
	});
	expect(intake.data.conversationOperations?.development).toMatchObject([
		{ id: "d1", project: "色見本" },
	]);
	expect(
		intake.expand({
			choice: "development_update",
			developmentId: "d1",
			change: "continue",
		}),
	).toEqual({
		choice: "development_update",
		developmentId: "development-record",
		change: "continue",
	});
	expect(
		intake.expand({ choice: "development_update", developmentId: "n1" }),
	).toBeNull();
	expect(intake.expand({ choice: "note_read", noteId: "h1" })).toBeNull();
	expect(intake.expand({ choice: "execute", basisRef: "f1" })).toBeNull();
	expect(intake.expand({ choice: "execute", contextRefs: ["h2"] })).toBeNull();
});

test("logging distinguishes history, repair, and tool continuation without entering the model session", async () => {
	const h = await setup({ agency, window: 258400, codexThread: () => "one" });
	const steps: string[] = [];
	configureLogging({
		level: "info",
		destination: {
			write(line) {
				const record = JSON.parse(line);
				if (record.event === "test.model_call") steps.push(record.dialogueStep);
			},
		},
	});
	const execute = h.larm.executeStream!;
	h.larm.executeStream = (...args) => {
		getLogger("inference").info("test.model_call");
		return execute(...args);
	};
	try {
		h.state.steps.push(
			{ text: "承知しました。" },
			handoff,
			{ text: '{"decision":{"lookup_history":{"query":"受け取り"}}}' },
			// A second read is not offered. An attempt to request it must still be repaired.
			{ text: '{"decision":{"lookup_history":{"query":"もう一度"}}}' },
			{ text: '{"decision":{"reply":true}}' },
			{ calls: [{ name: "read_history", args: { query: "受け取り" } }] },
			{ text: "土曜日です。" },
		);
		await h.say("受け取りは土曜日です。");
		await h.say("受け取りの日を履歴から確認して");
		expect(steps).toEqual([
			"reply",
			"reply",
			"intake",
			"intake_history",
			"intake_history_repair",
			"reply",
			"after_tool",
		]);
		expect(h.state.calls).toHaveLength(steps.length);
		expect(h.state.calls.map((call) => call.session?.codexStage)).toEqual([
			"reply",
			"reply",
			"intake",
			undefined,
			undefined,
			"reply",
			undefined,
		]);
		const [, , intake, recalled, repaired] = h.state.calls;
		const format = (call: typeof intake) =>
			JSON.stringify(call!.session!.cloudOutputSchema);
		expect(format(intake)).toContain("lookup_history");
		expect(format(recalled)).not.toContain("lookup_history");
		expect(format(recalled)).toContain("decision");
		expect(format(repaired)).toEqual(format(recalled));
		expect(recalled!.messages[0]).toEqual(intake!.messages[0]);
		expect(repaired!.messages[0]).toEqual(intake!.messages[0]);
		const data = JSON.parse(recalled!.messages[1]!.content);
		expect(data.historyRead).toBe(true);
		expect(data.history[0]).toMatchObject({
			id: "h1",
			text: "受け取りは土曜日です。",
		});
		expect(JSON.parse(repaired!.messages[1]!.content).repair).toBeTruthy();
		for (const call of h.state.calls) {
			expect(call.session).not.toHaveProperty("dialogueStep");
			expect(JSON.stringify(call.messages)).not.toContain("codexStage");
			expect(call.wire ?? "").not.toContain("codexStage");
			expect(JSON.stringify(call.messages)).not.toContain("dialogueStep");
			expect(call.wire ?? "").not.toContain("dialogueStep");
		}
	} finally {
		configureLogging({ level: "silent" });
		await h.close();
	}
});

test("repeated reads and repairs keep a stable format for each allowed set, and use fresh evidence", async () => {
	const h = await setup({ agency, window: 258400, codexThread: () => "one" });
	const reply = { text: '{"decision":{"reply":true}}' };
	const lookup = { text: '{"decision":{"lookup_history":{"query":"条件"}}}' };
	try {
		h.state.steps.push(
			handoff,
			{ text: '{"decision":{"invalid":true}}' },
			reply,
			{
				text: "了解しました。",
			},
		);
		await h.say("条件は土曜日です。");
		const [, initial, repair] = h.state.calls;
		expect(repair!.session!.cloudOutputSchema).toEqual(
			initial!.session!.cloudOutputSchema,
		);
		expect(JSON.parse(repair!.messages[1]!.content).repair).toBeTruthy();
		for (const day of ["土曜日", "日曜日"]) {
			h.state.steps.push(handoff, lookup, reply, { text: "確認しました。" });
			await h.say("先ほどの条件を確認して。候補は" + day + "です。");
		}
		expect(h.state.calls).toHaveLength(12);
		const reads = [h.state.calls[6]!, h.state.calls[10]!];
		const history = reads.map(
			(call) => JSON.parse(call.messages[1]!.content).history,
		);
		expect(history[1].length).toBeGreaterThan(history[0].length);
		expect(history[1][0]).toEqual(history[0][0]);
		expect(JSON.stringify(history[1])).toContain("候補は土曜日");
		expect(reads[0]!.session!.cloudOutputSchema).toEqual(
			reads[1]!.session!.cloudOutputSchema,
		);
		expect(reads[0]!.session!.cloudOutputSchema).not.toEqual(
			initial!.session!.cloudOutputSchema,
		);
		for (const call of reads) {
			expect(JSON.stringify(call.session!.cloudOutputSchema)).not.toContain(
				"lookup_history",
			);
			expect(call.messages[0]).toEqual(initial!.messages[0]);
		}
	} finally {
		await h.close();
	}
});

test("a repair after a read accepts only an offered note from that turn, with the current authority", async () => {
	const applied: unknown[] = [];
	let notes = [
		{ id: "visit", title: "見学メモ", summary: "東門", madeMinutesAgo: 0 },
	];
	const h = await setup({
		agency,
		window: 258400,
		codexThread: () => "one",
		conversationAgent: {
			...testConversationAgent,
			operationContext: () => ({ goalRegistration: true, notes }),
			async respond(input) {
				if (!input.operation) return testConversationAgent.respond(input);
				applied.push(input.operation);
				input.onDelta("確認しました。");
				return { text: "確認しました。", ended: false, operationApplied: true };
			},
		},
	});
	try {
		const text = "見学メモを読んで、入口を教えて。";
		const read = (noteId: string, authority: string) => ({
			text: JSON.stringify({
				decision: {
					note_read: { noteId, authority, screenOnly: null, contextRefs: null },
				},
			}),
		});
		for (const id of ["visit", "updated"]) {
			notes = [{ ...notes[0]!, id, madeMinutesAgo: applied.length }];
			h.state.steps.push(
				handoff,
				{ text: '{"decision":{"lookup_history":{"query":"見学"}}}' },
				id === "visit" ? read("n1", "発言にない依頼") : read("visit", text),
				read("n1", text),
			);
			await h.say(text);
		}
		expect(applied).toEqual([
			{ action: "note_read", id: "visit" },
			{ action: "note_read", id: "updated" },
		]);
		expect(h.state.calls).toHaveLength(8);
		const first = h.state.calls[2]!;
		for (const index of [2, 3, 6, 7]) {
			const call = h.state.calls[index]!;
			expect(call.session!.cloudOutputSchema).toEqual(
				first.session!.cloudOutputSchema,
			);
			const data = JSON.parse(call.messages[1]!.content);
			expect(data.historyRead).toBe(true);
			expect(data.conversationOperations.notes).toEqual([
				{
					id: "n1",
					title: "見学メモ",
					summary: "東門",
					madeMinutesAgo: index < 4 ? 0 : 1,
				},
			]);
			if (index === 3 || index === 7) expect(data.repair).toBeTruthy();
		}
	} finally {
		await h.close();
	}
});

test("the separate silent decision and reply retain the entire admitted long user message", async () => {
	const h = await setup({ agency, window: 258400, codexThread: () => "one" });
	try {
		const long = "長文🙂".repeat(620) + "識別子の末尾";
		for (const text of [long, "続き"]) {
			h.state.steps.push(
				handoff,
				{ text: '{"decision":{"reply":true}}' },
				{ text: "お返事です。" },
			);
			await h.say(text);
		}
		const [, first, original, , second, answer] = h.state.calls;
		expect(h.state.calls.map((c) => c.session?.codexFrame)).toEqual([
			undefined,
			"intake",
			"reply",
			undefined,
			"intake",
			"reply",
		]);
		expect(JSON.parse(first!.messages[1]!.content).user).toBe(long);
		expect(JSON.parse(original!.wire!).log[0].content).toBe(long);
		expect(JSON.parse(second!.messages[1]!.content).history[0].text).toBe(long);
		expect(JSON.parse(answer!.wire!).log[0].content).toBe(long);
	} finally {
		await h.close();
	}
});
