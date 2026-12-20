import { expect, test } from "bun:test";
import { waitFor } from "../../../api/infrastructure/wait-for";
import { harness } from "../../../api/application/toolchain/toolchain.fixture";
import {
	searchThenDelegate,
	type Candidate,
} from "../../../api/application/toolchain/conversation-script.fixture";
import {
	base,
	observation,
	screenAction,
	screenMove,
	showScreen,
} from "./othello-screen.fixture";

test("opponent inference waits behind a closed screen and discards an answer that arrives after closing", async () => {
	let chooses = 0;
	let closeForChoice: (() => void) | undefined;
	const h = await harness({
		parentAnswer: "置きました。",
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("オセロで利用者の相手をしています"))
				return;
			chooses++;
			closeForChoice?.();
			return {
				cell: /^- ([a-h][1-8]):/m.exec(messages.at(-1)!.content)![1],
				remark: "中央",
			};
		},
	});
	try {
		const read = async () =>
			(await (await h.request(base + "/sources/othello")).json()).data;
		const user = { conversationId: "main" };
		const start = await screenAction(
			h,
			"start",
			{ expectedRevision: "0", userColor: "white", opponent: "conversation" },
			user,
		);
		expect((await start.send()).status).toBe("accepted");
		await waitFor(async () => (await read()).opponentState === "stalled");
		expect(chooses).toBe(0);
		const screen = showScreen(h, 1);
		closeForChoice = () => {
			h.dialogue.reportScreen("main", {
				closed: { sessionId: screen.sessionId, sequence: 2 },
			});
		};
		const retry = await screenAction(
			h,
			"retry-opponent",
			{ expectedRevision: "1" },
			user,
		);
		expect((await retry.send()).status).toBe("accepted");
		await waitFor(async () => (await read()).opponentState === "stalled");
		expect(await read()).toMatchObject({ revision: 2, moveCount: 0 });
		expect(chooses).toBe(1);
		expect(h.dialogue.list("main")).toEqual([]);
		showScreen(h, 2);
		closeForChoice = undefined;
		const reopen = await screenAction(
			h,
			"retry-opponent",
			{ expectedRevision: "2" },
			user,
		);
		expect((await reopen.send()).status).toBe("accepted");
		await waitFor(async () => (await read()).moveCount === 1);
		expect(chooses).toBe(2);
	} finally {
		await h.close();
	}
});

test("board search and active offers follow opening, closing, and reopening in the same conversation", async () => {
	const isBoard = (candidate: Candidate) =>
		candidate.execution === "instant" && candidate.id === "othello.board";
	const states: string[] = [];
	const h = await harness({
		firstRound: (_tools, question, messages) => {
			const last = messages.findLast((m) => m.role === "user")!.content;
			states.push(last.slice(last.lastIndexOf("## State")));
			return searchThenDelegate(isBoard, question)(messages);
		},
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("依頼に必要な欄を埋めます")) return;
			return { choice: "othello.board", inputs: {} };
		},
	});
	try {
		const ask = async (viewing?: {
			screen: null | ReturnType<typeof observation>;
		}) => {
			states.length = 0;
			const run = await (
				await h.request("/api/runs", {
					conversationId: "main",
					requestId: crypto.randomUUID(),
					text: "オセロ、今何対何？",
					viewing,
				})
			).json();
			expect(
				(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 }))?.status,
			).toBe("completed");
			return h.dialogue.answerText(run.id) ?? "";
		};
		const assertUnexposed = () => {
			expect(states[0]).not.toContain("画面「オセロ」");
			expect(states[0]).not.toContain('"id":"othello.board"');
			expect(states[0]).not.toContain('"id":"othello.play"');
		};
		expect(await ask({ screen: null })).not.toContain("オセロの盤面（保存済み");
		assertUnexposed();
		const screen = showScreen(h);
		expect(await ask({ screen })).toStartWith(
			"オセロの盤面（保存済みの対局（画面の表示とは限らない） 版0。",
		);
		expect(states[0]).toContain('"id":"othello.board"');
		expect(states[0]).toContain('"id":"othello.play"');
		// The next message can reach the API ahead of the close report.
		expect(await ask({ screen: null })).not.toContain("オセロの盤面（保存済み");
		assertUnexposed();
		expect(
			h.dialogue.reportScreen("main", {
				closed: { sessionId: screen.sessionId, sequence: 2 },
			}),
		).toBe(true);
		// The API also drops the screen of an already-sent message once it closes.
		expect(await ask({ screen })).not.toContain("オセロの盤面（保存済み");
		assertUnexposed();
		expect(await ask({ screen: showScreen(h) })).toContain(
			"石の数 利用者 2・AI 2。利用者の番。",
		);
		expect(h.toolchain.agents.executions.list("main")).toEqual([]);
	} finally {
		await h.close();
	}
});

test("when the user must pass after the conversation's move, no intermediate notice is sent until the user can move again", async () => {
	// After black plays c1, white plays c3, black has no legal moves (pass), and white plays c5 to end the game.
	const passBoard = [
		"...WB...",
		"........",
		"WB......",
		"........",
		"WB......",
		"........",
		"........",
		"........",
	].flatMap((row) =>
		[...row].map((c) => (c === "B" ? "black" : c === "W" ? "white" : null)),
	);
	let step = 0;
	const isBoard = (candidate: Candidate) =>
		candidate.execution === "instant" && candidate.id === "othello.board";
	const h = await harness({
		memory: true,
		parentAnswer: "終局です。",
		firstRound: (_tools, question, messages) =>
			question.includes("何対何")
				? searchThenDelegate(isBoard, question)(messages)
				: undefined,
		structuredResponse(messages) {
			if (messages[0]?.content.includes("依頼に必要な欄を埋めます"))
				return { choice: "othello.board", inputs: {} };
			if (!messages[0]?.content.includes("オセロで利用者の相手をしています"))
				return;
			step++;
			const task = messages.at(-1)!.content;
			const cells = [...task.matchAll(/^- ([a-h][1-8]):/gm)].map((m) => m[1]!);
			expect(cells).toEqual(step === 1 ? ["c3", "c5"] : ["c5"]);
			return {
				cell: cells[0],
				remark: step === 1 ? "一手目" : "二手目",
			};
		},
	});
	try {
		const screen = showScreen(h, 1);
		await h.store.write((db) =>
			db
				.query(
					"INSERT INTO othello_games(id,state,revision,updated_at) VALUES('current',?,?,?)",
				)
				.run(
					JSON.stringify({
						userColor: "black",
						board: passBoard,
						turn: "black",
						events: [],
						opponent: { conversationId: "main" },
					}),
					1,
					"2026-12-06T00:00:00.000Z",
				),
		);
		const askRun = await (
			await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text: "オセロ、今何対何？",
				viewing: { screen },
			})
		).json();
		expect(
			(await h.dialogue.waitForTerminal(askRun.id, { timeoutMs: 5000 }))
				?.status,
		).toBe("completed");
		const read = async () =>
			(await (await h.request(base + "/sources/othello")).json()).data;
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		const move = await screenMove(
			h,
			{ expectedRevision: "1", cell: "c1" },
			{ conversationId: "main" },
		);
		expect((await move.send()).status).toBe("accepted");
		await waitFor(async () => (await read()).status === "over", {
			timeout: 7000,
		});
		await waitFor(
			() =>
				notices().length === 1 &&
				notices().every((run) => run.status === "completed"),
			{ timeout: 7000 },
		);
		const onlyNotice = notices().at(-1)!;
		expect(onlyNotice.requestId).toBe("othello-opponent:3");
		const context = JSON.parse(h.parentContexts.at(-1)!) as Array<{
			content: string;
		}>;
		const text = context.at(-1)!.content;
		expect(text).toContain(
			"流れ: 利用者が c1 に置き1枚返した → あなたが c3 に置き1枚返した → 利用者がパス → あなたが c5 に置き1枚返した。",
		);
		expect(text).toContain(
			"利用者に、あなたが置いた手と終局の結果を一、二文で伝えてください。",
		);
		const memory = h.memory!;
		const latest = () =>
			h.store.read((db) =>
				h.routing.latestScreenResultInTransaction?.(
					db,
					screen.artifactRevisionId,
				),
			);
		expect(memory.list()).toEqual([]);
		expect(latest()).toBe(
			"オセロの対局結果 利用者の負け（利用者 3石、相手 6石）",
		);
		// Replaying a move and starting another game preserve the last completed result.
		expect((await move.send()).status).toBe("accepted");
		const next = await screenAction(h, "start", {
			expectedRevision: "4",
			userColor: "black",
		});
		expect((await next.send()).status).toBe("accepted");
		expect(memory.list()).toHaveLength(0);
		expect(latest()).toBe(
			"オセロの対局結果 利用者の負け（利用者 3石、相手 6石）",
		);
		expect(
			memory.recall({
				text: "オセロの対局結果",
				shown: new Set(),
				omitShown: true,
				limit: 5,
				minScore: 0,
			})?.items,
		).toEqual([]);
		expect(
			h.dialogue.reportScreen("main", {
				closed: { sessionId: screen.sessionId, sequence: 2 },
			}),
		).toBe(true);
		const callsBefore = h.parentContexts.length;
		const followUp = await (
			await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text: "今日の晩ごはんどうしよう？",
				viewing: { screen: null },
			})
		).json();
		expect(
			(await h.dialogue.waitForTerminal(followUp.id, { timeoutMs: 5000 }))
				?.status,
		).toBe("completed");
		const prompt = h.parentContexts.slice(callsBefore).at(-1)!;
		const parsed = JSON.parse(prompt) as Array<{
			role: string;
			content: string;
		}>;
		const history = JSON.stringify(parsed.slice(1, -1));
		expect(history).not.toContain("オセロの対局結果");
		expect(prompt).not.toContain(
			"オセロの対局結果 利用者の負け（利用者 3石、相手 6石）",
		);
		expect(history).not.toContain("オセロ、今何対何？");
		expect(prompt).not.toContain("オセロの盤面（保存済みの対局");
		expect(prompt).not.toContain("othello_board");
	} finally {
		await h.close();
	}
}, 30_000);
