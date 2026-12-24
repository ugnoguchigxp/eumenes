import { handoff } from "./generation.fixture";
import { expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import type { ToolchainCard } from "../../capabilities";
import { waitFor } from "../../../infrastructure/wait-for";
import type { AgencyLayerPort, AssignmentRequest } from "../contracts";
import {
	finishWorkIntake,
	saveWorkIntake,
	workIntake,
} from "../repository/work-intake";
import { IMAGE, INSTANT, choice, setup } from "./generation.fixture";

const CLAUDE: ToolchainCard = {
	...IMAGE,
	id: "fake.claude",
	revisionId: "toolchain:fake.claude@1",
	functionName: "fake_claude",
	title: "Claude Code",
	execution: "command",
};
const WEB: ToolchainCard = {
	...CLAUDE,
	id: "web.note",
	revisionId: "toolchain:web.note@1",
	title: "Web調べもの",
	execution: "task",
};
const CALENDAR: ToolchainCard = {
	...CLAUDE,
	id: "fake.calendar",
	revisionId: "toolchain:fake.calendar@1",
	functionName: "fake_calendar",
	title: "カレンダー",
	summary: "登録済みの予定を表示する",
};
const request =
	"Claude Code に盤面の更新を反映する改修とテストを依頼してください。";
const acceptedText = "Claude Codeへの依頼を受け付けました。";

function work(override: Record<string, unknown> = {}) {
	return choice({
		choice: "execute",
		kind: "development",
		authority: request,
		basis: "user",
		request: "盤面の更新を反映する改修とテストを行ってください。",
		...override,
	});
}

function feature(text: string, lookupOnly = false) {
	return work({
		kind: "feature",
		query: "カレンダー",
		authority: text,
		request: text,
		lookupOnly,
	});
}

function recorder(onServe?: () => void) {
	const assigned: AssignmentRequest[] = [];
	const agency: AgencyLayerPort = {
		servesRepliesInTransaction: () => {
			onServe?.();
			return true;
		},
		assign: () => {
			throw new Error("work_must_be_checkpointed");
		},
		assignWorkInTransaction(_db, assignment) {
			return {
				status: "accepted",
				id: `assignment-${assigned.length + 1}`,
				committed: () => assigned.push(assignment),
			};
		},
	};
	return { agency, assigned };
}

test("only a unique exact name or ID from the public launcher queues a display", async () => {
	const { agency, assigned } = recorder();
	const entry = {
		toolchainId: null,
		toolchainRevisionId: null,
		artifactRevisionId: "artifact:calendar.daily@1",
		title: "今日の日程",
		launcher: { label: "日程ボード" },
	};
	const h = await setup({
		agency,
		artifactCatalog: {
			artifactsInTransaction: () => [
				entry,
				{
					...entry,
					artifactRevisionId: "artifact:calendar.weekly@1",
					launcher: { label: "日程ボード" },
				},
				{
					...entry,
					artifactRevisionId: "artifact:calendar.detail@1",
					launcher: { label: "詳細日程", group: "日程" },
				},
			],
		},
	});
	try {
		const open = async (query: string) => {
			const text = `${query}を表示して`;
			h.state.steps.push(
				handoff,
				choice({
					choice: "open_artifact",
					basis: "user",
					query,
					authority: text,
				}),
			);
			return h.say(text);
		};
		const unique = await open("ＣＡＬＥＮＤＡＲ．ＤＡＩＬＹ");
		expect(unique.artifactOpenRevisionId).toBe(entry.artifactRevisionId);
		expect(h.dialogue.answerText(unique.id)).toBe(
			"「日程ボード」の画面を表示します。",
		);
		const ambiguous = await open("日程ボード");
		expect(ambiguous.artifactOpenRevisionId).toBeUndefined();
		expect(h.dialogue.answerText(ambiguous.id)).toContain(
			"どの画面を表示しますか？",
		);
		expect(h.dialogue.answerText(ambiguous.id)).toContain(
			"artifact:calendar.weekly@1",
		);
		for (const query of ["詳細日程", "未登録画面"]) {
			const missing = await open(query);
			expect(missing.artifactOpenRevisionId).toBeUndefined();
			expect(h.dialogue.answerText(missing.id)).toContain(
				"特定できませんでした",
			);
		}
		expect(assigned).toEqual([]);
		expect(h.state.standing).toEqual([]);
	} finally {
		await h.close();
	}
});

test("a display decision cannot survive a change of publication before adoption", async () => {
	const { agency, assigned } = recorder();
	let artifactRevisionId = "artifact:calendar.daily@1";
	const h = await setup({
		agency,
		artifactCatalog: {
			artifactsInTransaction: () => [
				{
					toolchainId: null,
					toolchainRevisionId: null,
					artifactRevisionId,
					title: "日程ボード",
				},
			],
		},
	});
	try {
		const accept = h.larm.acceptInTransaction;
		if (!accept) throw new Error("missing_fixture_adoption");
		h.larm.acceptInTransaction = (db, receipt) => {
			artifactRevisionId = "artifact:calendar.daily@2";
			return accept(db, receipt);
		};
		const text = "日程ボードを開いて";
		h.state.steps.push(
			handoff,
			choice({
				choice: "open_artifact",
				basis: "user",
				query: "日程ボード",
				authority: text,
			}),
		);
		const run = await h.say(text);
		expect(run.artifactOpenRevisionId).toBeUndefined();
		expect(h.dialogue.answerText(run.id)).toContain("公開状態が変わった");
		expect(assigned).toEqual([]);
	} finally {
		await h.close();
	}
});

test("an explicit request is dispatched before generating any prose reply", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [WEB, CLAUDE],
		developmentAgent: WEB.id,
	});
	try {
		h.state.steps.push(handoff, work({ assignee: "Claude Code" }), {
			text: "担当に依頼します。",
		});
		const run = await h.say(request);
		expect(h.state.calls).toHaveLength(2);
		expect(h.state.standing).toEqual([[CLAUDE.id]]);
		expect(assigned).toMatchObject([
			{ toolchainId: CLAUDE.id, source: { messageId: run.inputMessageId } },
		]);
		expect(h.dialogue.answerText(run.id)).toBe(acceptedText);
		expect(h.store.read((db) => workIntake(db, run.id))).toMatchObject({
			state: "accepted",
			assignment: "assignment-1",
			plan: null,
		});
	} finally {
		await h.close();
	}
});

for (const words of [
	"時刻の境界をClaude Codeが直し、Codex CLIが変更を読み、回帰試験が通るまで修正して。",
	"この不具合をClaude Codeで直して、ちゃんと動くところまで確認して。",
])
	test(
		"a coordinated request keeps the named roles and verification conditions: " +
			words,
		async () => {
			const { agency, assigned } = recorder();
			const supervisor = {
				...WEB,
				id: "development-supervision.request",
				revisionId: "toolchain:development-supervision.request@2",
				title: "開発監督",
				functionName: "development_supervision",
			};
			const h = await setup({
				agency,
				cards: [CLAUDE, supervisor],
				developmentAgent: CLAUDE.id,
			});
			try {
				h.state.steps.push(
					handoff,
					work({ assignee: supervisor.id, authority: words, request: words }),
				);
				await h.say(words);
				expect(assigned).toHaveLength(1);
				expect(assigned[0]).toMatchObject({
					toolchainId: supervisor.id,
					request: words,
					source: { request: words },
				});
			} finally {
				await h.close();
			}
		},
	);

test("catalog lookup returns a verified match and usage without assigning the work", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [CLAUDE, CALENDAR],
		developmentAgent: CLAUDE.id,
	});
	try {
		const search = "登録済みのカレンダーを探して使い方を教えてください。";
		h.state.steps.push(handoff, feature(search, true));
		const found = await h.say(search);
		expect(h.dialogue.answerText(found.id)).toBe(
			`「カレンダー」が登録されています。\n${CALENDAR.summary}`,
		);
		expect(assigned).toEqual([]);

		const open = "カレンダーを開いてください。";
		h.state.steps.push(
			handoff,
			work({
				kind: "feature",
				query: CALENDAR.id,
				authority: open,
				request: open,
			}),
		);
		const opened = await h.say(open);
		expect(h.dialogue.answerText(opened.id)).toBe(
			"カレンダーへの依頼を受け付けました。",
		);
		expect(assigned).toMatchObject([{ toolchainId: CALENDAR.id }]);
		expect(h.state.searchSlots).toHaveLength(2);
		expect(h.state.standing).toEqual([[CALENDAR.id], [CALENDAR.id]]);
	} finally {
		await h.close();
	}
});

test("an unmatched feature does not dispatch to a general or absent assignee", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [CLAUDE, WEB],
		developmentAgent: CLAUDE.id,
	});
	try {
		const text = "カレンダーを開いてください。";
		h.state.steps.push(handoff, feature(text), choice({ choice: CLAUDE.id }));
		const run = await h.say(text);
		expect(h.dialogue.answerText(run.id)).toContain(
			"依頼に合う機能を特定できませんでした",
		);
		expect(assigned).toEqual([]);
	} finally {
		await h.close();
	}
});

test.each([
	{ result: "東京は12時です。", state: "accepted", answer: "東京は12時です。" },
	{
		result: null,
		state: "failed",
		answer: "「時計」の実行結果を取得できませんでした。",
	},
])(
	"an instant feature replies with the confirmed result ($state)",
	async ({ result, state, answer }) => {
		const { agency, assigned } = recorder();
		const h = await setup({ agency, cards: [INSTANT] });
		try {
			const text = "登録済みの時計で東京の時刻を調べてください。";
			h.state.instantAnswer = result;
			h.state.steps.push(
				handoff,
				work({
					kind: "feature",
					query: INSTANT.id,
					authority: text,
					request: text,
				}),
				choice({ choice: INSTANT.id, inputs: { city: "東京" } }),
			);
			const run = await h.say(text);
			expect(h.dialogue.answerText(run.id)).toBe(answer);
			expect(h.store.read((db) => workIntake(db, run.id))).toMatchObject({
				state,
				assignment: null,
				say: answer,
			});
			expect(assigned).toEqual([]);
		} finally {
			await h.close();
		}
	},
);

test("the instant feature fills its inputs from the conversation history it reread", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({ agency, cards: [INSTANT] });
	try {
		const earlier = "場所は京都市です。この発言は条件の共有です。";
		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "条件を受け取りました。",
		});
		await h.say(earlier);
		const text = "先ほどの条件で、登録済みの時計を使って時刻を調べてください。";
		h.state.instantAnswer = "京都は12時です。";
		h.state.steps.push(
			handoff,
			choice({ choice: "lookup_history", query: "京都市" }),
			work({
				kind: "feature",
				query: INSTANT.id,
				authority: text,
				request: "共有した場所の現在時刻を調べてください。",
			}),
			choice({ choice: INSTANT.id, inputs: { city: "京都市" } }),
		);
		const run = await h.say(text);
		const fill = h.state.calls.at(-1);
		expect(fill?.messages.at(-1)?.content).toContain(
			`## Referenced history\n- 利用者: ${earlier}`,
		);
		expect(h.dialogue.answerText(run.id)).toBe("京都は12時です。");
		expect(assigned).toEqual([]);
	} finally {
		await h.close();
	}
});

test("an instant feature that returns needsInput waits for the user and does not record a completed instant selection", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({ agency, cards: [INSTANT] });
	try {
		const text = "登録済みの時計を使って時刻を調べてください。";
		h.state.instantAnswer = "都市名を教えてください。";
		h.state.instantNeedsInput = true;
		h.state.steps.push(
			handoff,
			work({
				kind: "feature",
				query: INSTANT.id,
				authority: text,
				request: "現在時刻を調べてください。",
			}),
			choice({ choice: INSTANT.id, inputs: { city: "不明" } }),
		);
		const run = await h.say(text);
		expect(h.dialogue.answerText(run.id)).toBe("都市名を教えてください。");
		expect(h.store.read((db) => workIntake(db, run.id))).toMatchObject({
			state: "waiting",
			say: "都市名を教えてください。",
		});
		expect(
			h.state.selections.filter(
				(s) => s.runId === run.id && s.decision === "toolchain",
			),
		).toEqual([]);
		expect(assigned).toEqual([]);
	} finally {
		await h.close();
	}
});

test("discussion and an unrelated assent do not dispatch, but assent to a proposal binds its version", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [CLAUDE],
		developmentAgent: CLAUDE.id,
	});
	try {
		const first = "先に計画だけ相談します。";
		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "盤面の更新を読み取り、改修して試験する方針を提案します。",
		});
		const proposal = await h.say(first);
		h.state.steps.push(
			handoff,
			work({
				authority: "その方針で実装してください",
				basis: "proposal",
				basisRef: proposal.answerMessageId,
			}),
		);
		const accepted = await h.say("その方針で実装してください");
		expect(assigned).toHaveLength(1);
		expect(assigned[0]!.basisRefs).toEqual([
			accepted.inputMessageId,
			proposal.answerMessageId!,
		]);

		h.state.steps.push(handoff, choice({ choice: "reply" }), {
			text: "いつでもお知らせください。",
		});
		await h.say("はい、ありがとう。");
		expect(assigned).toHaveLength(1);

		const staleApproval = work({
			authority: "前の方針で実行してください",
			basis: "proposal",
			basisRef: proposal.answerMessageId,
		});
		h.state.steps.push(handoff, staleApproval, staleApproval);
		await h.say("前の方針で実行してください");
		expect(assigned).toHaveLength(1);
	} finally {
		await h.close();
	}
});

test("one missing target is asked once and the answer resumes the same work", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [CLAUDE],
		developmentAgent: CLAUDE.id,
	});
	try {
		h.state.steps.push(
			handoff,
			work({
				choice: "ask",
				authority: "読み取り部分を直してください。",
				request: "読み取り部分を直す。",
				say: "どのプロジェクトの読み取り部分ですか？",
			}),
		);
		const initial = await h.say("読み取り部分を直してください。");
		expect(h.dialogue.answerText(initial.id)).toBe(
			"どのプロジェクトの読み取り部分ですか？",
		);
		expect(assigned).toHaveLength(0);
		expect(h.store.read((db) => workIntake(db, initial.id)?.state)).toBe(
			"waiting",
		);
		h.state.steps.push(
			handoff,
			work({
				authority: "対戦アプリです",
				basis: "answer",
				request: "対戦アプリの読み取り部分を修正し、テストしてください。",
			}),
		);
		const resumed = await h.say("対戦アプリです");
		expect(h.dialogue.answerText(resumed.id)).toBe(acceptedText);
		expect(assigned).toHaveLength(1);
		expect(assigned[0]!.basisRefs).toEqual([
			resumed.inputMessageId,
			initial.answerMessageId!,
			initial.inputMessageId,
		]);
		expect(h.store.read((db) => workIntake(db, resumed.id)?.id)).toBe(
			initial.id,
		);
	} finally {
		await h.close();
	}
});

test("an unavailable named assignee is never replaced by the default", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [WEB, CLAUDE],
		searches: [[WEB.id]],
		developmentAgent: WEB.id,
	});
	try {
		h.state.steps.push(handoff, work({ assignee: "Claude Code" }));
		const run = await h.say(request);
		expect(h.dialogue.answerText(run.id)).toContain("担当を検索しました");
		expect(assigned).toHaveLength(0);
		expect(h.store.read((db) => workIntake(db, run.id)?.state)).toBe("failed");
	} finally {
		await h.close();
	}
});

test("a changed candidate revision is searched again and assigned once", async () => {
	const cards = [CLAUDE];
	let h: Awaited<ReturnType<typeof setup>> | undefined;
	const { agency, assigned } = recorder(() => {
		if (h?.state.searchSlots.length === 1)
			cards[0] = { ...CLAUDE, revisionId: "toolchain:fake.claude@2" };
	});
	h = await setup({ agency, cards, developmentAgent: CLAUDE.id });
	try {
		h.state.steps.push(handoff, work());
		const run = await h.say(request);
		expect(h.dialogue.answerText(run.id)).toBe(acceptedText);
		expect(h.state.searchSlots).toHaveLength(2);
		expect(assigned).toMatchObject([{ revisionId: "toolchain:fake.claude@2" }]);
	} finally {
		await h.close();
	}
});

test("a request to proceed quietly records a screen-only receipt", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [CLAUDE],
		developmentAgent: CLAUDE.id,
	});
	try {
		h.state.steps.push(
			handoff,
			work({ authority: "すぐ改修してください", screenOnly: true }),
		);
		const run = await h.say("返事を読み上げず、すぐ改修してください");
		expect(h.dialogue.answerText(run.id)).toBe(acceptedText);
		expect(h.dialogue.answerScreenOnly(run.id)).toBe(true);
		expect(assigned).toHaveLength(1);
	} finally {
		await h.close();
	}
});

test.each([false, true])(
	"queue recovery uses the persisted decision and never duplicates an existing receipt (%s)",
	async (hasReceipt) => {
		const { agency, assigned } = recorder();
		const h = await setup({
			agency,
			cards: [CLAUDE],
			developmentAgent: CLAUDE.id,
			autoStart: false,
		});
		const gate = Promise.withResolvers<void>();
		try {
			const stream = h.larm.executeStream!;
			h.larm.executeStream = (...args) => {
				if (args[6]?.outputSchema) h.state.gate = gate.promise;
				return stream(...args);
			};
			h.state.steps.push(handoff, work());
			const run = await h.dialogue.submit({
				requestId: crypto.randomUUID(),
				conversationId: "main",
				text: request,
			});
			const job = h.queue.get(run.jobId!)!;
			await h.queue.tick();
			await waitFor(() => h.state.calls.length === 2);
			await h.store.write((db) => {
				const source = h.conversation.sourceInTransaction(
					db,
					run.inputMessageId,
				);
				if (source.state !== "available")
					throw new Error("fixture_source_missing");
				expect(
					saveWorkIntake(db, {
						runId: run.id,
						plan: { kind: "development", request },
						sources: [{ id: run.inputMessageId, revision: source.revision }],
						screenOnly: false,
					}),
				).toBe(true);
				if (hasReceipt)
					expect(
						finishWorkIntake(db, run.id, {
							state: "accepted",
							say: acceptedText,
							assignment: "prior-assignment",
						}),
					).toBe(true);
			});
			const later = await h.dialogue.submit({
				requestId: crypto.randomUUID(),
				conversationId: "main",
				text: "おはようございます。",
			});
			h.state.steps.push(handoff, choice({ choice: "reply" }), {
				text: "おはようございます。",
			});
			expect(await h.queue.recover()).toBe(1);
			expect(h.queue.get(job.id)?.state).toBe("interrupted");
			h.state.gate = null;
			gate.resolve();
			h.start();
			const done = await h.dialogue.waitForTerminal(run.id);
			expect(done?.status).toBe("completed");
			expect(h.dialogue.answerText(run.id)).toBe(acceptedText);
			expect(assigned).toHaveLength(hasReceipt ? 0 : 1);
			expect((await h.dialogue.waitForTerminal(later.id))?.status).toBe(
				"completed",
			);
			expect(h.dialogue.answerText(later.id)).toBe("おはようございます。");
			expect(h.state.calls).toHaveLength(5);
			expect(
				JSON.parse(h.state.calls[3]!.messages.at(-1)!.content),
			).toMatchObject({
				user: "おはようございます。",
				following: [],
			});
			expect(await h.queue.recover()).toBe(0);
		} finally {
			gate.resolve();
			await h.close();
		}
	},
);

test("a direct web research request uses the registered research assignee", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [WEB, CLAUDE],
		developmentAgent: CLAUDE.id,
	});
	try {
		const research = "公開情報を調べて、公式の出典と日付を確認してください";
		h.state.steps.push(
			handoff,
			work({ authority: research, kind: "research", request: research }),
		);
		await h.say(research);
		expect(assigned).toMatchObject([
			{ toolchainId: WEB.id, request: research },
		]);
	} finally {
		await h.close();
	}
});

test("a decision with no current user evidence does not acquire a work receipt", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [CLAUDE],
		developmentAgent: CLAUDE.id,
	});
	try {
		h.state.steps.push(handoff, work(), work());
		const run = await h.say("このサンプルの文面を解説してください。");
		expect(h.state.calls).toHaveLength(3);
		expect(h.store.read((db: Database) => workIntake(db, run.id))).toBeNull();
		expect(assigned).toHaveLength(0);
	} finally {
		await h.close();
	}
});

test("an unnamed feature search suppresses default development standing and passes avoidWhen", async () => {
	const { agency, assigned } = recorder();
	const CALENDAR_WITH_AVOID: ToolchainCard = {
		...CALENDAR,
		avoidWhen: ["コードの実装や修正を頼まれた"],
	};
	const h = await setup({
		agency,
		cards: [CLAUDE, CALENDAR_WITH_AVOID],
		developmentAgent: CLAUDE.id,
	});
	try {
		const text = "登録済みの予定を確認できる機能を使ってください。";
		h.state.steps.push(
			handoff,
			work({
				kind: "feature",
				query: "予定確認",
				authority: text,
				request: text,
			}),
			choice({ choice: CALENDAR_WITH_AVOID.id }),
		);
		const run = await h.say(text);
		expect(h.state.standing).toEqual([undefined]);
		const selectionCall = h.state.calls.at(-1)!;
		const payload = JSON.parse(selectionCall.messages.at(-1)!.content) as {
			candidates: Array<{ id: string; avoidWhen?: string[] }>;
		};
		expect(payload.candidates).toEqual([
			expect.objectContaining({
				id: CALENDAR_WITH_AVOID.id,
				avoidWhen: ["コードの実装や修正を頼まれた"],
			}),
		]);
		expect(h.dialogue.answerText(run.id)).toBe(
			"カレンダーへの依頼を受け付けました。",
		);
		expect(assigned).toMatchObject([{ toolchainId: CALENDAR_WITH_AVOID.id }]);
	} finally {
		await h.close();
	}
});

test("an unnamed feature lookup does not report the default development agent when only it is returned", async () => {
	const { agency, assigned } = recorder();
	const h = await setup({
		agency,
		cards: [CLAUDE],
		developmentAgent: CLAUDE.id,
	});
	try {
		const text = "登録済みの翻訳機能はありますか？";
		h.state.steps.push(
			handoff,
			work({
				kind: "feature",
				query: "翻訳",
				authority: text,
				request: text,
				lookupOnly: true,
			}),
		);
		const run = await h.say(text);
		expect(h.state.standing).toEqual([undefined]);
		expect(h.dialogue.answerText(run.id)).toContain(
			"依頼に合う機能を特定できませんでした",
		);
		expect(assigned).toEqual([]);
	} finally {
		await h.close();
	}
});

test("an unassigned development misclassification that fails argument fill evaluates features without Claude standing", async () => {
	const { agency, assigned } = recorder();
	const CLAUDE_DIRECT: ToolchainCard = {
		...CLAUDE,
		commandInputs: {
			type: "object",
			properties: { session: { type: "string", enum: ["current", "new"] } },
			additionalProperties: false,
		},
	};
	const h = await setup({
		agency,
		cards: [CLAUDE_DIRECT, CALENDAR],
		developmentAgent: CLAUDE_DIRECT.id,
	});
	try {
		const text = "予定表を開いてください。";
		h.state.steps.push(
			handoff,
			work({
				kind: "development",
				authority: text,
				request: text,
			}),
			choice({ choice: "none" }),
			choice({ choice: CALENDAR.id }),
		);
		const run = await h.say(text);
		expect(h.state.standing).toEqual([[CLAUDE_DIRECT.id], undefined]);
		expect(h.dialogue.answerText(run.id)).toBe(
			"カレンダーへの依頼を受け付けました。",
		);
		expect(assigned).toMatchObject([{ toolchainId: CALENDAR.id }]);
	} finally {
		await h.close();
	}
});

test("an unassigned development misclassification with no matching feature cancels work intake and falls back to talk", async () => {
	const { agency, assigned } = recorder();
	const CLAUDE_DIRECT: ToolchainCard = {
		...CLAUDE,
		commandInputs: {
			type: "object",
			properties: { session: { type: "string", enum: ["current", "new"] } },
			additionalProperties: false,
		},
	};
	const h = await setup({
		agency,
		cards: [CLAUDE_DIRECT, WEB],
		developmentAgent: CLAUDE_DIRECT.id,
	});
	try {
		const text = "ちょっと気分転換に雑談しよう。";
		h.state.steps.push(
			handoff,
			work({
				kind: "development",
				authority: text,
				request: text,
			}),
			choice({ choice: "none" }),
			{ text: "もちろんです、何かお話ししましょうか。" },
		);
		const run = await h.say(text);
		expect(h.state.standing).toEqual([[CLAUDE_DIRECT.id], undefined]);
		expect(h.store.read((db: Database) => workIntake(db, run.id)?.state)).toBe(
			"cancelled",
		);
		expect(h.dialogue.answerText(run.id)).toBe(
			"もちろんです、何かお話ししましょうか。",
		);
		const savedReply = h.store
			.read((db: Database) =>
				h.conversation.input.utterancesAfterInTransaction(
					db,
					run.conversationId,
					0,
				),
			)
			.find((u) => u.text === "もちろんです、何かお話ししましょうか。");
		expect(savedReply?.toolCalls ?? []).toEqual([]);
		expect(assigned).toEqual([]);
	} finally {
		await h.close();
	}
});
