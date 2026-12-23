import { expect, test } from "bun:test";
import { defaults } from "../../settings";
import { workIntake } from "../repository/work-intake";
import { agencyWith, choice, setup } from "./generation.fixture";

const input = (text: string) => ({
	requestId: crypto.randomUUID(),
	conversationId: "main",
	text,
});
const projects = { ongoing: true, awaitingAnswer: false };
const agency = agencyWith({
	servesRepliesInTransaction: () => true,
	assignWorkInTransaction: () => {
		throw new Error("unexpected_work");
	},
});

for (const codex of [false, true]) {
	test(`one shared intake and one reply, prepared threads=${codex}`, async () => {
		const h = await setup({
			settings: defaults({}),
			agency,
			...(codex && { codexThread: () => "test-thread" }),
		});
		try {
			const sent = input("少しお話ししよう");
			h.state.steps.push(
				choice(codex ? { decision: { reply: true } } : { choice: "reply" }),
				{ text: "はい、話しましょう。" },
			);
			const opening = await h.dialogue.openingIntent(
				sent,
				projects,
				new AbortController().signal,
			);
			expect(h.conversation.get("main").messages).toHaveLength(0);
			if (opening.project) throw new Error("unexpected_project");
			const run = await h.dialogue.submit(sent, undefined, opening.adopt);
			const final = await h.dialogue.waitForTerminal(run.id, {
				timeoutMs: 2000,
			});
			expect(final?.status).toBe("completed");
			expect(h.dialogue.answerText(run.id)).toBe("はい、話しましょう。");
			expect(h.state.calls).toHaveLength(2);
			expect(h.state.calls[0]!.session?.outputSchema).toBeDefined();
			expect(h.state.calls[1]!.session?.outputSchema).toBeUndefined();
			expect(h.state.calls.map((c) => c.session?.codexStage)).toEqual(
				codex ? ["intake", "reply"] : [undefined, undefined],
			);
			if (codex) {
				const intake = h.state.captures.find((c) =>
					c.subject.startsWith("intake:"),
				);
				expect(intake).toBeDefined();
				expect(h.state.calls[1]!.session?.codexIntakeRequestId).toBe(
					"req:" + intake!.subject,
				);
				const next = input("その案件について聞きたいです");
				h.state.steps.push(
					choice({ decision: { project: { authority: next.text } } }),
				);
				const follow = await h.dialogue.openingIntent(
					next,
					projects,
					new AbortController().signal,
				);
				expect(follow.project).toBeTrue();
				expect(h.state.calls[2]!.session?.cloudOutputSchema).toEqual(
					h.state.calls[0]!.session?.cloudOutputSchema,
				);
				expect(h.conversation.get("main").messages).toHaveLength(2);
			}
		} finally {
			await h.close();
		}
	});
	test(`project uses only current authority, prepared threads=${codex}`, async () => {
		const h = await setup({
			settings: defaults({}),
			agency,
			...(codex && { codexThread: () => "test-thread" }),
		});
		try {
			const sent = input("この案件の続きです");
			const authority = sent.text;
			h.state.steps.push(
				choice(
					codex
						? { decision: { project: { authority } } }
						: { choice: "project", authority },
				),
			);
			const opening = await h.dialogue.openingIntent(
				sent,
				projects,
				new AbortController().signal,
			);
			expect(opening.project).toBeTrue();
			expect(h.conversation.get("main").messages).toHaveLength(0);
			expect(h.state.calls).toHaveLength(1);
		} finally {
			await h.close();
		}
	});
}
test("an ordinary clarification uses the accepted message as its source without another decision", async () => {
	const h = await setup({ settings: defaults({}), agency });
	try {
		const sent = input("出発時刻を調べてください");
		const say = "どこから出発しますか？";
		h.state.steps.push(
			choice({
				choice: "ask",
				kind: "research",
				authority: sent.text,
				basis: "user",
				request: sent.text,
				say,
			}),
		);
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		if (opening.project) throw new Error("unexpected_project");
		const run = await h.dialogue.submit(sent, undefined, opening.adopt);
		await h.dialogue.waitForTerminal(run.id, { timeoutMs: 2000 });
		expect(h.dialogue.answerText(run.id)).toBe(say);
		const saved = h.store.read((db) => workIntake(db, run.id));
		expect(saved?.state).toBe("waiting");
		expect(saved?.sources.map((s) => s.id)).toEqual([run.inputMessageId]);
		expect(h.state.calls).toHaveLength(1);
	} finally {
		await h.close();
	}
});
test("a project choice requires the user's own quote and keeps it out of ordinary history", async () => {
	const h = await setup({ settings: defaults({}), agency });
	try {
		const sent = input("開発中の案件の進捗を教えて");
		h.state.steps.push(
			choice({ choice: "project", authority: "根拠のない文章" }),
			choice({ choice: "project", authority: sent.text }),
		);
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		expect(opening.project).toBeTrue();
		expect(h.state.calls).toHaveLength(2);
		expect(h.conversation.get("main").messages).toHaveLength(0);
		expect(h.log()).toHaveLength(0);
	} finally {
		await h.close();
	}
});
test("revoked intake cannot commit the ordinary message or create a job", async () => {
	const h = await setup({ settings: defaults({}), agency });
	try {
		const sent = input("会話の続きです");
		h.state.steps.push(choice({ choice: "reply" }));
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		if (opening.project) throw new Error("unexpected_project");
		h.state.acceptAllowed = false;
		await expect(
			h.dialogue.submit(sent, undefined, opening.adopt),
		).rejects.toThrow("work_intake_source_changed");
		expect(h.conversation.get("main").messages).toHaveLength(0);
		expect(h.state.calls).toHaveLength(1);
	} finally {
		await h.close();
	}
});
