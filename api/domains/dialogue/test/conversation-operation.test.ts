import { handoff } from "./generation.fixture";
import { expect, test } from "bun:test";
import { SET_QUIET } from "eumenes-agency/agenda";
import { waitFor } from "../../../infrastructure/wait-for";
import type { ConversationAgentPort } from "../contracts";
import { workIntake } from "../repository/work-intake";
import { testConversationAgent } from "./conversation-agent.fixture";
import { choice, setup } from "./generation.fixture";

const noteId = "visit";
const notes = [
	{ id: noteId, title: "見学メモ", summary: "入口", madeMinutesAgo: 5 },
];
const agency = {
	servesRepliesInTransaction: () => true,
	assignWorkInTransaction() {
		throw new Error("unexpected_assignment");
	},
};

function operationFixture(respond: ConversationAgentPort["respond"]) {
	return setup({
		agency,
		conversationAgent: {
			...testConversationAgent,
			operationContext: () => ({ goalRegistration: true, notes }),
			respond,
		},
	});
}

test("a greeting after a completed quiet request receives a reply with no pending proposal", async () => {
	const receipt = "しばらく、こちらからの話しかけを控えます。";
	const h = await setup({
		agency,
		conversationAgent: {
			...testConversationAgent,
			operationContext: () => ({
				goalRegistration: false,
				notes: [],
				quietSpeech: true,
			}),
			async respond(input) {
				if (!input.operation) return testConversationAgent.respond(input);
				expect(input.operation).toEqual({ action: "quiet_speech" });
				return {
					text: receipt,
					ended: false,
					operationApplied: true,
					calls: [
						{
							name: SET_QUIET,
							arguments: '{"scope":"speech","kind":"asked"}',
							content: "done:",
						},
					],
				};
			},
		},
	});
	try {
		const greeting = "おはようございます。";
		const request = `${greeting}しばらく私に話しかけないでください。`;
		const stop = choice({ choice: "quiet_speech", authority: request });
		h.state.steps.push(handoff, stop);
		const previous = await h.say(request);
		const callStart = h.state.calls.length;
		h.state.steps.push(handoff, stop, choice({ choice: "reply" }), {
			text: greeting,
		});
		const run = await h.say(greeting);
		const [, first, repair] = h.state.calls.slice(callStart);
		const intake = JSON.parse(first!.messages.at(-1)!.content);
		expect(intake.user).toBe(greeting);
		expect(intake.proposalRef).toBeUndefined();
		expect(intake.history).toContainEqual(
			expect.objectContaining({
				id: previous.answerMessageId,
				text: intake.previousAction,
			}),
		);
		expect(JSON.parse(repair!.messages.at(-1)!.content)).toMatchObject({
			user: greeting,
			repair: "authority_quote_mismatch",
		});
		expect(h.dialogue.answerText(previous.id)).toBe(receipt);
		expect(h.dialogue.answerText(run.id)).toBe(greeting);
		expect(h.store.read((db) => workIntake(db, run.id))).toBeNull();
	} finally {
		await h.close();
	}
});

test("a screen-only note answer keeps every streamed fragment out of speech", async () => {
	const answering = Promise.withResolvers<void>();
	const finish = Promise.withResolvers<void>();
	const text = "見学メモを読んで、画面だけで入口を教えて。";
	const answer = "入口は東門です。見学日程も確認しましょうか？";
	const h = await operationFixture(async (input) => {
		if (!input.operation) return testConversationAgent.respond(input);
		expect(input.operation).toEqual({ action: "note_read", id: noteId });
		input.onDelta(answer);
		answering.resolve();
		await finish.promise;
		return { text: answer, ended: false, operationApplied: true };
	});
	let unsubscribe = () => {};
	try {
		h.state.steps.push(
			handoff,
			choice({
				choice: "note_read",
				noteId,
				authority: text,
				screenOnly: true,
			}),
		);
		const run = await h.dialogue.submit({
			conversationId: "main",
			requestId: crypto.randomUUID(),
			text,
		});
		const streamed: string[] = [];
		unsubscribe = h.dialogue.subscribeAnswerStream(run.id, (body) => {
			if (body.text) streamed.push(body.text);
		});
		await answering.promise;
		finish.resolve();
		const completed = await h.dialogue.waitForTerminal(run.id);
		expect(completed?.status).toBe("completed");
		expect(streamed).toEqual([]);
		expect(h.dialogue.answerScreenOnly(run.id)).toBe(true);
		expect(h.dialogue.answerText(run.id)).toBe(answer);
		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "分かりました。",
		});
		await h.say("はい、確認してください。");
		expect(
			JSON.parse(h.state.calls.at(-2)!.messages.at(-1)!.content).proposalRef,
		).toBe(completed?.answerMessageId);
	} finally {
		unsubscribe();
		finish.resolve();
		await h.close();
	}
});

test("a correction after selection prevents the saved operation from writing", async () => {
	let responding = false;
	const execute = Promise.withResolvers<void>();
	const h = await operationFixture(async (input) => {
		if (!input.operation) return testConversationAgent.respond(input);
		expect(input.operation?.action).toBe("record_goal");
		responding = true;
		await execute.promise;
		await input.tools.call(
			{
				id: "record",
				name: "memory",
				arguments: JSON.stringify(input.operation),
			},
			input.signal,
		);
		return { text: "受付", ended: false, operationApplied: true };
	});
	try {
		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "分かりました。",
		});
		const { inputMessageId: id } = await h.say("目標は週3回歩くことです。");
		const text = "その目標を覚えておいて。";
		h.state.steps.push(
			handoff,
			choice({
				choice: "record_goal",
				authority: text,
				what: "週3回歩く",
				contextRefs: [id],
			}),
		);
		const run = await h.dialogue.submit({
			conversationId: "main",
			requestId: crypto.randomUUID(),
			text,
		});
		await waitFor(() => responding);
		expect(h.store.read((db) => workIntake(db, run.id))).toMatchObject({
			state: "ready",
		});
		await h.conversation.correct({ messageId: id, text: "週1回歩く" });
		execute.resolve();
		const done = await h.dialogue.waitForTerminal(run.id);
		expect(done?.error).toBe("work_intake_source_changed");
		expect(h.state.stewardRequests).toHaveLength(0);
		expect(h.dialogue.answerText(run.id)).toBeNull();
	} finally {
		execute.resolve();
		await h.close();
	}
});

test("stopping a reply cancels a planned note display before publication", async () => {
	const preparing = Promise.withResolvers<void>();
	const finish = Promise.withResolvers<void>();
	let published = false;
	const h = await operationFixture(async (input) => {
		if (!input.operation) return testConversationAgent.respond(input);
		expect(input.operation).toEqual({ action: "note_show", id: noteId });
		preparing.resolve();
		await finish.promise;
		return {
			text: "",
			ended: false,
			operationApplied: true,
			prepareSilentOutput: async () => () => (published = true),
		};
	});
	try {
		const text = "見学メモを開いて。";
		h.state.steps.push(
			handoff,
			choice({ choice: "note_show", noteId, authority: text }),
		);
		const run = await h.dialogue.submit({
			conversationId: "main",
			requestId: crypto.randomUUID(),
			text,
		});
		await preparing.promise;
		expect((await h.dialogue.stopReply(run.id))?.status).toBe("cancelled");
		finish.resolve();
		expect((await h.dialogue.waitForTerminal(run.id))?.status).toBe(
			"cancelled",
		);
		expect(published).toBe(false);
	} finally {
		finish.resolve();
		await h.close();
	}
});
