import { expect, test } from "bun:test";
import { DEFAULT_QUIET_MIN } from "eumenes-agency/agenda";
import type { ConversationAgentPort } from "../../domains/dialogue";
import { runSchema } from "../../domains/dialogue/contracts";
import { testConversationAgent } from "../../domains/dialogue/test/conversation-agent.fixture";
import {
	choice,
	handoff,
	sectionLines,
	setup,
} from "../../domains/dialogue/test/generation.fixture";
import { PRINCIPAL, PROFILE_SCOPE } from "../../domains/memory/contracts";
import {
	createStewardService,
	migrations as stewardMigrations,
} from "../../domains/steward";
import { createFakeInference } from "../../domains/steward/test/steward.fixture";
import { wav } from "../../domains/voice-dialogue/test/settings-voice.fixture";
import { waitFor } from "../../infrastructure/wait-for";
import { agendaFixture, composeSay, replyWith } from "./always-on.fixture";
import { respondToOperation } from "./conversation-operation-reply";

test("a mistaken goal receipt is taken back only with a grounded memory, which reaches the next turn", async () => {
	let steward: ReturnType<typeof createStewardService>;
	const h = await setup({
		memory: true,
		extraMigrations: [...stewardMigrations],
		conversationAgent: { ...testConversationAgent, handsWork: () => false },
		steward: {
			requestInTransaction: (db, input) =>
				steward.requestInTransaction(db, input),
			reclassifyGoalInTransaction: (db, input) =>
				steward.reclassifyGoalInTransaction(db, input),
			runEndedInTransaction() {},
			excludedInTransaction: () => false,
			targetRequestInTransaction() {},
			hasPendingForgetInTransaction: () => false,
			takeUnresolvedTargetsInTransaction: () => [],
		},
	});
	try {
		steward = createStewardService({
			store: h.store,
			conversation: h.conversation,
			continuity: h.continuity,
			memory: h.memory!,
			queue: h.queue,
			inference: createFakeInference().port,
			conversationOnLarm: () => false,
			foregroundActive: () => false,
			runStateOf: () => "completed",
			clock: () => new Date().toISOString(),
			nowMs: () => Date.now(),
			newId: () => crypto.randomUUID(),
			restMs: () => 10_000,
		});
		const fact = "青凪町に住んでいる";
		const correction = "いや、目標じゃないんだよな。";
		const call = (args: Record<string, unknown>) => ({
			calls: [{ name: "memory", args }],
		});
		h.state.steps.push(
			choice({ choice: "reply" }),
			call({ action: "record_goal", what: fact }),
			{ text: "目標の記録を受け付けました。" },
		);
		const original = await h.say(`${fact}ことを覚えておいてください。`);
		const repair = {
			action: "repair_goal_memory",
			what: "住まい",
			text: fact,
			recordKind: "personal_fact",
			semanticKey: "home.residence",
			quote: fact,
			correctionQuote: correction,
		};
		h.state.steps.push(
			choice({ choice: "reply" }),
			call({ ...repair, quote: "別の町に住んでいる" }),
			call(repair),
			{ text: "住まいとして覚えました。" },
		);
		await h.say(correction);
		const toolResults = h.state.calls
			.at(-1)!
			.messages.filter((message) => (message.role as string) === "tool")
			.slice(-2)
			.map((message) => JSON.parse(message.content));
		expect(toolResults).toMatchObject([
			{ accepted: false, reason: "quote_mismatch" },
			{ accepted: true, goalReceiptCancelled: true },
		]);
		expect(h.memory!.list()).toMatchObject([
			{
				text: fact,
				kind: "personal_fact",
				origin: "user_confirmed",
				sourceMessageIds: [original.inputMessageId],
			},
		]);
		h.state.steps.push(choice({ choice: "reply" }), { text: "青凪町です。" });
		const next = await h.say("私の住まいはどこですか？");
		expect(
			h.state.calls
				.at(-1)!
				.messages.flatMap((message) => sectionLines(message.content, "Memory"))
				.join("\n"),
		).toContain(fact);
		expect(h.dialogue.answerText(next.id)).toBe("青凪町です。");
	} finally {
		await h.close();
	}
});

test.each(["text", "voice"] as const)(
	"an explicit request for quiet stops proactive speech without a separate reply call (%s)",
	async (source) => {
		const text = "しばらくだまってて";
		const line = "話しかけを再開しました。";
		const conversationId = "main";
		let sourceId = "";
		let planned = false;
		let replies = 0;
		const f = await agendaFixture({
			connectAssignments: true,
			routeWork: true,
			dialogue: { voiceText: text },
			script(kind, request) {
				if (kind === "compose") return composeSay(line);
				if (
					kind !== "plan" ||
					planned ||
					!sourceId ||
					!request.prompt.includes(sourceId)
				)
					return;
				planned = true;
				return {
					add: [
						{
							kind: "talk",
							text: line,
							refs: [sourceId],
							value: 5,
							reason: "fixture",
							topic: "fixture",
						},
					],
					drop: [],
					focus: "",
				};
			},
			harness: {
				structuredResponse(messages) {
					const input = JSON.parse(messages.at(-1)!.content);
					if (input.user !== text) return;
					return input.conversationOperations?.quietSpeech
						? { choice: "quiet_speech", authority: text }
						: { choice: "reply" };
				},
				parent() {
					replies++;
					return "承知しました。";
				},
			},
		});
		try {
			await f.start();
			await f.host.attend(conversationId);
			const startedAt = f.now;
			const { dialogue, voice } = f.h;
			let runId: string;
			if (source === "voice") {
				const sessionId = crypto.randomUUID();
				const utteranceId = crypto.randomUUID();
				voice.start(sessionId, 1);
				await voice.accept(sessionId, 1, 1, utteranceId, wav());
				await waitFor(() => voice.get(utteranceId)?.status === "input_ready");
				await voice.commit(utteranceId, voice.get(utteranceId)!.revision);
				await waitFor(() => voice.get(utteranceId)?.status === "ready");
				const turn = voice.get(utteranceId)!;
				runId = turn.runId!;
				for (const chunk of turn.audioChunks) {
					voice.takeAudio(utteranceId, chunk.index);
					await voice.played(utteranceId, chunk.index);
				}
			} else {
				const response = await f.h.request("/api/runs", {
					conversationId,
					requestId: crypto.randomUUID(),
					text,
				});
				expect(response.status).toBe(202);
				runId = runSchema.parse(await response.json()).id;
			}
			const run = await dialogue.waitForTerminal(runId);
			expect(run?.status).toBe("completed");
			sourceId = run!.inputMessageId;
			const quiet = () => f.host.inspect(conversationId)!.snapshot.agent.quiet;
			expect(quiet()).toEqual({
				speechUntil: startedAt + DEFAULT_QUIET_MIN * 60_000,
				allUntil: null,
			});
			expect(replies).toBe(0);
			expect(dialogue.answerText(runId)).toContain("話しかけを控えます");

			await f.advance(11 * 60_000);
			await waitFor(
				() => f.host.status(conversationId).counts.openIntents === 1,
			);
			const speech = () =>
				f.h.conversation
					.get(conversationId)
					.messages.filter((m) => m.id.startsWith("agency:"));
			expect(f.calls("compose")).toHaveLength(0);
			expect(speech()).toHaveLength(0);

			await f.user("quiet-ended", conversationId, "戻りました。");
			expect(quiet().speechUntil).toBeNull();
			await waitFor(async () => {
				await f.advance(1000);
				return speech().some((m) => m.text === line);
			});
		} finally {
			await f.close();
		}
	},
	30_000,
);

test("the structured decision records a goal through memory once and checks its quote and fields", async () => {
	let attempts = 0;
	const agent: ConversationAgentPort = {
		...testConversationAgent,
		operationContext: () => ({ goalRegistration: true, notes: [] }),
		async respond(input) {
			if (!input.operation) return testConversationAgent.respond(input);
			expect(input.operation.action).toBe("record_goal");
			attempts++;
			const { text, ended, calls, operationApplied } = await respondToOperation(
				{ ...input, emotion: false },
				input.operation!,
			);
			return { text, ended, calls, operationApplied };
		},
	};
	const h = await setup({
		conversationAgent: agent,
		agency: {
			servesRepliesInTransaction: () => true,
			assignWorkInTransaction() {
				throw new Error("unexpected_assignment");
			},
		},
	});
	try {
		const text = "週に3回歩く目標を覚えておいて。";
		const record = {
			choice: "record_goal",
			authority: text,
			what: "週に3回歩く",
		};
		for (const bad of [
			{ ...record, authority: "別の依頼" },
			{ ...record, slot: 2 },
		]) {
			h.state.steps.push(handoff, choice(bad), choice(bad));
			const run = await h.say(text);
			expect(h.state.stewardRequests).toHaveLength(0);
			expect(h.dialogue.answerText(run.id)).toBe(
				"この発言から着手する内容を確定できませんでした。",
			);
		}
		h.state.steps.push(handoff, choice(record));
		h.state.acceptAllowed = false;
		const modelCalls = h.state.calls.length;
		const run = await h.say(text);
		expect(attempts).toBe(2);
		expect(
			h.state.calls.slice(modelCalls).map((c) => !!c.session?.outputSchema),
		).toEqual([false, true]);
		expect(h.state.stewardRequests).toEqual([
			expect.objectContaining({
				kind: "goal",
				what: record.what,
				sourceRef: run.inputMessageId,
			}),
		]);
		expect(h.dialogue.answerText(run.id)).toBe("目標の記録を受け付けました。");
	} finally {
		await h.close();
	}
});

test("structured registration, note reading and note display reach the goal store and the conversation", async () => {
	let decision: Record<string, unknown> = {};
	const readReplies: string[] = [];
	const textOfNote = "入口は東門です。";
	const f = await agendaFixture({
		connectAssignments: true,
		routeWork: true,
		goals: {},
		webNote: {
			turn: async () => ({
				text: `題: 見学メモ\n要約: 入場方法。\n---\n${textOfNote}`,
				searches: 1,
				usage: null,
			}),
		},
		harness: {
			structuredResponse(messages) {
				const input = JSON.parse(messages.at(-1)!.content);
				if ("conversationOperations" in input)
					return { ...decision, authority: input.user };
			},
			parent(messages) {
				const note = messages.at(-1);
				expect(note?.role).toBe("tool");
				expect(note?.content).toContain(textOfNote);
				readReplies.push(textOfNote);
				return textOfNote;
			},
		},
	});
	try {
		await f.start();
		const request = "見学の入り方を調べてください。";
		await f.user("user-a", "ao", request);
		await replyWith(f, [
			{ name: "start_preparation", arguments: { request, askedByUser: true } },
		]);
		await waitFor(async () => {
			await f.advance(1000);
			return f.host.inspect("ao")!.snapshot.notes.length === 1;
		});
		const noteId = f.host.inspect("ao")!.snapshot.notes[0]!.id;
		async function say(text: string, selected: Record<string, unknown>) {
			decision = selected;
			const run = await f.h.dialogue.submit({
				conversationId: "ao",
				requestId: crypto.randomUUID(),
				text,
			});
			await waitFor(() =>
				["completed", "failed"].includes(f.h.dialogue.get(run.id)!.status),
			);
			expect(f.h.dialogue.get(run.id)?.status).toBe("completed");
			return run;
		}
		const goal = "毎月一冊読む";
		const registered = await say(
			`正式な目標として3番に「${goal}」を登録して。`,
			{ choice: "goal_register", desiredState: goal, slot: 3 },
		);
		expect(f.h.dialogue.answerText(registered.id)).toBe("目標を登録しました。");
		expect(
			f
				.goalStore!.list({ principal: PRINCIPAL, scopeKeys: [PROFILE_SCOPE] })
				.find(({ slot }) => slot === 3)?.goal?.desiredState,
		).toBe(goal);

		const read = await say("見学メモを読んで入口を教えて。", {
			choice: "note_read",
			noteId,
		});
		expect(f.h.dialogue.answerText(read.id)).toBe(textOfNote);
		expect(readReplies).toEqual([textOfNote]);
		expect(f.documents.links).toHaveLength(0);

		const show = await say("そのメモを画面で開いて。", {
			choice: "note_show",
			noteId,
		});
		expect(f.h.dialogue.get(show.id)?.answerMessageId).toBeNull();
		expect(readReplies).toEqual([textOfNote]);
		expect(f.documents.links).toContainEqual(
			expect.objectContaining({
				messageId: expect.stringContaining(`:${show.id}:${noteId}`),
			}),
		);

		f.deps.noteDocuments.linkInTransaction = () => {
			throw new Error("resources_unavailable");
		};
		const failed = await say("もう一度画面で開いて。", {
			choice: "note_show",
			noteId,
			screenOnly: true,
		});
		expect(f.h.dialogue.answerText(failed.id)).toBeTruthy();
		expect(f.h.dialogue.answerScreenOnly(failed.id)).toBe(true);
		expect(f.documents.links).toHaveLength(1);

		const question = "どの目標を登録しますか？";
		const clarified = await say("画面だけで確認しながら、目標を登録したい。", {
			choice: "clarify_operation",
			say: question,
			screenOnly: true,
		});
		expect(f.h.dialogue.answerText(clarified.id)).toBe(question);
		expect(f.h.dialogue.answerScreenOnly(clarified.id)).toBe(true);

		// Reading or showing the note must not reset the age of the research.
		const created = f.host
			.inspect("ao")!
			.snapshot.notes.find((n) => n.id === noteId)!.at;
		const age = () =>
			f.host.conversationAgent.operationContext!("ao")?.notes.find(
				(n) => n.id === noteId,
			)?.madeMinutesAgo;
		await f.advance(created + 3_600_000 - 1 - f.now);
		expect(age()).toBe(59);
		await f.advance(1);
		expect(age()).toBe(60);
	} finally {
		await f.close();
	}
}, 30_000);
