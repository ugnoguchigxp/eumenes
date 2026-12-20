import { expect, test } from "bun:test";
import { estimateTextTokens } from "../../../infrastructure/context-budget";
import type { ConversationSummary, Utterance } from "../../conversation";
import {
	buildMechanicalSummary,
	summaryRange,
} from "../service/summary-format";

const said = (at: string, text = "話") =>
	({ at, speaker: "user", text, toolCalls: [] }) as unknown as Utterance;
const summary = (text: string) => ({ text }) as ConversationSummary;

test("a summary's span starts where the one it replaces did, so a read of it reaches the conversation's beginning", () => {
	const dropped = [
		said("2026-11-28T14:49:10.000Z"),
		said("2026-11-28T14:52:40.000Z"),
	];
	expect(summaryRange(null, dropped)).toBe(
		"対象範囲: 11-28 23:49〜11-28 23:52",
	);
	const existing = summary(
		"対象範囲: 11-28 23:31〜11-28 23:48（圧縮済み履歴の要約。詳細は read_history で確認可）\n- 雑談を始めた。",
	);
	expect(summaryRange(existing, dropped)).toBe(
		"対象範囲: 11-28 23:31〜11-28 23:52",
	);
	// A summary with no span of its own (an older form) gives none to carry: the span is the dropped words'.
	expect(summaryRange(summary("- 雑談を始めた。"), dropped)).toBe(
		"対象範囲: 11-28 23:49〜11-28 23:52",
	);
	expect(buildMechanicalSummary(existing, dropped).split("\n")[0]).toBe(
		"対象範囲: 11-28 23:31〜11-28 23:52（圧縮済み履歴の簡易記録。詳細は read_history で確認可）",
	);
});

test("a full mechanical summary keeps the latest request and its outcome within budget", () => {
	const at = "2026-11-28T14:49:10.000Z";
	const reply = (text: string): Utterance => ({
		...said(at, text),
		speaker: "agent",
	});
	const request = "さっきの画面をもう一度開いてください。";
	const receipt = "「先週の予定」の画面を表示します。";
	const previous = summary("古い記録".repeat(100));
	const context = buildMechanicalSummary(previous, [
		said(at, "相談".repeat(40)),
		reply("資料".repeat(40)),
		said(at, "質問".repeat(40)),
		reply("回答".repeat(40)),
		said(at, "続き".repeat(40)),
		reply("案内".repeat(40)),
		said(at, request),
		reply(receipt),
	]);
	expect(estimateTextTokens(context)).toBeLessThanOrEqual(400);
	expect(context).toContain(request);
	expect(context).toContain(receipt);
});
