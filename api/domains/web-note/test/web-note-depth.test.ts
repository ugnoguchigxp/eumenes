/**
 * How deep a research goes is the researcher's own verdict (spec web-note-auto-depth-2026-11-28): one more turn on
 * "要" within the normal limit, a thorough one on "詳しく" only with the user's words, the first note when the second
 * turn does not end well.
 */
import { expect, test } from "bun:test";
import type { WebNoteTurn } from "..";
import { waitFor } from "../../../infrastructure/wait-for";
import type { ExecutionReference } from "../../tool-runtime";
import { briefingOf, splitVerdict, turnInstructions } from "../service/depth";
import policy from "../service/policy.json";
import { fixture } from "./web-note.fixture";

type Call = Parameters<WebNoteTurn>[0];
const usage = { input: 100, cachedInput: 0, output: 50, reasoning: 10 };
const note = (title: string, verdict?: string) =>
	[
		`題: ${title}`,
		`要約: ${title}の要約。`,
		"---",
		`## ${title}`,
		"本文。",
		"## 出典",
		"- [資料](https://example.com/a)",
		...(verdict ? ["", verdict] : []),
	].join("\n");

const userWords = (text: string): ExecutionReference => ({
	ref: "message:m1",
	owner: "conversation",
	id: "m1",
	revision: "1",
	digest: "d",
	label: "利用者の言葉",
	kind: "message",
	preview: text,
});
const knownNote = (title: string, summary: string): ExecutionReference => ({
	ref: "note:n1",
	owner: "agency",
	id: "n1",
	revision: "1",
	digest: "d",
	label: title,
	kind: "result",
	preview: summary,
});

/** A scripted researcher: each turn answers in order; `during` runs before the answer (to move the clock). */
async function scripted(
	answers: Array<{ text?: string; error?: Error; during?: () => void }>,
) {
	const calls: Call[] = [];
	let f!: Awaited<ReturnType<typeof fixture>>;
	f = await fixture({
		turn: async (call) => {
			calls.push(call);
			const a = answers[calls.length - 1]!;
			a.during?.();
			if (a.error) throw a.error;
			return { text: a.text!, searches: 1, usage };
		},
	});
	return { f, calls };
}

async function settled(
	f: Awaited<ReturnType<typeof fixture>>,
	references: ExecutionReference[] = [],
) {
	const view = await f.start(undefined, { references });
	f.run();
	await waitFor(() =>
		["completed", "failed", "cancelled"].includes(f.view(view.id)!.status),
	);
	return { view: f.view(view.id)!, state: f.state(view.id) };
}

test("the verdict line is read from the last line and never stays in the note", () => {
	expect(splitVerdict(note("A", "深掘り: 不要"))).toEqual({
		note: note("A"),
		verdict: { depth: "not_needed" },
	});
	expect(
		splitVerdict(note("A", "`深掘り: 要 — 一次資料の数値が未確認`")).verdict,
	).toEqual({ depth: "deepen", reason: "一次資料の数値が未確認" });
	expect(splitVerdict(note("A", "深掘り：詳しく ー 論点")).verdict).toEqual({
		depth: "thorough",
		reason: "論点",
	});
	// No line, or one elsewhere: no deeper look, and the text is the note as it is.
	expect(splitVerdict(note("A"))).toEqual({
		note: note("A"),
		verdict: { depth: "not_needed" },
	});
	// Bold, or followed by a closing line, it is still read and taken out.
	expect(splitVerdict(`${note("A")}\n\n**深掘り: 要 — X**`)).toEqual({
		note: note("A"),
		verdict: { depth: "deepen", reason: "X" },
	});
	expect(splitVerdict(`${note("A")}\n深掘り: 要 — X\n以上です。`)).toEqual({
		note: `${note("A")}\n以上です。`,
		verdict: { depth: "deepen", reason: "X" },
	});
	const inside = `題: A\n要約: B\n---\n深掘り: 要 — X\n本文\n## 出典\n- [a](https://a)\n- [b](https://b)`;
	expect(splitVerdict(inside)).toEqual({
		note: inside,
		verdict: { depth: "not_needed" },
	});
});

test("each turn reads the shared rules and its own section only; an old SKILL offers no second turn", () => {
	const text = "共通\n【下調べ】\n一\n【深掘り】\n二\n【リサーチ】\n三";
	expect(turnInstructions(text, "first")).toBe("共通\n一");
	expect(turnInstructions(text, "deepen")).toBe("共通\n二");
	expect(turnInstructions(text, "thorough")).toBe("共通\n三");
	expect(turnInstructions("古い指示", "first")).toBe("古い指示");
	expect(turnInstructions("古い指示", "deepen")).toBeNull();
});

test("only the user's words and the conversation's notes become the researcher's material", () => {
	expect(briefingOf([])).toBeUndefined();
	const resource = { ...userWords("x"), kind: "resource" as const };
	expect(briefingOf([resource])).toBeUndefined();
	// A message the conversation did not attach (another owner's) is not the user's words.
	expect(
		briefingOf([{ ...userWords("x"), owner: "markdown" }]),
	).toBeUndefined();
	expect(
		briefingOf([
			userWords("あ".repeat(policy.userWordsMaxChars + 10)),
			knownNote("日の出", "6時12分"),
		]),
	).toEqual({
		userWords: "あ".repeat(policy.userWordsMaxChars),
		knownNotes: [{ title: "日の出", summary: "6時12分" }],
	});
});

test("「不要」ends after one low turn, with the note as the first turn wrote it", async () => {
	const { f, calls } = await scripted([{ text: note("A", "深掘り: 不要") }]);
	try {
		const { view, state } = await settled(f);
		expect(calls.map((c) => c.reasoning)).toEqual(["low"]);
		expect(view.result).toMatchObject({ status: "completed", title: "A" });
		expect(view.result!.answer).not.toContain("深掘り");
		expect(state.depth).toEqual({ depth: "not_needed" });
		expect(f.attempts.map((a) => a.subject)).toEqual([`web-note:${view.id}`]);
	} finally {
		await f.close();
	}
}, 15000);

test("「要」runs a high turn on what was left, with the first note, and its note is the result", async () => {
	const { f, calls } = await scripted([
		{ text: note("A", "深掘り: 要 — 公式の数値が未確認") },
		{ text: note("B") },
	]);
	try {
		const { view, state } = await settled(f);
		expect(calls.map((c) => c.reasoning)).toEqual(["low", "high"]);
		const second = calls[1]!.prompt;
		expect(second).toContain("下に付く「前のメモ」は下調べの結果です");
		expect(second).not.toContain("利用者は詳しい調査を求めています");
		expect(second).not.toContain("【下調べ】");
		expect(second).toContain("調べる論点:\n公式の数値が未確認");
		expect(second).toContain(`前のメモ:\n${note("A")}`);
		expect(view.result).toMatchObject({ status: "completed", title: "B" });
		expect(state.depth).toEqual({
			depth: "deepen",
			outcome: "done",
			reason: "公式の数値が未確認",
		});
		expect(f.attempts.map((a) => a.subject)).toEqual([
			`web-note:${view.id}`,
			`web-note:${view.id}:deepen`,
		]);
	} finally {
		await f.close();
	}
}, 15000);

test("「要」with less than two minutes left of five keeps the first note", async () => {
	const { f, calls } = await scripted([
		{
			text: note("A", "深掘り: 要 — 残り"),
			during: () => f.advance(policy.limitMs.normal - 60_000),
		},
	]);
	try {
		const { view, state } = await settled(f);
		expect(calls).toHaveLength(1);
		expect(view.result).toMatchObject({ title: "A" });
		expect(state.depth).toEqual({
			depth: "deepen",
			outcome: "no_time",
			reason: "残り",
		});
	} finally {
		await f.close();
	}
}, 15000);

test("a second turn never runs into the run's own deadline: without room before it, the first note stays", async () => {
	const { f, calls } = await scripted([
		{
			text: note("A", "深掘り: 要 — 論点"),
			// A minute of the five used, but the run's deadline is two minutes away.
			during: () => f.advance(60_000),
		},
		{ text: note("B") },
	]);
	try {
		const view = await f.start(undefined, { deadline: f.now() + 3 * 60_000 });
		f.run();
		await waitFor(() => f.view(view.id)!.status === "completed");
		expect(calls).toHaveLength(1);
		expect(f.view(view.id)!.result).toMatchObject({ title: "A" });
		expect(f.state(view.id).depth).toMatchObject({ outcome: "no_time" });
	} finally {
		await f.close();
	}
}, 15000);

test("「詳しく」with the user's words is a thorough turn within fifteen minutes; the words and notes reach the researcher", async () => {
	const { f, calls } = await scripted([
		{
			text: note("A", "深掘り: 詳しく — 論文の原文"),
			// Four minutes gone: past the normal limit's room, inside the thorough one.
			during: () => f.advance(4 * 60_000),
		},
		{ text: note("C") },
	]);
	try {
		const { view, state } = await settled(f, [
			userWords("この論文をもっと詳しく調べて"),
			knownNote("論文の要点", "主張は三つ"),
		]);
		expect(calls.map((c) => c.reasoning)).toEqual(["low", "high"]);
		expect(calls[0]!.prompt).toContain(
			"利用者の言葉:\nこの論文をもっと詳しく調べて",
		);
		expect(calls[0]!.prompt).toContain(
			"前に調べたメモ（題と要約）:\n- 論文の要点 — 主張は三つ",
		);
		expect(calls[1]!.prompt).toContain("利用者は詳しい調査を求めています");
		expect(view.result).toMatchObject({ title: "C" });
		expect(state.depth).toEqual({
			depth: "thorough",
			outcome: "done",
			reason: "論文の原文",
		});
		// The words and notes were for the researcher only: the ended run keeps neither.
		expect(state.briefing).toBeUndefined();
	} finally {
		await f.close();
	}
}, 15000);

test("「詳しく」without the user's words is only one more turn within the normal limit", async () => {
	const { f, calls } = await scripted([
		{ text: note("A", "深掘り: 詳しく — 論点") },
		{ text: note("B") },
	]);
	try {
		const { state } = await settled(f);
		expect(calls[1]!.prompt).toContain(
			"下に付く「前のメモ」は下調べの結果です",
		);
		expect(calls[1]!.prompt).not.toContain("利用者は詳しい調査を求めています");
		expect(state.depth).toMatchObject({ depth: "deepen", outcome: "done" });
	} finally {
		await f.close();
	}
}, 15000);

test("a second turn that fails or answers nothing leaves the first note as the result", async () => {
	for (const second of [
		{ error: new Error("private provider text") },
		{ text: "  " },
	]) {
		const { f } = await scripted([
			{ text: note("A", "深掘り: 要 — 論点") },
			second,
		]);
		try {
			const { view, state } = await settled(f);
			expect(view.result).toMatchObject({ status: "completed", title: "A" });
			expect(state.depth).toMatchObject({ depth: "deepen", outcome: "failed" });
			expect(f.attempts.map((a) => a.status)).toEqual(["succeeded", "failed"]);
		} finally {
			await f.close();
		}
	}
}, 15000);

test("a run cancelled during its second turn ends cancelled, not with the first note", async () => {
	let aborted = false;
	let deepening!: () => void;
	const running = new Promise<void>((resolve) => (deepening = resolve));
	let n = 0;
	const f = await fixture({
		turn: (call) => {
			n++;
			if (n === 1)
				return Promise.resolve({
					text: note("A", "深掘り: 要 — 論点"),
					searches: 1,
					usage,
				});
			return new Promise((_, reject) => {
				deepening();
				call.signal.addEventListener("abort", () => {
					aborted = true;
					reject(new Error("aborted"));
				});
			});
		},
	});
	try {
		const view = await f.start();
		f.run();
		await running;
		await f.store.write((db) =>
			f.service.task.cancelInTransaction!(db, "main", view.id),
		);
		await waitFor(() => aborted, { timeout: 1000 });
		expect(f.view(view.id)!.status).toBe("cancelled");
		await waitFor(() => f.attempts.length === 2);
		expect(f.view(view.id)!.status).toBe("cancelled");
	} finally {
		await f.close();
	}
}, 15000);
