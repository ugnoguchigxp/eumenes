import { expect, test } from "bun:test";
import { waitFor } from "../../../api/infrastructure/wait-for";
import { harness } from "../../../api/application/toolchain/toolchain.fixture";
import {
	searchThenDelegate,
	type Candidate,
} from "../../../api/application/toolchain/conversation-script.fixture";

const revisionId = "artifact:chess.board@1";
const base = "/api/toolchain-artifacts/" + encodeURIComponent(revisionId);

type Harness = Awaited<ReturnType<typeof harness>>;

const observation = (contentRevision = 0) => ({
	artifactRevisionId: revisionId,
	sessionId: crypto.randomUUID(),
	sequence: 1,
	observedAt: new Date().toISOString(),
	phase: "ready" as const,
	contentRevision,
});

function showScreen(h: Harness, revision = 0) {
	const screen = observation(revision);
	expect(h.dialogue.reportScreen("main", { screen })).toBe(true);
	return screen;
}

async function screenAction(
	h: Harness,
	actionId: string,
	input: Record<string, string>,
	extra: Record<string, unknown> = {},
) {
	const registration = await (await h.request(base)).json();
	const event = {
		version: 1,
		eventId: crypto.randomUUID(),
		eventCreatedAt: new Date().toISOString(),
		eventExpiresAt: new Date(Date.now() + 60000).toISOString(),
		artifactId: "chess-fixture",
		artifactRevisionId: revisionId,
		scopeRef: registration.scopeRef,
		source: "chess",
		sourceRevision: 0,
		actionId,
		input,
		...extra,
	};
	const send = async () =>
		(await (await h.request("/api/toolchain-actions", event)).json()) as {
			status: string;
		};
	return { event, send };
}

test("opponent inference waits behind a closed screen and discards an answer that arrives after closing", async () => {
	let chooses = 0;
	let closeForChoice: (() => void) | undefined;
	const h = await harness({
		parentAnswer: "指しました。",
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("チェスで利用者の相手をしています"))
				return;
			chooses++;
			closeForChoice?.();
			return {
				move: /^- ([a-h][1-8][a-h][1-8][qrbn]?):/m.exec(
					messages.at(-1)!.content,
				)![1],
				remark: "中央",
			};
		},
	});
	try {
		const read = async () =>
			(await (await h.request(base + "/sources/chess")).json()).data;
		const user = { conversationId: "main" };
		const start = await screenAction(
			h,
			"start",
			{ expectedRevision: "0", userColor: "black", opponent: "conversation" },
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
		candidate.execution === "instant" && candidate.id === "chess.board";
	const states: string[] = [];
	const h = await harness({
		firstRound: (_tools, question, messages) => {
			const last = messages.findLast((m) => m.role === "user")!.content;
			states.push(last.slice(last.lastIndexOf("## State")));
			return searchThenDelegate(isBoard, question)(messages);
		},
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("依頼に必要な欄を埋めます")) return;
			return { choice: "chess.board", inputs: {} };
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
					text: "チェス、今どうなってる？",
					viewing,
				})
			).json();
			expect(
				(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 }))?.status,
			).toBe("completed");
			return h.dialogue.answerText(run.id) ?? "";
		};
		const assertUnexposed = () => {
			expect(states[0]).not.toContain("画面「チェス」");
			expect(states[0]).not.toContain('"id":"chess.board"');
			expect(states[0]).not.toContain('"id":"chess.play"');
		};
		expect(await ask({ screen: null })).not.toContain("チェスの盤面（保存済み");
		assertUnexposed();
		const screen = showScreen(h);
		expect(await ask({ screen })).toStartWith(
			"チェスの盤面（保存済みの対局（画面の表示とは限らない） 版0。",
		);
		expect(states[0]).toContain('"id":"chess.board"');
		expect(states[0]).toContain('"id":"chess.play"');
		// The next message can reach the API ahead of the close report.
		expect(await ask({ screen: null })).not.toContain("チェスの盤面（保存済み");
		assertUnexposed();
		expect(
			h.dialogue.reportScreen("main", {
				closed: { sessionId: screen.sessionId, sequence: 2 },
			}),
		).toBe(true);
		// The API also drops the screen of an already-sent message once it closes.
		expect(await ask({ screen })).not.toContain("チェスの盤面（保存済み");
		assertUnexposed();
		expect(await ask({ screen: showScreen(h) })).toContain(
			"利用者の番。指せる手 20通り",
		);
		expect(h.toolchain.agents.executions.list("main")).toEqual([]);
	} finally {
		await h.close();
	}
});

test("closing the screen cancels queued chess notices before generation", async () => {
	const h = await harness({ parentAnswer: "いい手ですね。" });
	try {
		const screen = showScreen(h, 0);
		expect(
			h.dialogue.reportScreen("main", {
				closed: { sessionId: screen.sessionId, sequence: 2 },
			}),
		).toBe(true);
		const queued = await h.store.write((db) =>
			h.dialogue.notifyInTransaction(db, {
				requestId: "chess-screen:queued",
				conversationId: "main",
				text: "閉じた画面の着手",
				screen,
			}),
		);
		const finished = await h.dialogue.waitForTerminal(queued.id, {
			timeoutMs: 5000,
		});
		expect(finished).toMatchObject({
			status: "cancelled",
			error: "screen_closed",
		});
		expect(h.calls).toBe(0);
	} finally {
		await h.close();
	}
});

test("checkmate stays in the game after replay and restart, outside memory and subsequent conversation", async () => {
	// Minimal mate-in-1: White K on f6, White Q on g6, Black K on h8. g6g7 is Qg7#.
	const mateBoard = [
		".......k",
		"........",
		".....KQ.",
		"........",
		"........",
		"........",
		"........",
		"........",
	].flatMap((row) =>
		[...row].map((c) => (c === "." ? null : (c as "K" | "Q" | "k"))),
	);
	const isBoard = (candidate: Candidate) =>
		candidate.execution === "instant" && candidate.id === "chess.board";
	const h = await harness({
		memory: true,
		parentAnswer: "普通の会話の返事です。",
		firstRound: (_tools, question, messages) =>
			question.includes("今どうなってる")
				? searchThenDelegate(isBoard, question)(messages)
				: undefined,
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("依頼に必要な欄を埋めます")) return;
			return { choice: "chess.board", inputs: {} };
		},
	});
	try {
		await h.store.write((db) =>
			db
				.query(
					"INSERT INTO chess_games(id,state,revision,updated_at) VALUES('current',?,?,?)",
				)
				.run(
					JSON.stringify({
						userColor: "white",
						board: mateBoard,
						turn: "white",
						castling: "",
						enPassant: null,
						halfmove: 0,
						events: [],
						positions: ["mate-in-1"],
						outcome: null,
					}),
					1,
					"2026-12-06T00:00:00.000Z",
				),
		);
		const screen = showScreen(h, 1);
		// User asks about the board during the open session (triggers chess.board tool call & chatter).
		const askRun = await (
			await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text: "今どうなってる？",
				viewing: { screen },
			})
		).json();
		expect(
			(await h.dialogue.waitForTerminal(askRun.id, { timeoutMs: 5000 }))
				?.status,
		).toBe("completed");
		// User plays Qg7# on the open screen -> records only the last result in the app.
		const move = await screenAction(
			h,
			"move",
			{ expectedRevision: "1", move: "g6g7" },
			{ conversationId: "main" },
		);
		expect((await move.send()).status).toBe("accepted");
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		await waitFor(() => notices()[0]?.status === "completed");
		const memory = h.memory!;
		const latest = () =>
			h.store.read((db) =>
				h.routing.latestScreenResultInTransaction?.(
					db,
					screen.artifactRevisionId,
				),
			);
		expect(memory.list()).toEqual([]);
		expect(latest()).toBe("チェスの対局結果 利用者の勝ち（チェックメイト）");
		// Replaying a move and starting another game preserve the last completed result.
		expect((await move.send()).status).toBe("accepted");
		const next = await screenAction(h, "start", {
			expectedRevision: "2",
			userColor: "white",
		});
		expect((await next.send()).status).toBe("accepted");
		expect(memory.list()).toHaveLength(0);
		expect(latest()).toBe("チェスの対局結果 利用者の勝ち（チェックメイト）");
		expect(
			memory.recall({
				text: "チェスの対局結果",
				shown: new Set(),
				omitShown: true,
				limit: 5,
				minScore: 0,
			})?.items,
		).toEqual([]);
		// Close the chess screen and send a normal follow-up turn.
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
		expect(history).not.toContain("チェスの対局結果");
		expect(prompt).not.toContain(
			"チェスの対局結果 利用者の勝ち（チェックメイト）",
		);
		expect(history).not.toContain("今どうなってる？");
		expect(prompt).not.toContain("チェスの盤面（保存済みの対局");
		expect(prompt).not.toContain("chess_board");
		expect(prompt).not.toContain("FEN:");
	} finally {
		await h.close();
	}
});
