import { expect, test } from "bun:test";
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

test("a reply's state lists the newest notes, the ones nearest the user's words and the ones the agent spoke of, each summary cut to its head", () => {
	const { newest, related, summaryChars } = REPLY_STATE_BUDGET.notes;
	const notes = [
		note(1, "鎌倉の紅葉の名所"),
		note(2, "古い自発の話題"),
		...Array.from({ length: 12 }, (_, i) => note(i + 3)),
	];
	const listed = replyNotes(notes, [
		said("own", "調べておきました", ["note:n2"]),
		said("user", "鎌倉の紅葉の名所はどこ"),
	]);
	const ids = listed.map((n) => n.id);
	// The newest by time, the one that shares the user's words, and the one the agent itself cited.
	expect(ids.slice(0, newest)).toEqual(["n14", "n13", "n12", "n11"]);
	expect(ids).toContain("n1");
	expect(ids).toContain("n2");
	expect(listed.length).toBeLessThanOrEqual(newest + related + 1);
	for (const n of listed) {
		expect(n.summary.length).toBeLessThanOrEqual(summaryChars);
		expect(n.summary.endsWith("…")).toBe(true);
	}
	// A short summary is left as it is.
	expect(
		replyNotes([{ ...note(1), summary: "短い" }], [said("user", "x")])[0]!
			.summary,
	).toBe("短い");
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
		"action は answer、text は今回の発言から取り出した答え",
	);
	expect(all[5]).toContain("他の条件が未定でも");
	expect(all[5]).toContain("返事を書く前にその仕事の id で");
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
