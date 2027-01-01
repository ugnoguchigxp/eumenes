import { expect, test } from "bun:test";
import { waitFor } from "../../../infrastructure/wait-for";
import type { AnswerAuthority } from "../../inference";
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

const handoff = { calls: [{ name: "request_intake", args: {} }] };
for (const codex of [false, true]) {
	test(`one reply without a preliminary decision, prepared threads=${codex}`, async () => {
		const h = await setup({
			settings: defaults({}),
			agency,
			...(codex && { codexThread: () => "test-thread" }),
		});
		try {
			const sent = input("少しお話ししよう");
			h.state.steps.push({ text: "はい、話しましょう。" });
			const opening = await h.dialogue.openingIntent(
				sent,
				projects,
				new AbortController().signal,
			);
			expect(h.state.localCurationPreemptions).toBe(1);
			expect(h.conversation.get("main").messages).toHaveLength(0);
			if (opening.project) throw new Error("unexpected_project");
			const run = await h.dialogue.submit(sent, undefined, opening.adopt);
			const final = await h.dialogue.waitForTerminal(run.id, {
				timeoutMs: 2000,
			});
			expect(final?.status).toBe("completed");
			expect(h.dialogue.answerText(run.id)).toBe("はい、話しましょう。");
			expect(h.state.calls).toHaveLength(1);
			expect(h.state.calls[0]!.session?.outputSchema).toBeUndefined();
			expect(h.state.calls[0]!.tools).toContain("request_intake");
			expect(h.state.calls[0]!.tools).not.toContain("delegate");
			expect(h.state.calls[0]!.session?.codexLog !== undefined).toBe(codex);
			if (codex) {
				const next = input("その案件について聞きたいです");
				h.state.steps.push(
					handoff,
					choice({ decision: { project: { authority: next.text } } }),
				);
				const follow = await h.dialogue.openingIntent(
					next,
					projects,
					new AbortController().signal,
				);
				expect(follow.project).toBeTrue();
				expect(h.state.calls[2]!.session?.cloudOutputSchema).toBeDefined();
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
				handoff,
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
			expect(h.state.calls).toHaveLength(2);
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
			handoff,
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
		expect(h.state.calls.map((c) => !!c.session?.outputSchema)).toEqual([
			false,
			true,
		]);
	} finally {
		await h.close();
	}
});
test("a project choice requires the user's own quote and keeps it out of ordinary history", async () => {
	const h = await setup({ settings: defaults({}), agency });
	try {
		const sent = input("開発中の案件の進捗を教えて");
		h.state.steps.push(
			handoff,
			choice({ choice: "project", authority: "根拠のない文章" }),
			choice({ choice: "project", authority: sent.text }),
		);
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		expect(opening.project).toBeTrue();
		expect(h.state.calls).toHaveLength(3);
		expect(h.conversation.get("main").messages).toHaveLength(0);
		expect(h.log()).toHaveLength(0);
	} finally {
		await h.close();
	}
});
test("a buffered reply revalidates its receipt while the same job is running, never while queued", async () => {
	const h = await setup({ settings: defaults({}), agency });
	let authority: AnswerAuthority | undefined;
	const checked: unknown[] = [];
	h.larm.bindAnswerAuthorityInTransaction = (_db, _requestId, fn) => {
		authority = fn;
		return true;
	};
	h.larm.validateReceiptInTransaction = (db) => {
		const state = authority?.(db);
		checked.push(state);
		return state === "running";
	};
	h.larm.prepareAnswerAdoptionInTransaction = (_db, requestId, receipt) => ({
		requestId,
		attemptId: receipt?.attemptId ?? null,
		connectionId: null,
	});
	try {
		const sent = input("今日の予定について考えよう");
		h.state.steps.push({ text: "はい。" });
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		if (opening.project) throw Error("unexpected_project");
		try {
			const run = await h.dialogue.submit(sent, undefined, opening.adopt);
			expect((await h.dialogue.waitForTerminal(run.id))?.status).toBe(
				"completed",
			);
			expect(checked.slice(0, 2)).toEqual(["running", "running"]);
			expect(h.dialogue.answerText(run.id)).toBe("はい。");
		} finally {
			await opening.discard();
		}
	} finally {
		await h.close();
	}
});

test("only the unresolved memory notices shown to this opening are consumed at admission", async () => {
	const h = await setup({ settings: defaults({}), agency });
	const shown = { id: "earlier", what: "前の訂正" };
	const later = { id: "later", what: "後の訂正" };
	try {
		h.state.unresolved.push(shown);
		h.state.steps.push({ text: "対象を確認しましょう。" });
		const sent = input("さっきの件です");
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		if (opening.project) throw Error("unexpected_project");
		try {
			expect(h.state.unresolved).toEqual([shown]);
			expect(h.state.calls[0]!.messages.at(-1)?.content).toContain(shown.what);
			h.state.unresolved.push(later);
			const run = await h.dialogue.submit(sent, undefined, opening.adopt);
			expect((await h.dialogue.waitForTerminal(run.id))?.status).toBe(
				"completed",
			);
			expect(h.state.unresolved).toEqual([later]);
		} finally {
			await opening.discard();
		}
	} finally {
		await h.close();
	}
});

test("a correction beyond the intake excerpt invalidates the entire reserved answer", async () => {
	const h = await setup({ settings: defaults({}), agency });
	try {
		const common = "前にお伝えした内容です。".repeat(22);
		h.state.steps.push({ text: common + "以前の条件" });
		const previous = await h.say("内容を確認して");
		const sent = input("最後の条件は何でしたか");
		h.state.steps.push({ text: "以前の条件です。" });
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		if (opening.project) throw Error("unexpected_project");
		try {
			expect(
				h.state.calls
					.at(-1)
					?.messages.some((m) => m.content.includes("以前の条件")),
			).toBeTrue();
			const corrected = await h.store.write((db) =>
				h.conversation.correctInTransaction(db, {
					messageId: previous.answerMessageId!,
					text: common + "訂正後の条件",
				}),
			);
			expect(corrected.status).toBe("applied");
			await expect(
				h.dialogue.submit(sent, undefined, opening.adopt),
			).rejects.toThrow("work_intake_source_changed");
			expect(h.conversation.get("main").messages).toHaveLength(2);
		} finally {
			await opening.discard();
		}
	} finally {
		await h.close();
	}
});

test("revoked intake cannot commit the ordinary message or publish a reserved answer", async () => {
	const h = await setup({ settings: defaults({}), agency });
	try {
		const sent = input("会話の続きです");
		h.state.steps.push({ text: "続けましょう。" });
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		if (opening.project) throw new Error("unexpected_project");
		h.state.receiptAllowed = false;
		await expect(
			h.dialogue.submit(sent, undefined, opening.adopt),
		).rejects.toThrow("work_intake_source_changed");
		expect(h.conversation.get("main").messages).toHaveLength(0);
		expect(h.state.calls).toHaveLength(1);
		await opening.discard();
	} finally {
		await h.close();
	}
});

test("an exclusive first fragment is delivered once on admission before the same inference finishes", async () => {
	const h = await setup({
		settings: defaults({}),
		agency,
		codexThread: () => "thread",
	});
	const finish = Promise.withResolvers<void>();
	let stop = () => {};
	try {
		const execute = h.larm.executeStream!;
		h.larm.executeStream = async (...args) => {
			const result = await execute(...args);
			await finish.promise;
			return result;
		};
		const sent = input("少し話そう");
		const words = "何から話しますか。";
		h.state.steps.push({ text: words });
		const opening = await h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		if (opening.project) throw Error("unexpected_project");
		expect(h.log()).toHaveLength(0);
		const run = await h.dialogue.submit(sent, undefined, opening.adopt);
		const stream: string[] = [];
		stop = h.dialogue.subscribeAnswerStream(run.id, (body) => {
			if (body.text) stream.push(body.text);
		});
		await waitFor(() => stream.length > 0);
		expect(stream).toEqual([words]);
		expect(h.dialogue.answerText(run.id)).toBeNull();
		finish.resolve();
		expect((await h.dialogue.waitForTerminal(run.id))?.status).toBe(
			"completed",
		);
		expect(h.dialogue.answerText(run.id)).toBe(words);
		expect(h.conversation.get("main").messages).toHaveLength(2);
		expect(h.state.calls).toHaveLength(1);
	} finally {
		finish.resolve();
		stop();
		await h.close();
	}
});
test("cancelling an undecided turn frees its slot and does not save or replay its input", async () => {
	const h = await setup({ settings: defaults({}), agency });
	const gate = Promise.withResolvers<void>();
	try {
		const controller = new AbortController();
		h.state.gate = gate.promise;
		h.state.steps.push({ text: "採用しない" });
		const result = h.dialogue.openingIntent(
			input("取り消す発言"),
			projects,
			controller.signal,
		);
		await waitFor(() => h.state.calls.length === 1);
		const preemptions = h.state.localCurationPreemptions;
		expect(h.log()).toHaveLength(0);
		controller.abort(Error("cancel_test"));
		await expect(result).rejects.toThrow("cancel_test");
		expect(preemptions).toBe(1);
		gate.resolve();
		h.state.gate = null;
		h.state.steps.push({ text: "次の返答" });
		const next = input("次の発言");
		const accepted = await h.dialogue.openingIntent(
			next,
			projects,
			new AbortController().signal,
		);
		if (accepted.project) throw Error("unexpected_project");
		const run = await h.dialogue.submit(next, undefined, accepted.adopt);
		expect((await h.dialogue.waitForTerminal(run.id))?.status).toBe(
			"completed",
		);
		expect(JSON.stringify(h.state.calls[1]?.messages)).not.toContain(
			"取り消す発言",
		);
		expect(h.conversation.get("main").messages.map((m) => m.text)).toEqual([
			next.text,
			"次の返答",
		]);
	} finally {
		gate.resolve();
		await h.close();
	}
});
test("a nonexclusive preamble before a late handoff never opens general conversation", async () => {
	const h = await setup({ settings: defaults({}), agency });
	const finish = Promise.withResolvers<void>();
	const streamed = Promise.withResolvers<void>();
	try {
		const execute = h.larm.executeStream!;
		h.larm.executeStream = async (...args) => {
			const result = await execute(...args);
			streamed.resolve();
			await finish.promise;
			return result;
		};
		const sent = input("この案件の進み具合を確認して");
		h.state.steps.push(
			{ ...handoff, text: "未確定の前置き" },
			choice({ choice: "project", authority: sent.text }),
		);
		const opening = h.dialogue.openingIntent(
			sent,
			projects,
			new AbortController().signal,
		);
		await streamed.promise;
		expect(h.log()).toHaveLength(0);
		expect(h.state.calls).toHaveLength(1);
		finish.resolve();
		expect((await opening).project).toBeTrue();
		expect(h.state.calls).toHaveLength(2);
		expect(h.conversation.get("main").messages).toHaveLength(0);
	} finally {
		finish.resolve();
		await h.close();
	}
});

test("a revoked first tool choice cannot start detailed intake", async () => {
	const h = await setup({ settings: defaults({}), agency });
	try {
		h.state.receiptAllowed = false;
		h.state.steps.push(handoff);
		await expect(
			h.dialogue.openingIntent(
				input("続き"),
				projects,
				new AbortController().signal,
			),
		).rejects.toThrow("work_intake_source_changed");
		expect(h.state.calls).toHaveLength(1);
		expect(h.log()).toHaveLength(0);
	} finally {
		await h.close();
	}
});
