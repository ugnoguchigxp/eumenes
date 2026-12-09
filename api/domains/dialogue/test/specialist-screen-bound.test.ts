import { afterEach, expect, test } from "bun:test";
import { isAdoptedAnswerInTransaction } from "../service/adopted-answer";
import { STUDIO_ARTIFACT, setup, type Harness } from "./specialist.fixture";

/**
 * A screen-bound session toolchain (spec dedicated-agents-shared-memory 2026-12-09 §4.1–§4.5): the screen the user
 * sends from decides who listens, an unrelated utterance goes alone to the conversation agent, and the session's
 * words are recorded as the session's instead of being kept from memory.
 */
const open: Harness[] = [];
afterEach(async () => {
	for (const h of open.splice(0)) await h.close();
});
async function harness(options: Parameters<typeof setup>[0] = {}) {
	const h = await setup({ screenBound: true, report: true, ...options });
	open.push(h);
	return h;
}

const reply = (text: string) => ({ action: "reply", text });
let sequence = 0;
const screenId = crypto.randomUUID();
/** What the Web sends while the studio's screen is shown (ready unless told). */
const studio = (phase: "ready" | "loading" = "ready", focus?: string) => ({
	viewing: {
		screen: {
			artifactRevisionId: STUDIO_ARTIFACT,
			sessionId: screenId,
			sequence: ++sequence,
			observedAt: new Date().toISOString(),
			phase,
			...(focus ? { focus } : {}),
		},
	},
});
/** The Web's explicit observation of no screen. */
const noScreen = { viewing: { screen: null } };
const sessionRows = (h: Harness) =>
	h.rows("SELECT id, state, epoch, report FROM dialogue_specialist_sessions");

test("sending from the ready screen opens its session without the conversation agent, and the screen's words are the hand-over", async () => {
	const h = await harness();
	h.state.specialist.push(reply("はい、作ります"));
	const run = await h.ask("台座を作って", studio());
	expect(run.status).toBe("completed");
	expect(run.specialistSessionId).not.toBeNull();
	// No routed turn nor talk turn of the conversation agent.
	expect(h.state.calls).toHaveLength(0);
	expect(h.state.specialistPrompts.at(-1)!.at(-1)!.content).toBe(
		"台座を作って",
	);
	const events = h.rows(
		"SELECT data_json FROM dialogue_specialist_events WHERE kind = 'handover'",
	);
	expect(JSON.parse(events[0]!.data_json)).toMatchObject({
		request: "台座を作って",
		source: "screen",
	});
	expect(await h.session()).toMatchObject({ state: "active" });
});

test("a screen still loading decides nothing: the conversation agent answers as before", async () => {
	const h = await harness();
	h.talk("どうぞ");
	const run = await h.ask("こんにちは", studio("loading"));
	expect(run.specialistSessionId).toBeNull();
	expect(await h.session()).toBeNull();
});

test("leaving the screen suspends the session (kept, not ended) and the conversation agent answers; coming back resumes it", async () => {
	const h = await harness();
	h.state.specialist.push(reply("作りました"));
	const first = await h.ask("作って", studio());
	const opened = sessionRows(h)[0]!;
	h.talk("晴れです");
	const away = await h.ask("天気は？", noScreen);
	expect(away.specialistSessionId).toBeNull();
	expect(away.status).toBe("completed");
	expect(sessionRows(h)[0]).toMatchObject({
		id: opened.id,
		state: "suspended",
	});
	h.state.specialist.push(reply("続けます"));
	const back = await h.ask("続けて", studio());
	expect(back.specialistSessionId).toBe(first.specialistSessionId);
	expect(sessionRows(h)[0]).toMatchObject({
		id: opened.id,
		state: "active",
		epoch: opened.epoch + 1,
	});
});

test("the screen addressee: a send naming the screen goes to its session; another screen's name is refused", async () => {
	const h = await harness();
	h.state.specialist.push(reply("はい"));
	const run = await h.ask("作って", {
		...studio(),
		addressee: { screen: STUDIO_ARTIFACT },
	});
	expect(run.specialistSessionId).not.toBeNull();
	await expect(
		h.say("これも", { ...studio(), addressee: { screen: "artifact:x@1" } }),
	).rejects.toThrow("addressee_changed");
	// Away from the screen the main agent listens: the session's own addressee is refused.
	const session = (await h.session())!;
	await expect(
		h.say("別の話", {
			...noScreen,
			addressee: { sessionId: session.id, epoch: session.epoch },
		}),
	).rejects.toThrow("addressee_changed");
});

test("pass: the utterance alone goes to the conversation agent and the session works on", async () => {
	const h = await harness();
	h.state.specialist.push(reply("作りました"));
	await h.ask("作って", studio());
	h.state.specialist.push({ action: "pass" });
	h.talk("覚えました");
	const passed = await h.ask("壁厚はいつも2mmにしてと覚えておいて", studio());
	expect(passed.status).toBe("completed");
	expect(passed.specialistSessionId).toBeNull();
	expect(h.answerText(passed.id)).toBe("覚えました");
	expect(await h.session()).toMatchObject({ state: "active" });
	// The passed utterance is the conversation's again; the session's earlier words stay the session's.
	const session = new Set(
		h
			.rows("SELECT message_id FROM dialogue_session_messages")
			.map((row) => row.message_id),
	);
	expect(session.has(passed.inputMessageId)).toBe(false);
	// The conversation agent hears what it got and that the work goes on (`## State`).
	const state = h.stateOf(h.state.calls.length - 1);
	expect(
		state.some((line) => line.includes("今回の発言だけが自分に渡された")),
	).toBe(true);
	expect(
		state.some(
			(line) =>
				line.startsWith("- 担当との作業 制作担当") && line.includes("作業中"),
		),
	).toBe(true);
	// The next utterance from the screen is the session's again.
	h.state.specialist.push(reply("直しました"));
	const next = await h.ask("脚を太く", studio());
	expect(next.specialistSessionId).not.toBeNull();
});

test("a screen-bound session's return with forward is taken as pass: the session is not left", async () => {
	const h = await harness();
	h.state.specialist.push(reply("作りました"));
	await h.ask("作って", studio());
	h.state.specialist.push({ action: "return", forward: true });
	h.talk("明日は晴れです");
	const run = await h.ask("明日の天気は？", studio());
	expect(run.specialistSessionId).toBeNull();
	expect(await h.session()).toMatchObject({ state: "active" });
});

test("the suspended and ended lines of `## State` carry the work's report, and the ended one is stored before the work ends", async () => {
	const h = await harness();
	h.state.specialist.push(
		{ action: "invoke", tool: "draft.apply", arguments: { title: "台座" } },
		reply("作りました"),
	);
	await h.ask("作って", studio());
	h.talk("はい");
	await h.ask("ところで", noScreen);
	const suspended = h
		.stateOf(h.state.calls.length - 1)
		.find((line) => line.startsWith("- 担当との作業 制作担当"));
	expect(suspended).toContain("保留中");
	expect(suspended).toMatch(/: 下書き 版\d+$/);
	// Ended: discarded from the screen's command; the line is stored then and shown once.
	const session = (await h.session())!;
	await h.dialogue.specialistCommand(session.id, "discard", {
		requestId: crypto.randomUUID(),
		expectedRevision: session.revision,
	});
	expect(sessionRows(h)[0]!.report).toMatch(/^下書き 版\d+$/);
});

test("read_history shows the session's words under the work's name", async () => {
	const h = await harness();
	h.talk("こんにちは");
	await h.ask("前置き", noScreen);
	h.state.specialist.push(reply("台座を作りました"));
	await h.ask("作って", studio());
	h.state.specialist.push(
		{ action: "invoke", tool: "read_history", arguments: {} },
		reply("読みました"),
	);
	await h.ask("前に何を話した？", studio());
	const result = h.state.specialistPrompts
		.at(-1)!
		.map((m) => m.content)
		.find((content) => content.startsWith("TOOL_RESULT="))!;
	expect(result).toContain("Eumenes（制作担当）: 台座を作りました");
	expect(result).toContain("利用者: 前置き");
});

test("a forgotten utterance shows in the session's course only as having been said", async () => {
	const h = await harness();
	h.state.specialist.push(reply("作りました"));
	const first = await h.ask("秘密の寸法で作って", studio());
	// Kept from memory as the forget does (any block other than the old specialist mark revokes the source).
	await h.store.write((db) =>
		h.memory!.blockMessagesInTransaction(db, {
			conversationId: "main",
			messageIds: [first.inputMessageId],
			reason: "scheduled_prompt",
		}),
	);
	h.state.specialist.push(reply("続けます"));
	await h.ask("続けて", studio());
	const reference = h.state.specialistPrompts.at(-1)![1]!.content;
	expect(reference).toContain("（忘れた発言）");
	expect(reference).not.toContain("秘密の寸法");
});

const readHistory = { action: "invoke", tool: "read_history", arguments: {} };
/** Keep the message from memory as a forget does, while the turn that read it is still running. */
const forgetting =
	(h: Harness, messageId: string, then: unknown) => async () => {
		await h.store.write((db) =>
			h.memory!.blockMessagesInTransaction(db, {
				conversationId: "main",
				messageIds: [messageId],
				reason: "scheduled_prompt",
			}),
		);
		return then;
	};

test("what the turn read is forgotten before its answer is adopted: the turn is written once more, without it", async () => {
	const h = await harness();
	h.talk("こんにちは");
	const before = await h.ask("前置きの秘密", noScreen);
	h.state.specialist.push(reply("作りました"));
	await h.ask("作って", studio());
	h.state.specialist.push(
		readHistory,
		forgetting(h, before.inputMessageId, reply("秘密の話でした")),
		readHistory,
		reply("読み直しました"),
	);
	const run = await h.ask("前に何を話した？", studio());
	expect(run.status).toBe("completed");
	expect(h.answerText(run.id)).toBe("読み直しました");
	const reread = h.state.specialistPrompts
		.at(-1)!
		.map((m) => m.content)
		.find((content) => content.startsWith("TOOL_RESULT="))!;
	expect(reread).not.toContain("前置きの秘密");
});

test("a second stale read fails the turn instead of waiting on a retry that never runs", async () => {
	const h = await harness();
	h.talk("こんにちは", "はい");
	const first = await h.ask("一つ目の秘密", noScreen);
	const second = await h.ask("二つ目の秘密", noScreen);
	h.state.specialist.push(reply("作りました"));
	await h.ask("作って", studio());
	h.state.specialist.push(
		readHistory,
		forgetting(h, first.inputMessageId, reply("一つ目")),
		readHistory,
		forgetting(h, second.inputMessageId, reply("二つ目")),
	);
	const run = await h.ask("前に何を話した？", studio());
	expect(run.status).toBe("failed");
	expect(run.error).toBe("memory_stale");
	// The session is free for the next utterance.
	h.state.specialist.push(reply("はい"));
	const next = await h.ask("続けて", studio());
	expect(next.status).toBe("completed");
});

test("the part selected on the screen reaches the specialist as a fact of the screen, only when it is selected", async () => {
	const h = await harness();
	h.state.specialist.push(reply("作りました"));
	await h.ask("作って", studio());
	const screenOf = () =>
		h.state.specialistPrompts
			.at(-1)!
			.find((m) => m.content.startsWith("SCREEN="))?.content;
	expect(screenOf()).toBeUndefined();
	h.state.specialist.push(reply("太くします"));
	await h.ask("これを太く", studio("ready", "post_1"));
	expect(screenOf()).toBe('SCREEN="- 画面で選択中の部品: post_1"');
});

test("World learns the session's user words only: the specialist's answer is not an adopted answer", async () => {
	const h = await harness();
	h.talk("晴れです");
	const main = await h.ask("天気は？", noScreen);
	h.state.specialist.push(reply("作りました"));
	const session = await h.ask("作って", studio());
	const adopted = (id: string) =>
		h.store.read((db) => isAdoptedAnswerInTransaction(db, id));
	expect(adopted(main.answerMessageId!)).toBe(true);
	expect(adopted(session.answerMessageId!)).toBe(false);
});

test("a suspended screen-bound session with nothing unsaved is kept by the sweep, for when the user comes back", async () => {
	const h = await harness();
	h.state.specialist.push(reply("作りました"));
	const first = await h.ask("作って", studio());
	h.talk("はい");
	await h.ask("ところで", noScreen);
	expect(h.work()[0]!.dirty).toBe(false);
	await h.store.write((db) =>
		h.dialogue.sweepSpecialistSessionsInTransaction(
			db,
			new Date().toISOString(),
		),
	);
	expect(sessionRows(h)[0]).toMatchObject({ state: "suspended" });
	h.state.specialist.push(reply("続けます"));
	const back = await h.ask("続けて", studio());
	expect(back.specialistSessionId).toBe(first.specialistSessionId);
});
