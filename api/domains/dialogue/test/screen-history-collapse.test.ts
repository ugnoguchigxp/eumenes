import { expect, test } from "bun:test";
import type { Utterance } from "../../conversation";
import { collapseClosedScreenUtterances } from "../service/run-screen";
import {
	buildMechanicalSummary,
	summaryMaterial,
} from "../service/summary-format";
import type { DialogueDeps } from "../service/context";

const othelloScope = (sessionId: string, outcomes?: string[]) => ({
	artifactRevisionId: "artifact:othello.board@2",
	sessionId,
	title: "オセロ",
	...(outcomes ? { outcomes } : {}),
});

test("collapseClosedScreenUtterances keeps active sessions intact and collapses closed sessions into one line", () => {
	const active = {
		artifactRevisionId: "artifact:othello.board@2",
		sessionId: "active-session",
	};
	const utterances: Utterance[] = [
		{
			conversationId: "main",
			seq: 1,
			speaker: "user",
			text: "こんにちは",
			messageId: "m1",
			at: "2026-12-06T00:00:00Z",
			toolCalls: [],
			notice: null,
		},
		{
			conversationId: "main",
			seq: 2,
			speaker: "user",
			text: "d3に置いて",
			messageId: "m2",
			at: "2026-12-06T00:01:00Z",
			toolCalls: [],
			notice: null,
			screenScope: othelloScope("closed-session"),
		},
		{
			conversationId: "main",
			seq: 3,
			speaker: "agent",
			text: "d3に置きました。AIはc3です。",
			messageId: "m3",
			at: "2026-12-06T00:01:05Z",
			toolCalls: [
				{
					name: "othello_play",
					arguments: '{"cell":"d3","revision":0}',
					result: "オセロの盤面（保存済みの対局 版1）",
				},
			],
			notice: null,
			screenScope: othelloScope("closed-session", [
				"オセロの対局結果 利用者の勝ち（利用者 40石、相手 24石）",
			]),
		},
		{
			conversationId: "main",
			seq: 4,
			speaker: "user",
			text: "今の局面は？",
			messageId: "m4",
			at: "2026-12-06T00:02:00Z",
			toolCalls: [],
			notice: null,
			screenScope: othelloScope("active-session"),
		},
		{
			conversationId: "main",
			seq: 5,
			speaker: "agent",
			text: "白が2石リードしています。",
			messageId: "m5",
			at: "2026-12-06T00:02:05Z",
			toolCalls: [
				{
					name: "othello_board",
					arguments: "{}",
					result: "オセロの盤面（保存済みの対局 版2）",
				},
			],
			notice: null,
			screenScope: othelloScope("active-session"),
		},
	];

	const collapsed = collapseClosedScreenUtterances(utterances, active);
	expect(collapsed).toHaveLength(4);
	expect(collapsed[0]!.text).toBe("こんにちは");
	expect(collapsed[1]).toMatchObject({
		seq: 3,
		speaker: "agent",
		text: "（画面「オセロ」で対局した。オセロの対局結果 利用者の勝ち（利用者 40石、相手 24石））",
		messageId: "m3",
		toolCalls: [],
		collapsedMessageIds: ["m2", "m3"],
	});
	// Active session retains user/agent utterances and toolCalls verbatim.
	expect(collapsed[2]!.text).toBe("今の局面は？");
	expect(collapsed[3]!.toolCalls).toHaveLength(1);
	// Re-collapsing is idempotent.
	expect(collapseClosedScreenUtterances(collapsed, active)).toEqual(collapsed);

	// Once the active session also closes, both sessions are collapsed independently and mechanical summary drops tool calls.
	const allClosed = collapseClosedScreenUtterances(utterances);
	expect(allClosed).toHaveLength(3);
	expect(allClosed[1]!.text).toBe(
		"（画面「オセロ」で対局した。オセロの対局結果 利用者の勝ち（利用者 40石、相手 24石））",
	);
	expect(allClosed[2]!.text).toBe("（画面「オセロ」で対局した）");
	const summary = buildMechanicalSummary(null, allClosed);
	expect(summary).toContain(
		"（画面「オセロ」で対局した。オセロの対局結果 利用者の勝ち（利用者 40石、相手 24石））",
	);
	expect(summary).not.toContain("d3に置いて");
	expect(summary).not.toContain("オセロの盤面");
	expect(summary).not.toContain("othello_play");
});

test("summaryMaterial tracks all collapsed messageIds and respects forgotten sources", () => {
	const revoked = new Set(["m2", "m3"]);
	const deps = {
		memory: {
			withheldMessagesInTransaction: () => [],
			excludedMessageIdsInTransaction: () => new Set(),
			isSourceRevokedInTransaction: (_tx: unknown, id: string) =>
				revoked.has(id),
			referenceInputs: {
				readRunInTransaction: () => null,
				readMessageInTransaction: () => null,
				isCurrentInTransaction: () => true,
			},
		},
	} as unknown as DialogueDeps;
	const closedUtterances: Utterance[] = [
		{
			conversationId: "main",
			seq: 1,
			speaker: "user",
			text: "秘密の雑談",
			messageId: "m2",
			at: "2026-12-06T00:01:00Z",
			toolCalls: [],
			notice: null,
			screenScope: othelloScope("s1"),
		},
		{
			conversationId: "main",
			seq: 2,
			speaker: "agent",
			text: "秘密への返事",
			messageId: "m3",
			at: "2026-12-06T00:01:05Z",
			toolCalls: [],
			notice: null,
			screenScope: othelloScope("s1"),
		},
		{
			conversationId: "main",
			seq: 3,
			speaker: "agent",
			text: "（画面「チェス」で対局した。チェスの対局結果 引き分け（ステイルメイト））",
			messageId: null,
			at: "2026-12-06T00:02:00Z",
			toolCalls: [],
			notice: null,
			screenScope: {
				artifactRevisionId: "artifact:chess.board@1",
				sessionId: "s2",
				title: "チェス",
				outcomes: ["チェスの対局結果 引き分け（ステイルメイト）"],
			},
		},
	];
	const collapsed = collapseClosedScreenUtterances(closedUtterances);
	const material = summaryMaterial(deps, {} as never, "main", null, collapsed);
	// Forgotten session without outcomes is dropped; synthetic outcome-only session is retained.
	expect(material.dropped).toHaveLength(1);
	expect(material.dropped[0]!.text).toContain("ステイルメイト");
	expect(material.sourceRefs).toEqual([]);
});
