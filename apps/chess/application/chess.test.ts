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
const readGame = async (h: Harness) =>
	(await (await h.request(base + "/sources/chess")).json()).data;

/**
 * Report the chess screen open in `main` at the saved revision, as the Web does while it is shown, and return the
 * observation a message sent from it carries (the conversation's board tools need this live screen).
 */
function screenReporter(h: Harness) {
	const sessionId = crypto.randomUUID();
	let sequence = 0;
	return async () => {
		const screen = {
			artifactRevisionId: revisionId,
			sessionId,
			sequence: ++sequence,
			observedAt: new Date().toISOString(),
			phase: "ready" as const,
			contentRevision: (await readGame(h)).revision as number,
		};
		const reported = await h.app.request("/api/conversations/main/screen", {
			method: "PUT",
			headers: {
				authorization: "Bearer fixture-token-for-toolchain-browser",
				"content-type": "application/json",
			},
			body: JSON.stringify({ screen }),
		});
		expect(await reported.json()).toEqual({ accepted: true });
		return screen;
	};
}

/** An action event of the chess screen (`move`, `start`, `retry-opponent`), as the Web sends it. */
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
			errorCode?: string;
		};
	return { event, send };
}

test("the chess screen is on the launcher and plays through the registered actions", async () => {
	const h = await harness();
	try {
		const entries = (await (await h.request("/api/toolchain-artifacts")).json())
			.artifacts as Array<{
			artifactId: string;
			artifactRevisionId: string;
			toolchainId?: string;
			launcher?: { label: string; group?: string };
		}>;
		const chess = entries.filter((e) => e.artifactId === "chess.board");
		expect(chess).toHaveLength(1);
		expect(chess[0]).toMatchObject({
			artifactRevisionId: revisionId,
			toolchainId: "chess.open",
			launcher: { label: "チェス" },
		});
		expect(chess[0]!.launcher).not.toHaveProperty("group");
		expect(await readGame(h)).toMatchObject({
			kind: "chess-board",
			revision: 0,
			userColor: "white",
			status: "playing",
			turn: "user",
		});
		expect((await h.app.request(base + "/sources/chess")).status).toBe(401);
		const move = await screenAction(h, "move", {
			expectedRevision: "0",
			move: "e2e4",
		});
		expect((await move.send()).status).toBe("accepted");
		// The same event is answered from its receipt; the AI does not move twice.
		expect((await move.send()).status).toBe("accepted");
		const after = await readGame(h);
		expect(after).toMatchObject({ revision: 1, moveCount: 2 });
		expect(after.recent.map((n: { by: string }) => n.by)).toEqual([
			"user",
			"ai",
		]);
		const stale = await screenAction(h, "move", {
			expectedRevision: "0",
			move: after.legalMoves[0].uci,
		});
		expect(await stale.send()).toMatchObject({
			status: "rejected",
			errorCode: "revision_conflict",
		});
		const illegal = await screenAction(h, "move", {
			expectedRevision: "1",
			move: "e4e6",
		});
		expect(await illegal.send()).toMatchObject({
			status: "rejected",
			errorCode: "chess_illegal_move",
		});
		const start = await screenAction(h, "start", {
			expectedRevision: "1",
			userColor: "black",
		});
		expect((await start.send()).status).toBe("accepted");
		expect(await readGame(h)).toMatchObject({
			revision: 2,
			userColor: "black",
			moveCount: 1,
			turn: "user",
		});
		expect(h.calls).toBe(0);
	} finally {
		await h.close();
	}
});

test("a move on the chess screen is told to the conversation the screen is open in, once", async () => {
	const h = await harness({ parentAnswer: "いい出だしですね。" });
	try {
		await screenReporter(h)();
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		const move = await screenAction(
			h,
			"move",
			{ expectedRevision: "0", move: "d2d4" },
			{ conversationId: "main" },
		);
		expect((await move.send()).status).toBe("accepted");
		await waitFor(() => notices()[0]?.status === "completed");
		expect(notices()[0]!.requestId).toBe(`chess-screen:${move.event.eventId}`);
		const told = JSON.parse(h.parentContexts.at(-1)!) as Array<{
			content: string;
		}>;
		const text = told.at(-1)!.content;
		expect(text).toContain(
			"【通知】利用者がチェスの画面で d4 と指した（対局 版1）。",
		);
		expect(text).toContain("チェスの盤面（保存済みの対局 版1。");
		expect(text).not.toContain("指せる手 ");
		expect(text).toContain("読み上げたり列挙したりしない");
		expect(text).toContain("この通知への返事では駒を動かさない。");
		expect((await move.send()).status).toBe("accepted");
		await Bun.sleep(200);
		expect(notices()).toHaveLength(1);
	} finally {
		await h.close();
	}
});

test("the conversation moves for the user through chess_play on the board the screen showed, and refuses a stale board", async () => {
	const isPlay = (candidate: Candidate) =>
		candidate.execution === "instant" && candidate.id === "chess.play";
	let inputs: Record<string, unknown> = { move: "Nf3", revision: 0 };
	const filled: string[] = [];
	const h = await harness({
		firstRound: (_tools, _question, messages) =>
			searchThenDelegate(isPlay, "ナイトをf3に")(messages),
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("依頼に必要な欄を埋めます")) return;
			filled.push(messages.at(-1)!.content);
			return { choice: "chess.play", inputs };
		},
	});
	try {
		const report = screenReporter(h);
		const say = async (text: string) => {
			const response = await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text,
				viewing: { screen: await report() },
			});
			expect(response.status).toBe(202);
			const run = await response.json();
			expect(
				(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 }))?.status,
			).toBe("completed");
			return h.dialogue.answerText(run.id) ?? "";
		};
		const played = await say("ナイトをf3に");
		expect(filled[0]).toContain(
			"チェスの盤面（送信時の画面と同じ保存済みの対局 版0。",
		);
		expect(filled[0]).toContain("Nf3=g1f3");
		const after = await readGame(h);
		expect(after).toMatchObject({ revision: 1, moveCount: 2 });
		expect(played).toStartWith("利用者の手 Nf3 を指した（版0→版1）。\n");
		expect(played).toContain(`棋譜: 1. Nf3 ${after.moves[1]}`);
		expect(played).not.toContain("指せる手 ");
		expect(played).toContain("読み上げたり列挙したりしない");
		expect(h.toolchain.agents.executions.list("main")).toEqual([]);
		expect(
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice"),
		).toEqual([]);
		inputs = { move: after.legalMoves[0].san, revision: 0 };
		const stale = await say("次はそれで");
		expect(stale).toStartWith("指していない: 盤面が版0から版1に進んでいる");
		expect(await readGame(h)).toEqual(after);
	} finally {
		await h.close();
	}
});

test("against the conversation, its move is chosen from the legal moves, made and told; a failed choice waits for the screen to ask again", async () => {
	let choose: (moves: string[]) => unknown = (moves) => ({
		move: moves.includes("e7e5") ? "e7e5" : moves[0],
		remark: "中央を押さえる",
	});
	const tasks: string[] = [];
	const h = await harness({
		parentAnswer: "指したよ。",
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("チェスで利用者の相手をしています"))
				return;
			const task = messages.at(-1)!.content;
			tasks.push(task);
			const moves = [
				...task.matchAll(/^- ([a-h][1-8][a-h][1-8][qrbn]?):/gm),
			].map((m) => m[1]!);
			return choose(moves);
		},
	});
	try {
		await screenReporter(h)();
		const notices = () =>
			h.dialogue.list("main").filter((run) => run.sourceKind === "notice");
		const started = await screenAction(
			h,
			"start",
			{ expectedRevision: "0", userColor: "white", opponent: "conversation" },
			{ conversationId: "main" },
		);
		expect((await started.send()).status).toBe("accepted");
		await waitFor(() => notices()[0]?.status === "completed");
		expect(await readGame(h)).toMatchObject({
			revision: 1,
			opponent: "conversation",
			opponentState: null,
		});
		const move = await screenAction(
			h,
			"move",
			{ expectedRevision: "1", move: "e2e4" },
			{ conversationId: "main" },
		);
		expect((await move.send()).status).toBe("accepted");
		await waitFor(async () => (await readGame(h)).revision === 3, {
			timeout: 7000,
		});
		expect(await readGame(h)).toMatchObject({
			moveCount: 2,
			opponentState: null,
			moves: ["e4", "e5"],
			lastMove: { by: "ai", from: "e7", to: "e5" },
		});
		expect(tasks[0]).toContain(
			"利用者が白、あなた（この対局の利用者の相手）が黒",
		);
		expect(tasks[0]).toContain("あなたの指せる手 20通り");
		await waitFor(
			() =>
				notices().length === 2 &&
				notices().every((run) => run.status === "completed"),
		);
		expect(notices().at(-1)!.requestId).toBe("chess-opponent:2");
		const context = JSON.parse(h.parentContexts.at(-1)!) as Array<{
			content: string;
		}>;
		const text = context.at(-1)!.content;
		expect(text).toContain(
			"【通知】チェスの対局（相手はあなた）で、あなたの手が盤面に指された（対局 版3）。流れ: 利用者 e4 → あなた e5。",
		);
		expect(text).toContain("あなたが手を選んだときのメモ: 中央を押さえる");
		expect(text).not.toContain("指せる手 ");
		expect(text).toContain("読み上げたり列挙したりしない");
		// A choice outside the legal moves makes none: the game waits on the conversation's turn.
		choose = () => ({ move: "e8e1", remark: "" });
		const next = await screenAction(
			h,
			"move",
			{ expectedRevision: "3", move: "g1f3" },
			{ conversationId: "main" },
		);
		expect((await next.send()).status).toBe("accepted");
		await waitFor(async () => (await readGame(h)).opponentState === "stalled", {
			timeout: 7000,
		});
		expect((await readGame(h)).revision).toBe(4);
		choose = (moves) => ({ move: moves.at(-1), remark: "様子を見る" });
		const retry = await screenAction(
			h,
			"retry-opponent",
			{ expectedRevision: "4" },
			{ conversationId: "main" },
		);
		expect((await retry.send()).status).toBe("accepted");
		await waitFor(async () => (await readGame(h)).revision === 6, {
			timeout: 7000,
		});
		expect(await readGame(h)).toMatchObject({
			opponentState: null,
			moveCount: 4,
			lastMove: { by: "ai" },
		});
	} finally {
		await h.close();
	}
}, 30_000);

test("the conversation reads the saved board through chess_board", async () => {
	const isBoard = (candidate: Candidate) =>
		candidate.execution === "instant" && candidate.id === "chess.board";
	const h = await harness({
		firstRound: (_tools, _question, messages) =>
			searchThenDelegate(isBoard, "チェス、今どうなってる？")(messages),
		structuredResponse(messages) {
			if (!messages[0]?.content.includes("依頼に必要な欄を埋めます")) return;
			return { choice: "chess.board", inputs: {} };
		},
	});
	try {
		// Without the chess screen open the conversation is not offered the board.
		const closed = await (
			await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text: "チェス、今どうなってる？",
				viewing: { screen: null },
			})
		).json();
		await h.dialogue.waitForTerminal(closed.id, { timeoutMs: 5000 });
		expect(h.dialogue.answerText(closed.id) ?? "").not.toContain(
			"チェスの盤面",
		);
		const run = await (
			await h.request("/api/runs", {
				conversationId: "main",
				requestId: crypto.randomUUID(),
				text: "チェス、今どうなってる？",
				viewing: { screen: await screenReporter(h)() },
			})
		).json();
		expect(
			(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 }))?.status,
		).toBe("completed");
		const answer = h.dialogue.answerText(run.id) ?? "";
		expect(answer).toStartWith(
			"チェスの盤面（保存済みの対局（画面の表示とは限らない） 版0。",
		);
		expect(answer).toContain("利用者の番。指せる手 20通り");
		expect(answer).toContain(
			"指せる手は画面に表示済みのため、利用者に聞かれない限り読み上げない",
		);
		expect(h.toolchain.agents.executions.list("main")).toEqual([]);
	} finally {
		await h.close();
	}
});
