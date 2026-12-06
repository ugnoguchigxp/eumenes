import { afterEach, expect, test } from "bun:test";
import { waitFor } from "../../../infrastructure/wait-for";
import {
	estimateJsonTokens,
	estimateMessageTokens,
	planWindow,
} from "../../../infrastructure/context-budget";
import { COMPACT_SUMMARY_KIND } from "../service/compaction-summary";
import { workingLimits } from "../service/summary-format";
import { choice, reply, setup, type Harness } from "./generation.fixture";
import { saveItem } from "./memory-seed";

let harness: Harness | undefined;
afterEach(async () => {
	await harness?.close();
	harness = undefined;
});

async function say(h: Harness, text: string) {
	h.state.steps.push(...reply("了解。"));
	return h.say(text);
}

function active(h: Harness) {
	return h.store.read((db) =>
		h.conversation.input.activeSummaryInTransaction(db, "main"),
	);
}
function staged(h: Harness) {
	return h.store.read((db) => {
		const cut = h.conversation.input.cutInTransaction(db, "main");
		return (
			cut &&
			h.conversation.input.stagedSummaryInTransaction(db, "main", cut.revision)
		);
	});
}

for (const window of [undefined, 258_400]) {
	test(`Codex thread changes retain a summary and never replay the preceding session (${window ?? "unknown"} window)`, async () => {
		let threadId = "thread-a";
		let switchDuringReply = false;
		const h = (harness = await setup({
			window,
			memory: true,
			codexThread: () => {
				const current = threadId;
				if (switchDuringReply) threadId = "thread-c";
				return current;
			},
		}));
		const old = "架空の受付番号はヒスイ438です";
		const first = await say(h, old);
		await say(h, "受け取りは土曜日です");
		expect(h.state.calls.at(-1)!.messages.some((m) => m.content === old)).toBe(
			true,
		);

		if (window) {
			await h.store.write((tx) => {
				const ledger = h.conversation.input;
				const cut = ledger.cutInTransaction(tx, "main")!;
				const covered = ledger.utterancesAfterInTransaction(
					tx,
					"main",
					cut.seq,
				);
				ledger.saveStagedSummaryInTransaction(tx, {
					id: "prepared-before-rotation",
					conversationId: "main",
					baseCutRevision: cut.revision,
					coveredFromSeq: covered[0]!.seq,
					coveredThroughSeq: covered.at(-1)!.seq,
					text: "受付番号はヒスイ438。土曜日に受け取る。",
					sourceRefs: covered.flatMap((message) =>
						message.messageId ? [message.messageId] : [],
					),
					tokenEstimate: 25,
					kind: "llm",
					at: new Date().toISOString(),
				});
			});
		}
		threadId = "thread-b";
		switchDuringReply = true;
		const previous = h.state.calls.length;
		h.state.steps.push(
			choice({ choice: "none" }),
			{ calls: [{ name: "read_history", args: { query: "ヒスイ438" } }] },
			{ text: "記録を確認しました。" },
		);
		await h.say("前に話した受付番号を履歴で確認して。");
		const [firstSend, afterTool] = h.state.calls
			.slice(previous)
			.filter((c) => c.session?.prepareCodexInput);
		expect(firstSend!.messages[1]!.content).toContain("## Summary");
		expect(firstSend!.messages.slice(2)).toHaveLength(1);
		expect(firstSend!.messages.at(-1)!.content).toContain(
			"前に話した受付番号を履歴で確認して。",
		);
		expect(
			afterTool!.messages.find((m) => (m.role as string) === "tool")?.content,
		).toContain(old);
		expect(active(h)?.sourceRefs).toContain(first.inputMessageId);
		expect(active(h)?.kind).toBe(window ? "llm" : "mechanical");
		expect(
			h.store.read(
				(db) =>
					h.conversation.input.cutInTransaction(db, "main")?.codexThreadId,
			),
		).toBe("thread-c");

		switchDuringReply = false;
		await say(h, "次の話です");
		const followUp = h.state.calls.at(-1)!.messages;
		expect(followUp[1]!.content).toContain("## Summary");
		expect(followUp.slice(2).some((m) => m.content === old)).toBe(false);
		expect(
			followUp.some((m) =>
				m.content.startsWith("前に話した受付番号を履歴で確認して。"),
			),
		).toBe(true);

		await h.memory!.forget({
			conversationId: "main",
			messageIds: [first.inputMessageId],
			itemIds: [],
		});
		expect(active(h)).toBeNull();
		await say(h, "受付番号は使わず続けてください");
		expect(
			h.state.calls
				.at(-1)!
				.messages.map((m) => m.content)
				.join("\n"),
		).not.toContain("ヒスイ438");
	});
}

for (const window of [32_768, 258_400]) {
	test(`the foreground and background use the ${window}-token window and keep the latest input after compaction`, async () => {
		const requested: { output: number; input: number }[] = [];
		const h = (harness = await setup({
			window,
			memory: window === 32_768,
			debugInference: {
				captureInTransaction: (_, subject) => `req:${subject}`,
				executeRequest: async (
					requestId,
					messages,
					_signal,
					_preparation,
					session,
				) => {
					if (!Array.isArray(messages))
						throw new Error("expected chat messages");
					requested.push({
						output: session!.outputLimit!,
						input: estimateMessageTokens(messages),
					});
					return { requestId, attemptId: "summary", value: "話題のまとめ" };
				},
			},
		}));
		for (let n = 1; n <= 7; n++) await say(h, `短い予定${n}`);
		expect(h.queue.list({ kind: COMPACT_SUMMARY_KIND }).items).toHaveLength(0);
		expect(h.state.calls.at(-1)!.messages[2]!.content).toBe("短い予定1");
		const hard = Math.floor(window * 0.8) - 8192;
		const stepSize = window === 32_768 ? 1_400 : 3_000;
		const firstLong = "初期の条件です。";
		let latest = firstLong;
		let maxRaw = 0;
		for (let n = 0; n <= Math.ceil(hard / stepSize) + 2 && !active(h); n++) {
			latest = `${n === 0 ? firstLong : `続きの条件${n}`} ${"あ".repeat(stepSize)}`;
			await say(h, latest);
			if (!active(h)) {
				const call = h.state.calls.at(-1)!;
				const tokens =
					estimateMessageTokens(call.messages) +
					estimateJsonTokens(call.toolDefinitions ?? []);
				maxRaw = Math.max(maxRaw, tokens);
			}
			await waitFor(() =>
				h.queue
					.list({ kind: COMPACT_SUMMARY_KIND })
					.items.every((job) => job.finishedAt !== null),
			);
		}
		expect(active(h)).toMatchObject({ kind: "llm", text: "話題のまとめ" });
		expect(maxRaw).toBeGreaterThan(hard * 0.8);
		expect(requested[0]?.output).toBeGreaterThan(450);
		expect(requested.every((call) => call.input < window - call.output)).toBe(
			true,
		);
		if (window === 258_400) expect(requested.length).toBeGreaterThan(1);
		const next = h.state.calls.at(-1)!.messages;
		expect(next[1]!.content).toContain("## Summary");
		expect(next.at(-1)!.content).toContain(latest);
		expect(next.some((m) => m.content.includes(firstLong))).toBe(false);
		expect(estimateMessageTokens(next)).toBeLessThan(hard);
		if (window === 32_768) {
			const beforeGap = active(h)!;
			h.state.offsetMs += 31 * 60_000;
			h.state.steps.push(
				choice({ choice: "none" }),
				{
					calls: [{ name: "read_history", args: { query: "初期の条件です" } }],
				},
				{ text: "最初の話を踏まえて続けます。" },
			);
			await h.say("最初の条件を使って、その続きで。");
			const resumed = h.state.calls.at(-1)!.messages;
			expect(resumed[1]!.content).toContain(beforeGap.text);
			expect(resumed.some((message) => message.content === latest)).toBe(true);
			expect(
				resumed.find((message) => (message.role as string) === "tool")?.content,
			).toContain(firstLong);
			expect(active(h)?.id).toBe(beforeGap.id);
		}
	});
}

test("a smaller replacement capacity compacts the history and keeps the new request intact", async () => {
	let window = 258_400;
	const h = (harness = await setup({ window }));
	h.larm.llmContextWindowInTransaction = () => window;
	for (let n = 1; n <= 8; n++)
		await say(h, `合意条件${n} ${"あ".repeat(3_000)}`);
	expect(active(h)).toBeNull();
	expect(
		h.state.calls
			.at(-1)!
			.messages.some((m) => m.content.startsWith("合意条件1 ")),
	).toBe(true);
	window = 32_768;
	const request = `その条件で進める。 ${"書".repeat(3_500)} 最後の一文。`;
	await say(h, request);
	expect(active(h)).toMatchObject({ kind: "mechanical" });
	const sent = h.state.calls.at(-1)!;
	expect(sent.messages[1]!.content).toContain("## Summary");
	expect(sent.messages.some((m) => m.content.startsWith("合意条件8 "))).toBe(
		true,
	);
	expect(sent.messages.some((m) => m.content.startsWith("合意条件1 "))).toBe(
		false,
	);
	expect(sent.messages.at(-1)!.content).toContain(request);
	expect(sent.session?.context?.preserveHistory).toBe(true);
});

test("a known 258,400-token window fits the agreed thresholds and an unknown window uses the small fallback", () => {
	const plan = planWindow({ window: 258_400, fixed: 3000 });
	expect(workingLimits(plan)).toEqual({
		window: 258_400,
		hardTokens: 198_528,
		softTokens: 158_822,
		lowTokens: 99_264,
		summaryMaxTokens: 4096,
	});
	expect(workingLimits(plan, false)).toMatchObject({
		hardTokens: 900,
		hardUsers: 5,
	});
});

for (const background of [false, true]) {
	test(`forgetting a read removes it from ${background ? "background" : "mechanical"} compaction and later model input`, async () => {
		const prompts: string[] = [];
		const h = (harness = await setup({
			memory: true,
			...(background
				? {
						debugInference: {
							captureInTransaction: (_db, subject) => `req:${subject}`,
							executeRequest: async (requestId, messages) => {
								if (!Array.isArray(messages))
									throw new Error("expected chat messages");
								prompts.push(messages.map((m) => m.content).join("\n"));
								return { requestId, attemptId: "summary", value: "別件の予定" };
							},
						},
					}
				: {}),
		}));
		const original = await say(h, "受け取り番号は緑七号です。");
		await h.dialogue.clearRecent("main");
		const item = await saveItem(h.store, h.memory!, {
			kind: "personal_fact",
			semanticKey: "pickup.code",
			text: "受け取り番号は緑七号です。",
			conversationId: "main",
			messageId: original.inputMessageId,
		});
		h.state.steps.push(
			choice({ choice: "none" }),
			{ calls: [{ name: "read_memory", args: { query: "受け取り" } }] },
			{ text: "確認しました。" },
		);
		await h.say("台帳を確認して。");
		expect(
			h.state.calls.at(-1)!.messages.some((m) => m.content.includes("緑七号")),
		).toBe(true);
		await h.memory!.forget({
			conversationId: "main",
			messageIds: [],
			itemIds: [item.id],
		});
		const before = h.state.calls.length;
		// Until the first cut: in the background case the prepared summary is waited for, so the cut adopts it.
		for (let n = 0; n < 10 && !active(h); n++) {
			await say(h, `別件${n}`);
			if (
				background &&
				!active(h) &&
				h.queue.list({ kind: COMPACT_SUMMARY_KIND }).items.length
			)
				await waitFor(() => !!staged(h));
		}
		expect(active(h)?.kind).toBe(background ? "llm" : "mechanical");
		expect(active(h)!.text).not.toContain("緑七号");
		// The next summary may already be under way after the cut.
		if (background) expect(prompts.length).toBeGreaterThanOrEqual(1);
		else expect(prompts).toHaveLength(0);
		expect(prompts.join("\n")).not.toContain("緑七号");
		for (const call of h.state.calls.slice(before))
			expect(call.messages.map((m) => m.content).join("\n")).not.toContain(
				"緑七号",
			);
	});
}

test("a correction of a compacted utterance removes the old summary from the next input without Memory", async () => {
	const h = (harness = await setup());
	const runs = [];
	for (let n = 0; n < 12; n++) runs.push(await say(h, `受け取り予定${n}号`));
	const summary = active(h)!;
	const index = runs.findIndex(
		(run, n) =>
			summary.sourceRefs.includes(run.inputMessageId) &&
			summary.text.includes(`予定${n}号`),
	);
	expect(index).toBeGreaterThanOrEqual(0);
	await h.conversation.correct({
		messageId: runs[index]!.inputMessageId,
		text: "受け取り予定を変更しました。",
	});
	expect(active(h)).toBeNull();
	await say(h, "今の予定は？");
	expect(
		h.state.calls
			.at(-1)!
			.messages.map((m) => m.content)
			.join("\n"),
	).not.toContain(`予定${index}号`);
});

test("a background result refused at adoption cannot become a staged or active summary", async () => {
	const h = (harness = await setup({
		debugInference: {
			captureInTransaction: (_, subject) => `req:${subject}`,
			executeRequest: async (requestId) => ({
				requestId,
				attemptId: "denied",
				value: "採用拒否の本文",
			}),
		},
	}));
	const cancelled: string[] = [];
	h.larm.cancelRequestsInTransaction = (_, ids) => {
		cancelled.push(...ids);
	};
	h.larm.acceptInTransaction = (_, receipt) => receipt.attemptId !== "denied";
	for (let n = 0; n < 4; n++) await say(h, `予定${n}`);
	await waitFor(() => cancelled.length > 0);
	expect(staged(h)).toBeNull();
	for (let n = 4; n < 12; n++) await say(h, `予定${n}`);
	expect(active(h)?.kind).toBe("mechanical");
	expect(
		h.state.calls
			.at(-1)!
			.messages.map((m) => m.content)
			.join("\n"),
	).not.toContain("採用拒否の本文");
});

test("correcting a source during inference discards the pending summary before adoption", async () => {
	let started = false;
	let revision = 0;
	const finish = Promise.withResolvers<void>();
	const cancelled: string[] = [];
	const h = (harness = await setup({
		debugInference: {
			captureInTransaction: (_, subject) => `req:${subject}`,
			executeRequest: async (requestId) => {
				started = true;
				await finish.promise;
				return { requestId, attemptId: "obsolete", value: "訂正前の内容" };
			},
		},
	}));
	h.larm.cancelRequestsInTransaction = (_, ids) => {
		cancelled.push(...ids);
	};
	try {
		const first = await say(h, "以前の予定です。");
		for (let n = 1; n <= 3; n++) await say(h, `予定${n}`);
		await waitFor(() => started);
		revision = h.store.read(
			(db) => h.conversation.input.cutInTransaction(db, "main")!.revision,
		);
		await h.conversation.correct({
			messageId: first.inputMessageId,
			text: "新しい予定です。",
		});
	} finally {
		finish.resolve();
	}
	await waitFor(() => cancelled.length === 1);
	expect(
		h.store.read((db) =>
			h.conversation.input.stagedSummaryInTransaction(db, "main", revision),
		),
	).toBeNull();
	expect(active(h)).toBeNull();
});

test("a delayed background claim still gets its full inference deadline", async () => {
	let elapsed = 0;
	let deadline = 0;
	const h = (harness = await setup({
		queue: { now: () => Date.now() + elapsed },
		debugInference: {
			captureInTransaction: (_, subject, _purpose, expires) => {
				if (subject.startsWith("background:compact:")) deadline = expires;
				return "req:" + subject;
			},
			executeRequest: async (requestId) => ({
				requestId,
				attemptId: "summary",
				value: "まとめ",
			}),
		},
	}));
	const stop = h.store.onCommit(() => {
		if (!elapsed && h.queue.list({ kind: COMPACT_SUMMARY_KIND }).items.length) {
			elapsed = 35_000;
			h.state.offsetMs += elapsed;
		}
	});
	try {
		for (let n = 0; n < 4; n++) await say(h, "予定" + n);
		await waitFor(() =>
			h.queue
				.list({ kind: COMPACT_SUMMARY_KIND })
				.items.some((j) => j.finishedAt !== null),
		);
		expect(staged(h)?.kind).toBe("llm");
		const job = h.queue.list({ kind: COMPACT_SUMMARY_KIND }).items[0]!;
		expect(deadline - Date.parse(job.createdAt)).toBeGreaterThanOrEqual(
			65_000 - 100,
		);
	} finally {
		stop();
	}
});

test("a second compaction round runs background LLM pre-compaction even though cut.revision stays unchanged", async () => {
	let round = 0;
	const h = (harness = await setup({
		debugInference: {
			captureInTransaction: (_, subject) => `req:${subject}`,
			executeRequest: async (requestId) => ({
				requestId,
				attemptId: `summary-${++round}`,
				value: `第${round}回のまとめ`,
			}),
		},
	}));
	// Round 1: prepared past three exchanges -> staged -> cut past five -> active
	for (let n = 1; n <= 4; n++) await say(h, `一期予定${n}`);
	await waitFor(() => !!staged(h));
	expect(staged(h)?.text).toBe("第1回のまとめ");
	for (let n = 5; n <= 7; n++) await say(h, `一期予定${n}`);
	expect(active(h)).toMatchObject({ kind: "llm", text: "第1回のまとめ" });

	// Round 2: cut.seq advanced while cut.revision stayed 1; what the cut left is past three exchanges again, so a
	// second LLM job is enqueued and staged, and the next cut adopts it.
	await waitFor(() => staged(h)?.text === "第2回のまとめ");
	for (let n = 1; n <= 3; n++) await say(h, `二期予定${n}`);
	expect(active(h)).toMatchObject({ kind: "llm", text: "第2回のまとめ" });
	// A third may already be under way after the second cut.
	expect(round).toBeGreaterThanOrEqual(2);
});

test("an immediately excluded memory record hides its compacted summary before closure delete runs", async () => {
	const h = (harness = await setup({
		memory: true,
	}));
	await say(h, "通常話題1");
	const secret = await say(h, "暗証番号は青九番です。");
	const item = await saveItem(h.store, h.memory!, {
		kind: "personal_fact",
		semanticKey: "pin.code",
		text: "暗証番号は青九番です。",
		conversationId: "main",
		messageId: secret.inputMessageId,
	});
	for (let n = 2; n <= 6; n++) await say(h, `通常話題${n}`);
	expect(active(h)?.text).toContain("青九番");
	expect(active(h)?.sourceRefs).toContain(secret.inputMessageId);

	// Exclude immediately without running closure delete or retracting utterances yet.
	await h.store.write((tx) => {
		const ref = h.memory!.shortRefs.assignInTransaction(tx, {
			conversationId: "main",
			windowKey: "test-window",
			items: [{ itemId: item.id, revision: item.revision }],
		})[0]!.ref;
		const excluded = h.memory!.excludeForForgetInTransaction(tx, {
			conversationId: "main",
			sourceRunId: "manual-exclude",
			targets: [{ ref }],
		});
		expect(excluded.status).toBe("applied");
	});

	await say(h, "次の話題");
	const prompt = h.state.calls
		.at(-1)!
		.messages.map((m) => m.content)
		.join("\n");
	expect(prompt).not.toContain("青九番");
});
