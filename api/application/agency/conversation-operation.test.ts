import { expect, test } from "bun:test";
import type { ConversationAgentPort } from "../../domains/dialogue";
import { testConversationAgent } from "../../domains/dialogue/test/conversation-agent.fixture";
import { choice, setup } from "../../domains/dialogue/test/generation.fixture";
import { PRINCIPAL, PROFILE_SCOPE } from "../../domains/memory/contracts";
import { waitFor } from "../../infrastructure/wait-for";
import { agendaFixture, replyWith } from "./always-on.fixture";
import { respondToOperation } from "./conversation-operation-reply";

test("the structured decision records a goal through memory once and checks its quote and fields", async () => {
	let attempts = 0;
	const agent: ConversationAgentPort = {
		...testConversationAgent,
		operationContext: () => ({ goalRegistration: true, notes: [] }),
		async respond(input) {
			expect(input.operation?.action).toBe("record_goal");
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
			h.state.steps.push(choice(bad), choice(bad));
			const run = await h.say(text);
			expect(h.state.stewardRequests).toHaveLength(0);
			expect(h.dialogue.answerText(run.id)).toBe(
				"この発言から着手する内容を確定できませんでした。",
			);
		}
		h.state.steps.push(choice(record));
		h.state.acceptAllowed = false;
		const modelCalls = h.state.calls.length;
		const run = await h.say(text);
		expect(attempts).toBe(2);
		expect(h.state.calls.length - modelCalls).toBe(1);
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
	} finally {
		await f.close();
	}
}, 30_000);
