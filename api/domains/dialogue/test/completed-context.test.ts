import { handoff } from "./generation.fixture";
import { expect, test } from "bun:test";
import { choice, setup, type Harness } from "./generation.fixture";

const screen = {
	artifactRevisionId: "artifact:exhibition.list@1",
	title: "展示帳",
	toolchainId: null,
	toolchainRevisionId: null,
};
const agency = {
	servesRepliesInTransaction: () => true,
	assignWorkInTransaction() {
		throw new Error("unexpected_assignment");
	},
};
function fixture() {
	return setup({
		agency,
		artifactCatalog: { artifactsInTransaction: () => [screen] },
	});
}
const open = (authority: string, fields: Record<string, unknown>) =>
	choice({
		choice: "open_artifact",
		query: screen.title,
		authority,
		...fields,
	});

async function offer(h: Harness) {
	h.state.steps.push(handoff, choice({ choice: "reply" }), {
		text: "展示帳を開きましょうか？",
	});
	return h.say("展示を見る方法を教えて");
}

async function closeScreen(h: Harness) {
	const id = crypto.randomUUID();
	const text = "右上の角に置こう";
	const at = new Date().toISOString();
	await h.store.write((db) => {
		h.conversation.appendInTransaction(db, {
			id,
			conversationId: "main",
			role: "user",
			text,
			createdAt: at,
			runId: null,
		});
		h.conversation.input.appendUtteranceInTransaction(db, {
			messageId: id,
			conversationId: "main",
			speaker: "user",
			text,
			at,
			screenScope: {
				artifactRevisionId: "artifact:board.sample@1",
				sessionId: "closed",
				title: "盤面",
				outcomes: ["盤面の対局結果 利用者の勝ち（利用者 39石、相手 25石）"],
			},
		});
	});
	return { id, text };
}

test("a closed screen is a record, not a move or an invitation to accept a pre-game offer", async () => {
	const h = await fixture();
	try {
		await offer(h);
		const closed = await closeScreen(h);
		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "はい。",
		});
		await h.say("ふむふむ");
		const intake = JSON.parse(h.state.calls.at(-2)!.messages.at(-1)!.content);
		expect(intake.history.map((row: { id: string }) => row.id)).not.toContain(
			closed.id,
		);
		expect(JSON.stringify(intake)).not.toContain(closed.text);
		expect(intake.proposalRef).toBeUndefined();
		const reply = h.state.calls
			.at(-1)!
			.messages.map((m) => m.content)
			.join("\n");
		expect(reply).not.toContain(closed.text);
		expect(h.state.calls.at(-1)!.messages.at(-1)!.content).toContain(
			"画面での会話は終了",
		);
		expect(h.state.calls.at(-1)!.messages.at(-1)!.content).toContain(
			"返事待ちの提案や質問はありません",
		);
		expect(reply).not.toContain("39石");
		expect(
			h.store.read((db) => h.conversation.sourceInTransaction(db, closed.id)),
		).toMatchObject({
			state: "available",
			message: { text: closed.text },
		});
	} finally {
		await h.close();
	}
});

test("the prior display receipt is available as context but never offered as a proposal", async () => {
	const h = await fixture();
	try {
		const request = "展示帳を開いて";
		h.state.steps.push(handoff, open(request, { basis: "user" }));
		const done = await h.say(request);
		expect(done.artifactOpenRevisionId).toBe(screen.artifactRevisionId);
		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "はい。",
		});
		await h.say("なるほど");
		const intake = JSON.parse(h.state.calls.at(-2)!.messages.at(-1)!.content);
		expect(intake.history).toContainEqual(
			expect.objectContaining({ id: done.answerMessageId }),
		);
		expect(intake.proposalRef).toBeUndefined();
		expect(intake.displayRequested).toBe(screen.artifactRevisionId);
		expect(
			intake.history.find((r: { id: string }) => r.id === done.answerMessageId)
				.text,
		).toContain("送信済み");
		expect(JSON.stringify(intake.history)).not.toContain("表示します");
		expect(h.dialogue.answerText(done.id)).toContain("表示します");
	} finally {
		await h.close();
	}
});

test("quoting a reaction without a request or proposal basis cannot open a screen", async () => {
	const h = await fixture();
	try {
		for (const text of ["どれどれ", "ちょっと考えます"]) {
			const unsupported = open(text, {});
			h.state.steps.push(handoff, unsupported, unsupported);
			const run = await h.say(text);
			expect(run.artifactOpenRevisionId).toBeUndefined();
		}
	} finally {
		await h.close();
	}
});

test("assent binds the immediately preceding proposal once, and a fresh explicit request can reopen it", async () => {
	const h = await fixture();
	try {
		const proposal = await offer(h);
		const answer = "はい、お願いします";
		const accept = open(answer, {
			basis: "proposal",
			basisRef: proposal.answerMessageId,
		});
		h.state.steps.push(handoff, accept);
		const done = await h.say(answer);
		expect(done.artifactOpenRevisionId).toBe(screen.artifactRevisionId);
		const stale = open(answer, {
			basis: "proposal",
			basisRef: done.answerMessageId,
		});
		h.state.steps.push(handoff, stale, stale);
		expect((await h.say(answer)).artifactOpenRevisionId).toBeUndefined();
		h.state.steps.push(handoff, accept, accept);
		expect((await h.say(answer)).artifactOpenRevisionId).toBeUndefined();
		const reopen = "さっきの画面をもう一度開いて";
		h.state.steps.push(
			handoff,
			open(reopen, { basis: "user", contextRefs: [done.answerMessageId] }),
		);
		expect((await h.say(reopen)).artifactOpenRevisionId).toBe(
			screen.artifactRevisionId,
		);
	} finally {
		await h.close();
	}
});

test("correcting the accepted proposal before settlement cancels the display without contextRefs", async () => {
	const h = await fixture();
	try {
		const proposal = await offer(h);
		const accept = h.larm.acceptInTransaction;
		if (!accept) throw new Error("missing_fixture_adoption");
		h.larm.acceptInTransaction = (db, receipt) => {
			h.conversation.correctInTransaction(db, {
				messageId: proposal.answerMessageId!,
				text: "いまは展示帳を開けません。",
			});
			return accept(db, receipt);
		};
		const answer = "そうして";
		h.state.steps.push(
			handoff,
			open(answer, { basis: "proposal", basisRef: proposal.answerMessageId }),
		);
		const run = await h.say(answer);
		expect(run.artifactOpenRevisionId).toBeUndefined();
		expect(h.dialogue.answerText(run.id)).toContain("元の依頼が更新");
	} finally {
		await h.close();
	}
});

test("an explicit lookup cannot promote a proposal from before a closed screen", async () => {
	const h = await fixture();
	try {
		const proposal = await offer(h);
		await closeScreen(h);
		const answer = "それでお願いします";
		const old = open(answer, {
			basis: "proposal",
			basisRef: proposal.answerMessageId,
		});
		h.state.steps.push(
			handoff,
			choice({ choice: "lookup_history", query: "展示帳" }),
			old,
			old,
		);
		const run = await h.say(answer);
		const intake = JSON.parse(h.state.calls.at(-2)!.messages.at(-1)!.content);
		expect(intake.historyRead).toBe(true);
		expect(intake.history).toContainEqual(
			expect.objectContaining({ id: proposal.answerMessageId }),
		);
		expect(intake.proposalRef).toBeUndefined();
		expect(run.artifactOpenRevisionId).toBeUndefined();
	} finally {
		await h.close();
	}
});

test("a thread change preserves the display receipt alongside a closed game in the actual reply input", async () => {
	const h = await setup({
		agency,
		memory: true,
		codexThread: () => "new-thread",
		window: 258400,
		artifactCatalog: { artifactsInTransaction: () => [screen] },
	});
	try {
		const closed = await closeScreen(h);
		const request = "展示帳の画面を開いて。";
		h.state.steps.push(handoff, {
			text: JSON.stringify({
				decision: {
					open_artifact: {
						authority: request,
						query: screen.title,
						basis: "user",
					},
				},
			}),
		});
		const done = await h.say(request);
		expect(done.artifactOpenRevisionId).toBe(screen.artifactRevisionId);
		h.state.steps.push(
			handoff,
			{ text: '{"decision":{"reply":true}}' },
			{ text: "はい。" },
		);
		await h.say("さてと。");
		const intake = JSON.parse(h.state.calls.at(-2)!.messages.at(-1)!.content);
		expect(intake.previousAction).toContain("返事待ちではありません");
		expect(intake.displayRequested).toBe(screen.artifactRevisionId);
		expect(intake.closedScreenTitle).toBe("盤面");
		expect(intake.proposalRef).toBeUndefined();
		expect(JSON.stringify(intake.history)).not.toContain("表示します");
		expect(JSON.stringify(intake.history)).toContain("送信済み");
		const payload = JSON.parse(h.state.calls.at(-1)!.wire!);
		expect(payload.log[0].kind).toBe("summary");
		expect(payload.state).toContain("表示要求は送信済み");
		expect(payload.state).not.toContain("画面での会話は終了");
		const summary = payload.log[0].content;
		expect(summary).toContain(request);
		expect(summary).toContain(h.dialogue.answerText(done.id)!);
		expect(summary).not.toContain("39石");
		expect(summary).not.toContain("終了した画面の記録");
		expect(summary).not.toContain(closed.text);
	} finally {
		await h.close();
	}
});

test("joint intake can bind only an admitted proposal, and does not offer the resulting receipt", async () => {
	const h = await setup({
		agency,
		window: 258400,
		codexThread: () => "one",
		jointCodexIntake: true,
		artifactCatalog: { artifactsInTransaction: () => [screen] },
	});
	try {
		h.state.steps.push({ text: "展示帳を表示しましょうか？" });
		await h.say("展示の一覧も気になります。");
		const answer = "はい。";
		h.state.steps.push({
			decision: {
				choice: "open_artifact",
				query: screen.title,
				authority: answer,
				basis: "proposal",
				basisRef: "h2",
			},
		});
		const done = await h.say(answer);
		expect(JSON.parse(h.state.calls.at(-1)!.wire!).intake.proposalRef).toBe(
			"h2",
		);
		expect(done.artifactOpenRevisionId).toBe(screen.artifactRevisionId);
		h.state.steps.push({ text: "はい。" });
		const next = await h.say(answer);
		const { intake } = JSON.parse(h.state.calls.at(-1)!.wire!);
		expect(intake.proposalRef).toBeUndefined();
		expect(intake.previousAction).toContain("返事待ちではありません");
		expect(intake.displayRequested).toBe(screen.artifactRevisionId);
		expect(next.artifactOpenRevisionId).toBeUndefined();
	} finally {
		await h.close();
	}
});

test("only a current result question reads the registered game, and the answer never becomes a new memory source", async () => {
	let reads = 0;
	let latest: string | null = "対局結果 利用者 41石、相手 23石";
	const h = await setup({
		agency,
		memory: true,
		artifactCatalog: { artifactsInTransaction: () => [screen] },
		latestScreenResultInTransaction: (_db, revision) => {
			expect(revision).toBe(screen.artifactRevisionId);
			reads++;
			return latest;
		},
	});
	try {
		const closed = await closeScreen(h);
		const question = "最後の試合、何対何だった？";
		const read = choice({
			choice: "read_screen_result",
			query: screen.title,
			authority: question,
		});
		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "はい。",
		});
		await h.say("ふむ");
		expect(reads).toBe(0);
		h.state.steps.push(handoff, read);
		const run = await h.say(question);
		expect(run.artifactOpenRevisionId).toBeUndefined();
		expect(h.dialogue.answerText(run.id)).toBe(latest);
		expect(reads).toBe(1);
		expect(
			h.store.read((db) =>
				h.memory!.blockedMessageIdsInTransaction(db, [
					closed.id,
					run.inputMessageId,
					run.answerMessageId!,
				]),
			).size,
		).toBe(3);
		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "はい。",
		});
		await h.say("ひとやすみ");
		for (const call of h.state.calls.slice(-2)) {
			const wire = JSON.stringify(call.messages);
			expect(wire).not.toContain("41石");
			expect(wire).not.toContain("39石");
			expect(wire).not.toContain(closed.text);
		}
		latest = null;
		h.state.steps.push(handoff, read);
		const none = await h.say(question);
		expect(h.dialogue.answerText(none.id)).toContain(
			"確定した結果はまだありません",
		);
		expect(none.artifactOpenRevisionId).toBeUndefined();
		expect(reads).toBe(2);
	} finally {
		await h.close();
	}
});
