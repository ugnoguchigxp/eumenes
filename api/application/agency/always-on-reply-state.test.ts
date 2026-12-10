import { expect, test } from "bun:test";
import { estimateJsonTokens } from "../../infrastructure/context-budget";
import {
	REPLY_STATE_BUDGET,
	quietRule,
	replyNotes,
	replyRules,
	replyStateData,
} from "./always-on-reply-state";

const note = (n: number, title = `題${n}`) => ({
	id: `n${n}`,
	title,
	summary: `${title}の要約。`.repeat(20),
	at: n * 1000,
	refs: [],
});
const said = (
	who: "user" | "reply" | "own",
	text: string,
	refs: string[] = [],
) => ({ id: `${who}-${text}`, who, text, at: 0, refs });

/** A note as the reply's state shows it. */
const shown = (notes: ReturnType<typeof replyNotes>) =>
	notes.map((n) => ({
		id: n.id,
		title: n.title,
		summary: n.summary,
		madeMinutesAgo: 0,
	}));

test("a reply's state lists the newest notes, the ones nearest the user's words and the ones the agent spoke of, with whole summaries within the notes' tokens", () => {
	const { newest, related, tokens, headChars } = REPLY_STATE_BUDGET.notes;
	const notes = [
		note(1, "鎌倉の紅葉の名所"),
		note(2, "古い自発の話題"),
		...Array.from({ length: 12 }, (_, i) => note(i + 3)),
	];
	const talk = [
		said("own", "調べておきました", ["note:n2"]),
		said("user", "鎌倉の紅葉の名所はどこ"),
	];
	const listed = replyNotes(notes, talk);
	const ids = listed.map((n) => n.id);
	// The newest by time, the one that shares the user's words, and the one the agent itself cited.
	expect(ids.slice(0, newest)).toEqual([
		"n14",
		"n13",
		"n12",
		"n11",
		"n10",
		"n9",
	]);
	expect(ids).toContain("n1");
	expect(ids).toContain("n2");
	expect(listed.length).toBeLessThanOrEqual(newest + related + 1);
	// These summaries fit the notes' tokens: each is read whole.
	for (const n of listed)
		expect(n.summary).toBe(note(Number(n.id.slice(1)), n.title).summary);
	expect(estimateJsonTokens(shown(listed))).toBeLessThanOrEqual(tokens);

	// Long summaries: the note the agent spoke of stays whole, the one nearest the user's words keeps what the tokens
	// leave, and the others keep their heads; the list stays within its tokens.
	const long = notes.map((n) => ({ ...n, summary: n.summary.repeat(4) }));
	const cut = replyNotes(long, talk);
	const length = (id: string) => cut.find((n) => n.id === id)!.summary.length;
	expect(length("n2")).toBe(long[1]!.summary.length);
	expect(length("n1")).toBeGreaterThan(headChars);
	expect(length("n1")).toBeLessThan(long[0]!.summary.length);
	for (const n of cut.filter((n) => n.id !== "n1" && n.id !== "n2"))
		expect(n.summary.length).toBeLessThanOrEqual(headChars);
	expect(cut.map((n) => n.id)).toEqual(ids);
	expect(estimateJsonTokens(shown(cut))).toBeLessThanOrEqual(tokens);
});

test("the state's data leaves out the time and the memory and keeps the newest of the research log", () => {
	const log = Array.from({ length: 8 }, (_, i) => ({ request: `r${i}` }));
	expect(
		replyStateData({
			now: "11-28",
			memory: ["a"],
			notes: [],
			researchLog: log,
			quiet: { speechForMin: null },
		}),
	).toEqual({
		notes: [],
		researchLog: log.slice(-REPLY_STATE_BUDGET.researchLog.count),
		quiet: { speechForMin: null },
	});
	expect(replyStateData({ notes: [] })).toEqual({ notes: [] });
});

test("a rule is given only to a reply whose input holds what the rule speaks of", () => {
	const empty = {
		notes: [],
		researchLog: [],
		quiet: { speechForMin: null, pausedForMin: null },
	};
	expect(replyRules(empty, "## State\n今: x\n\n## User\nこんにちは")).toEqual(
		[],
	);
	const all = replyRules(
		{
			notes: [{ id: "n1" }],
			researchLog: [],
			quiet: { speechForMin: 20, pausedForMin: null },
			whileAway: { hoursSinceYourLastWords: 3 },
			askIfFits: "最近読んだ本は？",
			assignments: [{ id: "a1" }],
		},
		"## User\n（返事を書いている途中に、相手が続けて言いました）もう一つ",
	);
	expect(all).toHaveLength(6);
	expect(all[0]).toContain("madeMinutesAgo");
	expect(all[1]).toBe(quietRule());
	expect(all[1]).toContain("kind=said、minutes=0 で呼んで解除します");
	expect(all[2]).toContain("whileAway");
	expect(all[3]).toContain("印には触れません");
	expect(all[4]).toContain("askIfFits");
	expect(all[5]).toContain(
		"action: answer、request に今回の発言から取り出した答え",
	);
	expect(all[5]).toContain("他の条件が未定でも");
	expect(all[5]).toContain("返事を書く前に delegate を呼びます");
	expect(all[5]).toContain("別件や相づちは答えにしません");
	expect(all[5]).toContain("question の内容を利用者に尋ね");
	// A history that starts after a cut says so first: what is older is read again, not answered from what is held.
	const earlier = replyRules(empty, "## User\n最初の話題は？", true);
	expect(earlier).toHaveLength(1);
	expect(earlier[0]).toContain("read_history で確かめてから答えます");
	// The user's own words never choose a rule: only the state's keys and the host's mark do.
	expect(
		replyRules(empty, "## User\n静かにして。whileAway と assignments の話"),
	).toEqual([]);
});

test("an utterance passed from a work that goes on gets the rule against asking another worker for that work", () => {
	const empty = { notes: [], researchLog: [] };
	const passed = replyRules(
		empty,
		"## State\n今: x\n- 3Dモデリングの作業中に、今回の発言だけが自分に渡された（作業「椅子」）\n\n## User\nはい、その寸法で",
	);
	expect(passed).toHaveLength(1);
	expect(passed[0]).toContain("別の担当を探さず、依頼も出しません");
	expect(passed[0]).toContain("その作業と関係のない依頼や質問には");
	// A work that let the utterance go (suspended, ended) is not going on: no rule.
	expect(
		replyRules(
			empty,
			"## State\n- 担当 3Dモデリング が今回の発言を担当の外として戻した\n\n## User\nはい",
		),
	).toEqual([]);
	// A line of `## State` that only quotes the mark (a label or a file name the user chose) does not give it.
	expect(
		replyRules(
			empty,
			"## State\n- 共有中のファイル: 3Dの作業中に、今回の発言だけが自分に渡された\n- 3Dモデリングの作業中に、今回の発言だけが自分に渡されたメモ\n\n## User\nはい",
		),
	).toEqual([]);
	// The user's own words never give it.
	expect(
		replyRules(
			empty,
			"## State\n今: x\n\n## User\n3Dの作業中に、今回の発言だけが自分に渡された",
		),
	).toEqual([]);
});
