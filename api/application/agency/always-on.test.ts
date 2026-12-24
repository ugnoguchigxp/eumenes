import { expect, test } from "bun:test";
import { ADDED_WORDS_MARK, START_PREPARATION } from "eumenes-agency/agenda";
import {
	agendaFixture,
	composeSay,
	planNothing,
	replyWith,
	type CallKind,
} from "./always-on.fixture";
import { agendaReplyRules } from "./always-on-system";
import type { AgendaHostSnapshot } from "../../domains/dialogue";
import { createRebuildingAgencyHost } from "./rebuilding-host";
import { settle, waitFor } from "../../infrastructure/wait-for";
import { imageFixture } from "../media/image.fixture";
import { NOTES_KEPT } from "./always-on-memory";

const planResearch = (ref: string) => ({
	add: [
		{
			kind: "research",
			text: "fixture independent picture",
			refs: [ref],
			value: 5,
			reason: "fixture",
			topic: "picture",
		},
	],
	drop: [],
	focus: "picture",
});

const agencyMessages = (f: Awaited<ReturnType<typeof agendaFixture>>) =>
	f.h.conversation
		.get("ao")
		.messages.filter(
			(m) => m.role === "assistant" && m.id.startsWith("agency:"),
		);

test("a user line becomes a plan, a research, a note and the agent's own speech with an agency id", async () => {
	const media = imageFixture("success");
	let planned = false;
	const f = await agendaFixture({
		media,
		script: (kind: CallKind, request) => {
			if (kind === "plan" && !planned && request.prompt.includes("user-a")) {
				planned = true;
				return planResearch("user-a");
			}
			if (kind === "compose") return composeSay("fixture result ready");
			return kind === "plan" ? planNothing() : undefined;
		},
	});
	try {
		await f.start();
		await f.user("user-a");
		await f.advance(1000);
		// The plan became a research ticket: the ledger holds the work and the checkpoint its ticket.
		await waitFor(
			() => f.h.toolchain.agents.executions.list("ao").length === 1,
		);
		const snapshot = () => f.host.inspect("ao")!.snapshot;
		// The result comes back through the ledger as a note.
		await waitFor(() => snapshot().notes.length === 1);
		expect(snapshot().tickets).toHaveLength(0);
		expect(snapshot().notes[0]!.ticketId).toBeTruthy();
		// The note is kept as a Markdown document as it arrives, without anyone asking to see it.
		const [note] = snapshot().notes;
		await waitFor(() => f.documents.started.length === 1);
		expect(f.documents.started).toEqual([
			{ id: `doc-${note!.id}`, title: note!.title, markdown: note!.markdown },
		]);
		// The note is told to the user: own speech, delivered with the agency id.
		for (let i = 0; i < 20 && agencyMessages(f).length === 0; i++)
			await f.advance(15_000);
		const spoken = agencyMessages(f);
		expect(spoken).toHaveLength(1);
		expect(spoken[0]!.text).toBe("fixture result ready");
		expect(spoken[0]!.id).toStartWith("agency:");
		expect(f.host.status("ao").idle?.unanswered).toBe(1);
		// A restart brings the note back and asks for its document again: the same document, made once.
		f.documents.started.length = 0;
		await f.restart();
		await waitFor(() => f.documents.started.length === 1);
		expect(f.documents.started[0]!.id).toBe(`doc-${note!.id}`);
	} finally {
		await f.close();
	}
});

const planTalk = (ref: string) => ({
	add: [
		{
			kind: "talk",
			text: "fixture own thought",
			refs: [ref],
			value: 4,
			reason: "fixture",
			topic: "thought",
		},
	],
	drop: [],
	focus: "thought",
});

/** The pace of the agent's own speech, in the fixture's clock: advance until it has spoken. */
async function untilSpoken(f: Awaited<ReturnType<typeof agendaFixture>>) {
	for (let i = 0; i < 20 && agencyMessages(f).length === 0; i++)
		await f.advance(15_000);
}

test("foreground inference cancels an in-flight idle plan even before a user message is saved", async () => {
	const held = Promise.withResolvers<void>();
	let first: AbortSignal | undefined;
	const f = await agendaFixture({
		script: async (kind, _request, _index, signal) => {
			if (kind !== "plan") return undefined;
			if (first) return planNothing();
			first = signal;
			await held.promise;
			return planTalk("user-a");
		},
	});
	try {
		await f.start();
		await f.user("user-a");
		const step = f.advance(1000);
		await waitFor(() => first !== undefined);
		f.setBusy(true);
		expect(first?.aborted).toBeTrue();
		held.resolve();
		await step;
		expect(agencyMessages(f)).toHaveLength(0);
		expect(f.calls("compose")).toHaveLength(0);
	} finally {
		held.resolve();
		await f.close();
	}
});

test("typing, a foreground answer and a reply being made hold the agent's thinking and speech", async () => {
	let planned = false;
	const f = await agendaFixture({
		script: (kind: CallKind) => {
			if (kind === "plan" && !planned) {
				planned = true;
				return planTalk("user-a");
			}
			if (kind === "compose") return composeSay("fixture own speech");
			return kind === "plan" ? planNothing() : undefined;
		},
	});
	try {
		await f.start();
		await f.user("user-a");
		const report = {
			screenId: crypto.randomUUID(),
			revision: 1,
			sentAt: Date.now(),
			typing: true,
			playing: false,
			visible: true,
		};
		await f.host.attend("ao", report);
		// The lease of a screen lasts 45 s.
		await f.advance(30_000);
		expect(f.requests).toHaveLength(0);
		expect(f.host.status("ao").idle?.blockedBy).toBe("busy");
		f.setBusy(true);
		await f.host.attend("ao", {
			...report,
			revision: 2,
			sentAt: f.now,
			typing: false,
		});
		await f.advance(60_000);
		expect(f.requests).toHaveLength(0);
		f.setBusy(false);
		await f.advance(1000);
		await waitFor(() => f.requests.length >= 1);
		await untilSpoken(f);
		expect(agencyMessages(f).map((m) => m.text)).toEqual([
			"fixture own speech",
		]);
		// Typing again holds the next line.
		await f.host.attend("ao", {
			...report,
			revision: 3,
			sentAt: f.now,
			typing: true,
		});
		const count = f.requests.length;
		await f.advance(30_000);
		expect(f.requests).toHaveLength(count);
	} finally {
		await f.close();
	}
});

test("research the reply asked for starts while the user is typing or answered; the plan and own speech still wait", async () => {
	const f = await agendaFixture({
		media: imageFixture("success"),
		script: (kind: CallKind) => (kind === "plan" ? planNothing() : undefined),
	});
	try {
		await f.start();
		await f.user("user-a");
		await f.host.attend("ao", {
			screenId: crypto.randomUUID(),
			revision: 1,
			sentAt: Date.now(),
			typing: true,
			playing: false,
			visible: true,
		});
		f.setBusy(true);
		await replyWith(f, [
			{
				name: "start_preparation",
				arguments: { request: "fixture asked research", askedByUser: true },
			},
		]);
		await f.advance(1000);
		// The request is saved first; its step follows on the next timer.
		await f.advance(1000);
		await waitFor(
			() => f.h.toolchain.agents.executions.list("ao").length === 1,
		);
		expect(f.host.status("ao").idle?.blockedBy).toBe("busy");
		// Only the check before the research ran: the plan is held, and the step is not run over and over.
		expect(f.calls("plan")).toHaveLength(0);
		const count = f.requests.length;
		await f.advance(20_000);
		expect(f.calls("plan")).toHaveLength(0);
		expect(f.requests).toHaveLength(count);
	} finally {
		await f.close();
	}
});

test("a Live handoff is a proposal the voice session takes: no message is appended by the agency", async () => {
	let planned = false;
	let origin: { id: string } | undefined;
	const f = await agendaFixture({
		routeSpeech: (_db, _conversationId, _text, from) => {
			origin = from;
			return true;
		},
		script: (kind: CallKind) => {
			if (kind === "plan" && !planned) {
				planned = true;
				return planTalk("user-a");
			}
			return kind === "compose" ? composeSay("fixture proposal") : undefined;
		},
	});
	try {
		await f.start();
		await f.user("user-a");
		for (let i = 0; i < 20 && f.host.status("ao").idle?.unanswered === 0; i++)
			await f.advance(15_000);
		expect(f.host.status("ao").idle?.unanswered).toBe(1);
		expect(agencyMessages(f)).toHaveLength(0);
		// The session asks for the line's input when it speaks it: a complete one, with the `agency:` id.
		expect(origin?.id).toStartWith("agency:");
		const input = f.h.store.read((db) =>
			f.host.dialoguePort.inputForMessageInTransaction!(db, origin!.id),
		);
		expect(input?.complete).toBe(true);
	} finally {
		await f.close();
	}
});

test("the user's words call off the plan out and speech written for older words is not said", async () => {
	const pending = Promise.withResolvers<unknown>();
	const f = await agendaFixture({
		script: (kind: CallKind, _request, n) =>
			kind === "plan" && n === 1
				? pending.promise
				: kind === "compose"
					? composeSay("stale speech")
					: undefined,
	});
	try {
		await f.start();
		await f.user("user-a");
		await f.advance(1000);
		await waitFor(() => f.requests.length === 1);
		await f.user("user-b");
		expect(f.signals[0]!.aborted).toBe(true);
		pending.resolve(planTalk("user-a"));
		await f.advance(300_000);
		expect(agencyMessages(f).some((m) => m.text === "stale speech")).toBe(
			false,
		);
	} finally {
		pending.resolve(planNothing());
		await f.close();
	}
});

test("a corrected line replaces the old words in what the agent plans from", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		await f.user("user-a");
		await f.advance(1000);
		await waitFor(() => f.requests.length === 1 && !f.host.status("ao").busy);
		await f.h.conversation.correct({
			messageId: "user-a",
			text: "fixture corrected words",
		});
		await settle();
		expect(f.host.status("ao").agenda?.nextPlanAt).toBe(f.now);
		await f.advance(0);
		await waitFor(() => f.requests.length === 2);
		expect(
			JSON.parse(f.requests[1]!.prompt.split("\n")[0]!).nothingToSay,
		).toBeUndefined();
		expect(f.requests[1]!.prompt).toContain("fixture corrected words");
		expect(f.requests[1]!.prompt).not.toContain("fixture user-a");
	} finally {
		await f.close();
	}
});

test("the agent's plan, research and result are shown as thoughts until the words they rest on are forgotten", async () => {
	const media = imageFixture("success");
	let planned = false;
	const f = await agendaFixture({
		media,
		script: (kind: CallKind, request) => {
			if (kind === "plan" && !planned && request.prompt.includes("user-a")) {
				planned = true;
				return planResearch("user-a");
			}
			return kind === "plan" ? planNothing() : undefined;
		},
	});
	try {
		await f.start();
		await f.user("user-a");
		await f.advance(1000);
		await waitFor(() =>
			f.host.thoughts("ao").some((t) => t.kind === "researched"),
		);
		const thoughts = f.host.thoughts("ao");
		expect(thoughts.map((t) => [t.kind, t.text]).slice(0, 2)).toEqual([
			["plan", "調べる: fixture independent picture（fixture）"],
			["research", "fixture independent picture"],
		]);
		expect(new Set(thoughts.map((t) => t.id)).size).toBe(thoughts.length);
		expect(f.published).toBeGreaterThanOrEqual(thoughts.length > 0 ? 1 : 0);
		// Another conversation shows none of them.
		expect(f.host.thoughts("b")).toEqual([]);
		const before = f.published;
		await f.h.memory!.forget({
			conversationId: "ao",
			messageIds: ["user-a"],
			itemIds: [],
		});
		await settle();
		expect(f.host.thoughts("ao")).toEqual([]);
		expect(f.published).toBeGreaterThan(before);
	} finally {
		await f.close();
	}
});

test("forgetting in one conversation leaves another conversation's plan running", async () => {
	const pending = Promise.withResolvers<unknown>();
	const f = await agendaFixture({
		script: (kind: CallKind) => (kind === "plan" ? pending.promise : undefined),
	});
	try {
		await f.start();
		await f.user("a-source");
		await f.user("b-source", "b");
		await f.host.attend("b");
		await f.advance(1000);
		await waitFor(() => f.requests.length === 1);
		await f.h.memory!.forget({
			conversationId: "ao",
			messageIds: ["a-source"],
			itemIds: [],
		});
		expect(f.signals[0]!.aborted).toBe(false);
		pending.resolve(planNothing());
		await waitFor(() => !f.host.status("b").busy && f.host.status("b").tracked);
		await f.restart();
		expect(f.host.inspect("b")).not.toBeNull();
	} finally {
		pending.resolve(planNothing());
		await f.close();
	}
});

test("the reply's system holds the package's rules for the agenda, with the tools the host offers", async () => {
	const f = await agendaFixture();
	try {
		const base = f.host.conversationAgent.system().base;
		expect(base).toContain(agendaReplyRules());
		expect(base).toContain(
			"assignments の「質問がある」仕事の question か、この回の操作結果で質問を確認できたときだけ",
		);
		expect(base).toContain("進捗や過去の返事から担当の質問");
		expect(f.host.conversationAgent.system().facts).toContain(
			"start_preparation",
		);
		expect(base).not.toMatch(/\b(?:read_note|show_note)\b/u);
		// The way to a toolchain: the tools' own descriptions say how, the talk turn offers the two tools, and the facts
		// leave the making to them. The package's lines a tool's description or Eumenes' own rule already says are left out.
		// The rules of a scene (a quiet time, a return after a while, the notes) are not in every reply's system: they
		// come in `## Rules` when the state holds what they speak of (always-on-reply-state.test.ts).
		expect(base).not.toContain("whileAway");
		expect(base).not.toContain("【あなたの仕組み】");
		expect(base).not.toContain("【返事の仕方】");
		expect(base).not.toContain("kind=said");
		expect(f.host.conversationAgent.handsWork?.()).toBe(true);
		expect(f.host.conversationAgent.system().facts).toContain(
			"この返事では作らず担当へ頼みます",
		);
		// Eumenes' own persona and emotion rules stay outside the package's span.
		expect(base).not.toContain("【気持ちの絵文字】");
		await f.start();
		await f.user("user-a");
		const { toolDefinitions } = await replyWith(f, []);
		const notes = toolDefinitions[0]!.filter(({ name }) =>
			/^(?:note|read_note|show_note)$/u.test(name),
		);
		expect(notes).toHaveLength(1);
		expect(notes[0]!.name).toBe("note");
		expect(notes[0]!.description).toContain("read で本文を読む");
		expect(notes[0]!.description).toContain(
			"show は表示を頼まれたか了承されたメモを画面に開く",
		);
		expect(notes[0]!.parameters).toMatchObject({
			type: "object",
			additionalProperties: false,
			required: ["id", "action"],
			properties: {
				id: { type: "string" },
				action: { enum: ["read", "show"] },
			},
		});
		const preparation = toolDefinitions[0]!.filter(
			(tool) => tool.name === START_PREPARATION,
		);
		expect(preparation).toHaveLength(1);
		expect(preparation[0]?.parameters).toMatchObject({
			type: "object",
			additionalProperties: false,
			required: ["request", "askedByUser"],
			properties: {
				request: {
					type: "string",
					description:
						expect.stringContaining("利用者が今回、明示的に引き継いだ条件"),
				},
				askedByUser: { type: "boolean" },
			},
		});
	} finally {
		await f.close();
	}
});

test("a reply sees the agent's state, reads a note, asks for research and shows the note through the agent's tools", async () => {
	let planned = false;
	const f = await agendaFixture({
		media: imageFixture("success"),
		noteSavingPolls: 2,
		script: (kind: CallKind) => {
			if (kind === "plan" && !planned) {
				planned = true;
				return planResearch("user-a");
			}
			return kind === "plan" ? planNothing() : undefined;
		},
	});
	try {
		await f.start();
		await f.user("user-a");
		await f.advance(1000);
		await waitFor(() => f.host.inspect("ao")!.snapshot.notes.length === 1);
		const note = f.host.inspect("ao")!.snapshot.notes[0]!;
		await f.user("user-b");
		let pendingDisplays = 0;
		const { seen } = await replyWith(
			f,
			[
				{ name: "note", arguments: { id: note.id, action: "read" } },
				{
					name: "start_preparation",
					arguments: { request: "fixture follow-up", askedByUser: true },
				},
				{ name: "note", arguments: { id: note.id, action: "show" } },
			],
			{
				runId: "run-2",
				messageIds: ["user-b"],
				pendingDisplay: () => {
					pendingDisplays++;
				},
			},
		);
		// The first model call: the system, then the user's last message that starts with the agent's state.
		expect(seen[0]!.map((m) => m.role)).toEqual(["system", "user"]);
		// The state holds a note: the rule of the notes comes first, in `## Rules`.
		expect(seen[0]![1]!.content).toStartWith("## Rules\n- メモ（notes）");
		expect(seen[0]![1]!.content).toContain("\n\n## Agency\n<あなたの今の状態");
		expect(seen[0]![1]!.content).toContain(note.id);
		expect(seen[0]![1]!.content).toEndWith("\n\n## User\nfixture user");
		// The second: what the three tools answered.
		const tools = seen[1]!.filter((m) => m.role === "tool");
		expect(tools).toHaveLength(3);
		expect(tools[0]!.content).toContain("<メモ");
		expect(tools[0]!.content).toContain(note.title);
		expect(tools[1]!.content).toMatch(/^(accepted|queued)/u);
		expect(tools[2]!.content).toStartWith("shown");
		expect(pendingDisplays).toBe(1);
		const readOnly = await replyWith(
			f,
			[
				{ name: "note", arguments: { id: note.id, action: "show" } },
				{ name: "show_note", arguments: { id: note.id } },
				{ name: "note", arguments: { id: note.id, action: "read" } },
			],
			{ readOnly: true, runId: "read-only-note" },
		);
		expect(readOnly.offered[0]).toEqual(["note"]);
		expect(readOnly.toolDefinitions[0]![0]!.parameters).toMatchObject({
			properties: { action: { const: "read" } },
		});
		const readOnlyResults = readOnly.seen[1]!.filter(
			(m) => m.role === "tool",
		).map((m) => m.content);
		expect(readOnlyResults).toEqual([
			"refused: read_only",
			"refused: read_only",
			expect.stringContaining(note.title),
		]);
		expect(
			f.host
				.inspect("ao")!
				.snapshot.agent.items.some(
					(i) => i.text === "fixture follow-up" && i.requested,
				),
		).toBe(true);
		// The note is shown once the reply is adopted (its message appears): it becomes a document of the Markdown
		// domain, carried by one message per reply and note, never an `agency:` line, and kept out of what the model
		// is told and what memory learns from. The note's text is in the document, not in the conversation.
		const shownNotes = () =>
			f.h.conversation
				.get("ao")
				.messages.filter((m) => m.id.startsWith("agency-note:"));
		expect(shownNotes()).toHaveLength(0);
		const adopt = async () => {
			await f.h.store.write((db) =>
				f.h.conversation.appendInTransaction(db, {
					id: "answer-2",
					conversationId: "ao",
					role: "assistant",
					text: "fixture answer",
					runId: "run-2",
					createdAt: new Date(f.now).toISOString(),
				}),
			);
			await settle();
		};
		await adopt();
		// The document is still being saved: nothing is shown yet.
		await f.advance(500);
		expect(shownNotes()).toHaveLength(0);
		await f.advance(500);
		await waitFor(() => shownNotes().length === 1);
		expect(shownNotes()[0]!.text).toBe(
			[note.title, note.summary].filter(Boolean).join("\n"),
		);
		// Every note is a document (the one shown, and those nobody asked to see); only the shown one is linked.
		expect(f.documents.started.map((d) => d.id).sort()).toEqual(
			f.host
				.inspect("ao")!
				.snapshot.notes.map((n) => `doc-${n.id}`)
				.sort(),
		);
		expect(f.documents.started).toContainEqual({
			id: `doc-${note.id}`,
			title: note.title,
			markdown: note.markdown,
		});
		expect(f.documents.links).toEqual([
			{
				messageId: shownNotes()[0]!.id,
				uri: `eumenes://markdown.document/generated-doc-${note.id}`,
				label: note.title,
			},
		]);
		expect(
			f.h.store.read((db) =>
				f.deps.memory.isBlockedInTransaction!(db, shownNotes()[0]!.id),
			),
		).toBe(true);
		expect(shownNotes()[0]!.id).toEndWith(`:run-2:${note.id}`);
	} finally {
		await f.close();
	}
});

/** A reply whose model calls are scripted: `onCall` may do things (the user typing) before a call answers. */
async function steered(
	f: Awaited<ReturnType<typeof agendaFixture>>,
	onCall: (n: number) => Promise<void>,
	runId = "run-steer",
	host: Pick<typeof f.host, "conversationAgent"> = f.host,
) {
	let call = 0;
	const seen: Array<{ role: string; content: string }[]> = [];
	await host.conversationAgent.respond({
		run: { conversationId: "ao", runId, messageIds: ["user-a"] },
		messages: [
			{ role: "system", content: "fixture system" },
			{ role: "user", content: "## User\nfixture user-a" },
		],
		chat: {
			async complete(request) {
				call++;
				seen.push(request.messages.map((m) => ({ ...m })));
				await onCall(call);
				return call === 1
					? {
							text: "",
							toolCalls: [
								{
									id: "c1",
									name: "set_quiet",
									arguments: JSON.stringify({
										scope: "speech",
										kind: "said",
										minutes: 1,
									}),
								},
							],
						}
					: { text: "fixture answer", toolCalls: [] };
			},
		},
		tools: { tools: [], call: async () => ({ content: "host" }) },
		signal: new AbortController().signal,
		onDelta: () => {},
		maxToolCalls: 0,
	});
	return seen;
}

test("words sent while a reply is written reach its next model call and are answered by that reply", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		await f.user("user-a");
		const seen = await steered(f, async (n) => {
			// The user writes during the first model call (the tool call follows) and again during the last.
			if (n === 1) await f.user("user-b", "ao", "fixture steer words");
			if (n === 2) await f.user("user-c", "ao", "fixture too late");
		});
		expect(seen).toHaveLength(2);
		expect(
			seen[0]!.some((m) => m.content.includes("fixture steer words")),
		).toBe(false);
		const second = seen[1]!;
		const given = second.find((m) => m.content.includes("fixture steer words"));
		expect(given?.role).toBe("user");
		expect(given?.content).toStartWith(ADDED_WORDS_MARK);
		// The words sent during the last call were not given: they get a reply of their own.
		expect(second.some((m) => m.content.includes("fixture too late"))).toBe(
			false,
		);
		const taken = f.h.store.read((db) =>
			f.host.dialoguePort.steeredInTransaction!(db, "run-steer"),
		);
		expect(taken).toEqual(["user-b"]);
	} finally {
		await f.close();
	}
});

test("without a steering inbox the words wait for a reply of their own", async () => {
	const f = await agendaFixture({ steering: false });
	try {
		await f.start();
		await f.user("user-a");
		const seen = await steered(f, async (n) => {
			if (n === 1) await f.user("user-b", "ao", "fixture steer words");
		});
		expect(
			seen[1]!.some((m) => m.content.includes("fixture steer words")),
		).toBe(false);
		expect(
			f.h.store.read((db) =>
				f.host.dialoguePort.steeredInTransaction!(db, "run-steer"),
			),
		).toEqual([]);
	} finally {
		await f.close();
		await settle();
	}
});

test("words a forgotten message left are not given to a reply", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		await f.user("user-a");
		const seen = await steered(f, async (n) => {
			if (n === 1) {
				await f.user("user-b", "ao", "fixture steer words");
				await f.h.memory!.forget({
					conversationId: "ao",
					messageIds: ["user-b"],
					itemIds: [],
				});
			}
		});
		expect(
			seen[1]!.some((m) => m.content.includes("fixture steer words")),
		).toBe(false);
	} finally {
		await f.close();
	}
});

test("the rebuilding host forwards what a steered reply took, so the settle sees it", async () => {
	const f = await agendaFixture();
	const host = createRebuildingAgencyHost(f.deps);
	try {
		await host.recover();
		host.start();
		await host.attend("ao");
		await f.user("user-a");
		await steered(
			f,
			async (n) => {
				if (n === 1) await f.user("user-b", "ao", "fixture steer words");
			},
			"run-switch",
			host,
		);
		expect(
			f.h.store.read((db) =>
				host.dialoguePort.steeredInTransaction!(db, "run-switch"),
			),
		).toEqual(["user-b"]);
	} finally {
		await host.close();
		await f.close();
	}
});

test("words that are not the user's own (a scheduled prompt) are not given to a reply", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		await f.user("user-a");
		const seen = await steered(f, async (n) => {
			if (n === 1) {
				await f.user("user-sched", "ao", "fixture scheduled prompt");
				await f.h.store.write((db) =>
					f.h.memory!.blockMessagesInTransaction(db, {
						conversationId: "ao",
						messageIds: ["user-sched"],
						reason: "scheduled_prompt",
					}),
				);
			}
		});
		expect(
			seen[1]!.some((m) => m.content.includes("fixture scheduled prompt")),
		).toBe(false);
	} finally {
		await f.close();
	}
});

test("a reply is given the agent's state and tools whatever turn it answers, and its input rests on what it was given", async () => {
	const media = imageFixture("success");
	let planned = false;
	const f = await agendaFixture({
		media,
		script: (kind: CallKind) => {
			if (kind === "plan" && !planned) {
				planned = true;
				return planResearch("user-a");
			}
			return kind === "plan" ? planNothing() : undefined;
		},
	});
	try {
		await f.start();
		await f.user("user-a");
		await f.advance(1000);
		await waitFor(() => f.host.inspect("ao")!.snapshot.notes.length === 1);
		// A turn that answers a notice, not the user's words: no message ids, still the state and the tools.
		const { seen, offered } = await replyWith(f, [], {
			runId: "run-notice",
			messageIds: [],
		});
		expect(seen[0]![1]!.content).toContain("## Agency\n<あなたの今の状態");
		expect(offered[0]).toEqual(
			expect.arrayContaining(["start_preparation", "note", "set_quiet"]),
		);
		// What it was given rests in its input, complete while the note's sources stand.
		const given = () =>
			f.h.store.read((db) =>
				f.host.dialoguePort.replyInputInTransaction!(db, "run-notice"),
			);
		expect(given()?.complete).toBe(true);
		expect(given()?.sources).toContain("user-a");
		// Forgotten meanwhile: the reply is not adopted over it.
		await f.h.memory!.forget({
			conversationId: "ao",
			messageIds: ["user-a"],
			itemIds: [],
		});
		expect(given()?.complete).toBe(false);
	} finally {
		await f.close();
	}
});

test("a note the full list lets go for a newer one is not a forgotten one: the reply given it stays whole, until the words it read are forgotten", async () => {
	const planned = new Set<string>();
	// The second research is held until the reply is being written.
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let turns = 0;
	const f = await agendaFixture({
		webNote: {
			turn: async () => {
				if (++turns > 1) await gate;
				return {
					text: "題: fixture note\n要約: fixture summary\n---\nfixture body",
					searches: 1,
					usage: null,
				};
			},
		},
		script: (kind: CallKind, request) => {
			if (kind !== "plan") return undefined;
			for (const ref of ["user-a", "user-b"])
				if (!planned.has(ref) && request.prompt.includes(ref)) {
					planned.add(ref);
					return {
						add: [
							{
								kind: "research",
								text: `fixture picture of ${ref}`,
								refs: [ref],
								value: 5,
								reason: "fixture",
								topic: ref,
							},
						],
						drop: [],
						focus: ref,
					};
				}
			return planNothing();
		},
	});
	const notes = () => f.host.inspect("ao")!.snapshot.notes;
	try {
		await f.start();
		await f.user("user-a");
		await f.advance(1000);
		await waitFor(() => notes().length === 1);
		// The list is full: the checkpoint holds as many notes of the first research as the list keeps.
		await f.host.close();
		await f.h.store.write((db) => {
			const row = db
				.query(
					"SELECT snapshot_json FROM dialogue_agency_state WHERE conversation_id='ao'",
				)
				.get() as { snapshot_json: string };
			const snapshot = JSON.parse(row.snapshot_json) as AgendaHostSnapshot;
			const [note] = snapshot.notes;
			snapshot.notes = Array.from({ length: NOTES_KEPT }, (_, i) => ({
				...note!,
				id: `full-${i}`,
				at: note!.at + i,
			}));
			db.query(
				"UPDATE dialogue_agency_state SET snapshot_json=? WHERE conversation_id='ao'",
			).run(JSON.stringify(snapshot));
			// Each note's body and inputs are a row of their own beside the checkpoint.
			for (const copy of snapshot.notes)
				db.query(
					`INSERT INTO dialogue_agency_notes(conversation_id,note_id,body,inputs_json,made_at)
					SELECT conversation_id,?,body,inputs_json,? FROM dialogue_agency_notes WHERE conversation_id='ao' AND note_id=?`,
				).run(copy.id, copy.at, note!.id);
		});
		await f.restart();
		expect(notes()).toHaveLength(NOTES_KEPT);
		// A research is under way when a reply is written; the reply is given the notes, the oldest among them.
		await f.user("user-b");
		await waitFor(async () => {
			await f.advance(1000);
			return turns === 2;
		});
		await replyWith(f, [], { runId: "run-full", messageIds: [] });
		const given = () =>
			f.h.store.read((db) =>
				f.host.dialoguePort.replyInputInTransaction!(db, "run-full"),
			);
		expect(given()?.complete).toBe(true);
		// The research comes back before the reply is adopted: its note takes the place of the oldest one.
		release();
		await waitFor(async () => {
			await f.advance(1000);
			return notes().some((n) => n.refs.includes("user-b"));
		});
		expect(notes()).toHaveLength(NOTES_KEPT);
		expect(notes().some((n) => n.id === "full-0")).toBe(false);
		// The reply is not written again for it.
		expect(given()?.complete).toBe(true);
		// The words the old note read are forgotten: now the reply does rest on something gone.
		await f.h.memory!.forget({
			conversationId: "ao",
			messageIds: ["user-a"],
			itemIds: [],
		});
		expect(given()?.complete).toBe(false);
	} finally {
		release();
		await f.close();
	}
}, 30_000);
