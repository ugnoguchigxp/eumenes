/**
 * How deep a research goes is closed inside the researcher (spec web-note-auto-depth-2026-11-28): a research the user
 * asked for is handed the user's words and the conversation's notes and may run a thorough look; the conversation
 * agent's own input holds nothing of depth.
 */
import { expect, test } from "bun:test";
import { agendaReplySystem } from "eumenes-agency/agenda";
import { waitFor } from "../../infrastructure/wait-for";
import { agendaFixture, replyWith } from "./always-on.fixture";

const note = (title: string, verdict = "深掘り: 不要") =>
	`題: ${title}\n要約: ${title}の要約。\n---\n## ${title}\n本文。\n\n${verdict}`;

/** Words that would give the conversation agent a say in how deep a research goes. */
const DEPTH_WORDS = [
	"詳しさ",
	"深掘り",
	"短め",
	"長め",
	"リサーチ",
	"15分",
	"5分",
];

test("a requested research is handed the user's words and the notes so far, and may run up to fifteen minutes", async () => {
	const prompts: string[] = [];
	const f = await agendaFixture({
		webNote: {
			turn: async (call) => {
				prompts.push(call.prompt);
				return {
					text: note(prompts.length === 1 ? "保存方式" : "保存方式の詳細"),
					searches: 1,
					usage: null,
				};
			},
		},
	});
	try {
		await f.start();
		await f.user("user-a", "ao", "保存方式を調べて");
		await replyWith(f, [
			{
				name: "start_preparation",
				arguments: { request: "保存方式", askedByUser: true },
			},
		]);
		await waitFor(async () => {
			await f.advance(1000);
			return f.host.inspect("ao")!.snapshot.notes.length === 1;
		});
		await f.user("user-b", "ao", "もっと詳しく調べて");
		await replyWith(
			f,
			[
				{
					name: "start_preparation",
					arguments: { request: "保存方式の詳細", askedByUser: true },
				},
			],
			{ runId: "run-2", messageIds: ["user-b"] },
		);
		await waitFor(async () => {
			await f.advance(1000);
			return f.host.inspect("ao")!.snapshot.notes.length === 2;
		});
		expect(prompts[0]).toEndWith(
			"依頼:\n保存方式\n\n利用者の言葉:\n保存方式を調べて",
		);
		expect(prompts[1]).toEndWith(
			[
				"依頼:\n保存方式の詳細",
				"利用者の言葉:\nもっと詳しく調べて",
				"前に調べたメモ（題と要約）:\n- 保存方式 — 保存方式の要約。",
			].join("\n\n"),
		);
		// The ticket waits twenty minutes; the binding's fifteen bound the run.
		const runs = f.h.store.read((db) =>
			db
				.query(
					"SELECT deadline, created_at FROM web_note_runs ORDER BY created_at",
				)
				.all(),
		) as Array<{ deadline: number; created_at: number }>;
		for (const run of runs)
			expect(run.deadline - run.created_at).toBe(15 * 60_000);
	} finally {
		await f.close();
	}
}, 30000);

test("the researcher is handed all the user said since research was last asked for, not only the last answer", async () => {
	const prompts: string[] = [];
	const f = await agendaFixture({
		webNote: {
			turn: async (call) => {
				prompts.push(call.prompt);
				return {
					text: note(`保存方式${prompts.length}`),
					searches: 1,
					usage: null,
				};
			},
		},
	});
	try {
		await f.start();
		await f.user("user-a", "ao", "保存方式を調べて");
		await replyWith(f, [
			{
				name: "start_preparation",
				arguments: { request: "保存方式", askedByUser: true },
			},
		]);
		await waitFor(async () => {
			await f.advance(1000);
			return f.host.inspect("ao")!.snapshot.notes.length === 1;
		});
		await f.advance(1000);
		await f.user("user-b", "ao", "もっと詳しく。特に書き込みの競合まで");
		// The reply asks back instead of asking for the research.
		await replyWith(f, [], { runId: "run-2", messageIds: ["user-b"] });
		await f.advance(1000);
		await f.user("user-c", "ao", "最新の情報でいいよ");
		await replyWith(
			f,
			[
				{
					name: "start_preparation",
					arguments: { request: "保存方式の競合", askedByUser: true },
				},
			],
			{ runId: "run-3", messageIds: ["user-c"] },
		);
		await waitFor(async () => {
			await f.advance(1000);
			return f.host.inspect("ao")!.snapshot.notes.length === 2;
		});
		expect(prompts[1]).toContain(
			"利用者の言葉:\nもっと詳しく。特に書き込みの競合まで\n最新の情報でいいよ\n\n",
		);
		// What came before the last research was asked for is not handed again.
		expect(prompts[1]).not.toContain("保存方式を調べて");
	} finally {
		await f.close();
	}
}, 30000);

test("the conversation agent's instructions and research tool say nothing of depth", async () => {
	const f = await agendaFixture({});
	try {
		await f.start();
		await f.user("user-a", "ao", "保存方式を調べて");
		const { seen, toolDefinitions } = await replyWith(f, []);
		const tool = toolDefinitions[0]!.find(
			(t) => t.name === "start_preparation",
		);
		expect(tool).toBeDefined();
		const text = [
			agendaReplySystem(undefined, { toolchains: true }),
			JSON.stringify(tool),
			...seen[0]!.filter((m) => m.role === "system").map((m) => m.content),
		].join("\n");
		for (const word of DEPTH_WORDS) expect(text).not.toContain(word);
		// How far and as of when are the researcher's: the agent asks for the research without asking back.
		expect(text).toContain(
			"調べ方や時点・範囲は担当が決めるので、聞き返さずに頼みます。",
		);
	} finally {
		await f.close();
	}
}, 30000);
