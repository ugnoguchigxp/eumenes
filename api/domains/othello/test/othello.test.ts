import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import { createOthello, migrations } from "..";
import type { Cell, Disc, GameState } from "../contracts";
import { chooseMove } from "../service/ai";
import { conversationFacts } from "../service/conversation";
import { boardData, newGame, userMove } from "../service/game";
import {
	cellIndex,
	cellName,
	count,
	flips,
	initialBoard,
	legalMoves,
	play,
} from "../service/rules";

const directories: string[] = [];
afterEach(() => {
	for (const dir of directories.splice(0))
		rmSync(dir, { recursive: true, force: true });
});
function database() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-othello-"));
	directories.push(dir);
	return openStore(
		join(dir, "fixture.db"),
		migrations.map((m) => m.sql),
	);
}
/** Eight rows, top first: `B` black, `W` white, `.` empty. */
function board(...rows: string[]): Cell[] {
	expect(rows).toHaveLength(8);
	return rows.flatMap((row) =>
		[...row].map((c) => (c === "B" ? "black" : c === "W" ? "white" : null)),
	);
}
const names = (indexes: number[]) => indexes.map(cellName).sort();
const state = (
	cells: Cell[],
	userColor: Disc,
	turn: Disc | null = userColor,
): GameState => ({ userColor, board: cells, turn, events: [] });

test("the opening position offers black exactly the four standard moves", () => {
	const start = initialBoard();
	expect(count(start)).toEqual({ black: 2, white: 2 });
	expect(names(legalMoves(start, "black"))).toEqual(["c4", "d3", "e6", "f5"]);
	expect(names(legalMoves(start, "white"))).toEqual(["c5", "d6", "e3", "f4"]);
	expect(cellIndex("h8")).toBe(63);
	expect(cellName(cellIndex("c6"))).toBe("c6");
});

test("a move turns every closed line in all eight directions and nothing else", () => {
	const cells = board(
		"B..B..B.",
		".W.W.W..",
		"..WWW...",
		"BWW.WWWB",
		"..WWW...",
		".W.W.W..",
		"B..B..BW",
		"........",
	);
	const turned = flips(cells, cellIndex("d4"), "black");
	expect(names(turned)).toEqual(
		[
			"b2",
			"c3",
			"d2",
			"d3",
			"f2",
			"e3",
			"b4",
			"c4",
			"e4",
			"f4",
			"g4",
			"c5",
			"b6",
			"d5",
			"d6",
			"e5",
			"f6",
		].sort(),
	);
	const placed = play(cells, cellIndex("d4"), "black");
	expect(placed.board[cellIndex("d4")]).toBe("black");
	for (const i of turned) expect(placed.board[i]).toBe("black");
	// h7 white is not closed by a black disc, so it stays.
	expect(placed.board[cellIndex("h7")]).toBe("white");
	expect(count(placed.board)).toEqual({ black: 8 + 17 + 1, white: 1 });
	expect(() => play(cells, cellIndex("a1"), "black")).toThrow(
		"othello_illegal_move",
	);
	expect(() => play(cells, cellIndex("b2"), "black")).toThrow(
		"othello_illegal_move",
	);
	// A line that runs into the edge without the mover's disc turns nothing.
	expect(
		flips(
			board(
				"........",
				"........",
				"........",
				"WW......",
				"........",
				"........",
				"........",
				"........",
			),
			cellIndex("c4"),
			"black",
		),
	).toEqual([]);
});

test("the AI must pass when it has no move, and the user moves again", () => {
	const s = state(
		board(
			".WB.....",
			"........",
			"......WB",
			"........",
			"........",
			"........",
			"........",
			"........",
		),
		"black",
	);
	expect(names(legalMoves(s.board, "black"))).toEqual(["a1", "f3"]);
	const next = userMove(s, "a1", chooseMove);
	expect(next.turn).toBe("black");
	expect(next.events).toEqual([
		{ by: "black", kind: "move", cell: "a1", flipped: ["b1"] },
		{ by: "white", kind: "pass" },
	]);
	const view = boardData(next, 1);
	expect(view.status).toBe("playing");
	expect(view.legalMoves).toEqual(["f3"]);
	expect(view.recent).toEqual([
		{ by: "user", kind: "move", cell: "a1", flipped: 1 },
		{ by: "ai", kind: "pass" },
	]);
	expect(view.lastMove).toEqual({ by: "user", cell: "a1" });
	// The AI passed after the user's move: the user's move is the last one the conversation is told.
	expect(
		conversationFacts(view, { phase: "ready", contentRevision: 1 }),
	).toContain("最後の手: 利用者が a1 に置き、返った石 1枚（b1）");
});

test("the user passes when only the AI can move, and the game ends when neither can", () => {
	const s = state(
		board(
			".WB.....",
			"........",
			"......BW",
			"........",
			"........",
			"......BW",
			"........",
			"........",
		),
		"black",
	);
	expect(names(legalMoves(s.board, "black"))).toEqual(["a1"]);
	const next = userMove(s, "a1", chooseMove);
	expect(next.turn).toBeNull();
	expect(next.events.map((e) => [e.by, e.kind])).toEqual([
		["black", "move"],
		["white", "move"],
		["black", "pass"],
		["white", "move"],
	]);
	const view = boardData(next, 2);
	expect(view.status).toBe("over");
	expect(view.legalMoves).toEqual([]);
	expect(view.counts).toEqual({ user: 3, ai: 6 });
	expect(view.result).toEqual({ winner: "ai", user: 3, ai: 6 });
	expect(view.recent.map((n) => [n.by, n.kind])).toEqual([
		["user", "move"],
		["ai", "move"],
		["user", "pass"],
		["ai", "move"],
	]);
	expect(() => userMove(next, "d4", chooseMove)).toThrow("othello_game_over");
});

test("the game ends at once when one colour is wiped out, and a full board is scored by disc count", () => {
	const wiped = userMove(
		state(
			board(
				".WB.....",
				"........",
				"........",
				"........",
				"........",
				"........",
				"........",
				"........",
			),
			"black",
		),
		"a1",
		chooseMove,
	);
	expect(wiped.turn).toBeNull();
	expect(boardData(wiped, 1).result).toEqual({
		winner: "user",
		user: 3,
		ai: 0,
	});
	const full = board(
		"BBBBBBBB",
		"BBBBBBBB",
		"BBBBBBBB",
		"BBBBBBBB",
		"WWWWWWWW",
		"WWWWWWWW",
		"WWWWWWWW",
		"WWWWWWB.",
	);
	const last = userMove(state(full, "white"), "h8", chooseMove);
	expect(last.turn).toBeNull();
	expect(boardData(last, 1).result).toEqual({
		winner: "draw",
		user: 32,
		ai: 32,
	});
});

test("moves out of turn or onto illegal cells are refused", () => {
	const s = newGame("black", chooseMove);
	expect(() => userMove(s, "a1", chooseMove)).toThrow("othello_illegal_move");
	expect(() => userMove(s, "d4", chooseMove)).toThrow("othello_illegal_move");
	expect(() => userMove({ ...s, turn: "white" }, "d3", chooseMove)).toThrow(
		"othello_not_user_turn",
	);
});

test("the AI takes an open corner and avoids the cell next to an empty one", () => {
	const corner = board(
		"........",
		".B......",
		"..BW....",
		"..BWB...",
		"..WWWB..",
		"...W....",
		"........",
		"........",
	);
	expect(legalMoves(corner, "white").length).toBeGreaterThan(5);
	expect(cellName(chooseMove(corner, "white")!)).toBe("a1");
	// b2 is legal for white, but it sits next to the empty a1 corner; the other moves are better.
	const xSquare = board(
		"........",
		"........",
		"..B.....",
		"...BBB..",
		"...WWW..",
		"........",
		"........",
		"........",
	);
	const moves = names(legalMoves(xSquare, "white"));
	expect(moves).toContain("b2");
	expect(cellName(chooseMove(xSquare, "white")!)).not.toBe("b2");
	expect(
		chooseMove(
			board(
				"BBBBBBBB",
				"BBBBBBBB",
				"BBBBBBBB",
				"BBBBBBBB",
				"BBBBBBBB",
				"BBBBBBBB",
				"BBBBBBBB",
				"BBBBBBB.",
			),
			"white",
		),
	).toBeNull();
});

test("whole games against the AI always end with a legal, scored position", () => {
	// A fixed pseudo-random user, so the run is repeatable.
	let seed = 7;
	const random = () => {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		return seed / 2147483648;
	};
	for (const userColor of ["black", "white"] as const) {
		let game = newGame(userColor, chooseMove);
		expect(game.events.length).toBe(userColor === "white" ? 1 : 0);
		while (game.turn) {
			expect(game.turn).toBe(userColor);
			const moves = legalMoves(game.board, userColor);
			expect(moves.length).toBeGreaterThan(0);
			game = userMove(
				game,
				cellName(moves[Math.floor(random() * moves.length)]!),
				chooseMove,
			);
		}
		expect(legalMoves(game.board, "black")).toEqual([]);
		expect(legalMoves(game.board, "white")).toEqual([]);
		const view = boardData(game, 1);
		const discs = count(game.board);
		expect(view.counts.user + view.counts.ai).toBe(discs.black + discs.white);
		expect(view.result?.winner).toBe(
			view.counts.user > view.counts.ai
				? "user"
				: view.counts.ai > view.counts.user
					? "ai"
					: "draw",
		);
		// Replaying the recorded events from the start reproduces the final board.
		let replayed = initialBoard();
		for (const e of game.events)
			if (e.kind === "move")
				replayed = play(replayed, cellIndex(e.cell), e.by).board;
			else expect(legalMoves(replayed, e.by)).toEqual([]);
		expect(replayed).toEqual(game.board);
	}
}, 30000);

test("the saved game checks the revision, replays a repeated request and starts as either colour", async () => {
	const store = database();
	const othello = createOthello({ clock: () => "2026-12-06T00:00:00.000Z" });
	try {
		const fresh = store.read((db) => othello.gameInTransaction(db));
		expect(fresh).toMatchObject({
			kind: "othello-board",
			revision: 0,
			userColor: "black",
			status: "playing",
			counts: { user: 2, ai: 2 },
			moveCount: 0,
		});
		expect(fresh.legalMoves.sort()).toEqual(["c4", "d3", "e6", "f5"]);
		const moved = await store.write((db) =>
			othello.moveInTransaction(db, "m1", {
				expectedRevision: "0",
				cell: "d3",
			}),
		);
		expect(moved).toEqual({
			receipt: { id: "m1", action: "moved", revision: 1 },
			replay: false,
		});
		const after = store.read((db) => othello.gameInTransaction(db));
		expect(after.revision).toBe(1);
		expect(after.moveCount).toBe(2);
		expect(after.recent[0]).toEqual({
			by: "user",
			kind: "move",
			cell: "d3",
			flipped: 1,
		});
		expect(after.recent[1]).toMatchObject({ by: "ai", kind: "move" });
		expect(after.lastMove?.by).toBe("ai");
		// The same request id is answered from its receipt, without playing again.
		expect(
			await store.write((db) =>
				othello.moveInTransaction(db, "m1", {
					expectedRevision: "0",
					cell: "d3",
				}),
			),
		).toEqual({ receipt: moved.receipt, replay: true });
		expect(store.read((db) => othello.gameInTransaction(db)).revision).toBe(1);
		await expect(
			store.write((db) =>
				othello.moveInTransaction(db, "m2", {
					expectedRevision: "0",
					cell: after.legalMoves[0],
				}),
			),
		).rejects.toThrow("revision_conflict");
		await expect(
			store.write((db) =>
				othello.moveInTransaction(db, "m3", {
					expectedRevision: "1",
					cell: "a1",
				}),
			),
		).rejects.toThrow("othello_illegal_move");
		await expect(
			store.write((db) =>
				othello.moveInTransaction(db, "m4", {
					expectedRevision: "1",
					cell: "z9",
				}),
			),
		).rejects.toThrow("invalid_othello_input");
		expect(store.read((db) => othello.gameInTransaction(db)).revision).toBe(1);
		await store.write((db) =>
			othello.startInTransaction(db, "s1", {
				expectedRevision: "1",
				userColor: "white",
			}),
		);
		const white = store.read((db) => othello.gameInTransaction(db));
		expect(white).toMatchObject({
			revision: 2,
			userColor: "white",
			moveCount: 1,
			counts: { user: 1, ai: 4 },
			lastMove: { by: "ai" },
		});
		expect(white.recent).toEqual([
			{ by: "ai", kind: "move", cell: white.lastMove!.cell, flipped: 1 },
		]);
		expect(store.read((db) => othello.readInTransaction(db, "s1"))).toEqual({
			id: "s1",
			action: "started",
			revision: 2,
		});
		expect(
			store.read((db) => othello.readInTransaction(db, "none")),
		).toBeNull();
	} finally {
		await store.close();
	}
});

test("the conversation reads the saved board only when the screen drew that revision, and says so otherwise", async () => {
	const store = database();
	const othello = createOthello({ clock: () => "2026-12-06T00:00:00.000Z" });
	try {
		const ready = (contentRevision?: number) => ({
			phase: "ready" as const,
			...(contentRevision !== undefined ? { contentRevision } : {}),
		});
		expect(
			store.read((db) => othello.conversationFactsInTransaction(db, ready(0))),
		).toEqual([
			"オセロの盤面（送信時の画面と同じ保存済みの対局 版0。列a–hは左から、行1–8は上から。黒●が利用者、白○がAI（オセロ画面の探索AI。会話のあなたが打つのではない）、・は空き）",
			"列: a b c d e f g h",
			"1: ・ ・ ・ ・ ・ ・ ・ ・",
			"2: ・ ・ ・ ・ ・ ・ ・ ・",
			"3: ・ ・ ・ ・ ・ ・ ・ ・",
			"4: ・ ・ ・ ○ ● ・ ・ ・",
			"5: ・ ・ ・ ● ○ ・ ・ ・",
			"6: ・ ・ ・ ・ ・ ・ ・ ・",
			"7: ・ ・ ・ ・ ・ ・ ・ ・",
			"8: ・ ・ ・ ・ ・ ・ ・ ・",
			"手数 0、石の数 利用者 2・AI 2。利用者の番。置ける場所 4か所（d3 c4 f5 e6）",
			"直前の流れ: まだ誰も置いていない",
			"角: a1 空、h1 空、a8 空、h8 空",
		]);
		await store.write((db) =>
			othello.moveInTransaction(db, "m1", {
				expectedRevision: "0",
				cell: "d3",
			}),
		);
		const after = store.read((db) => othello.gameInTransaction(db));
		const played = store.read((db) =>
			othello.conversationFactsInTransaction(db, ready(1)),
		);
		expect(played[0]).toContain("版1");
		expect(played[4]).toMatch(/^3: ・ ・ ・ ● /);
		expect(played).toContain(
			`直前の流れ: 利用者が d3 に置き1枚返した → AIが ${after.lastMove!.cell} に置き1枚返した`,
		);
		expect(played).toContain(
			`手数 2、石の数 利用者 ${after.counts.user}・AI ${after.counts.ai}。利用者の番。置ける場所 ${after.legalMoves.length}か所（${after.legalMoves.join(" ")}）`,
		);
		expect(after.flipped).toHaveLength(1);
		expect(played).toContain(
			`最後の手: AIが ${after.lastMove!.cell} に置き、返った石 1枚（${after.flipped[0]}）`,
		);
		// A stale, missing or unready screen gets no board: one line says it was not received, and why.
		const refused = (screen: Parameters<typeof conversationFacts>[1]) =>
			store.read((db) => othello.conversationFactsInTransaction(db, screen));
		expect(refused(ready(0))).toEqual([
			"オセロの盤面は受け取れていない（画面に表示中の盤面（版0）と保存された対局（版1）が一致しない。画面の更新中か古い表示）。盤面・石の数・直前の手は分からない",
		]);
		expect(refused(ready())[0]).toContain("版を送っていない");
		expect(refused({ phase: "loading", contentRevision: 1 })[0]).toContain(
			"読み込み中",
		);
		expect(refused({ phase: "error", contentRevision: 1 })[0]).toContain(
			"表示できていない",
		);
		for (const screen of [ready(0), ready(), { phase: "blocked" as const }])
			expect(refused(screen).join("\n")).not.toMatch(
				/[●○]|石の数 利用者|最後の手/,
			);
	} finally {
		await store.close();
	}
});

test("a finished game tells the result and who holds each corner", () => {
	const finished = boardData(
		state(
			board(
				"BBBBBBBB",
				"BBBBBBBB",
				"BBBBBBBB",
				"BBBBBBBB",
				"WWWWWWWW",
				"WWWWWWWW",
				"WWWWWWWW",
				"WWWWWWWB",
			),
			"white",
			null,
		),
		40,
	);
	const facts = conversationFacts(finished, {
		phase: "ready",
		contentRevision: 40,
	});
	expect(facts[0]).toContain("白○が利用者、黒●がAI");
	expect(facts).toContain(
		"手数 0、石の数 利用者 31・AI 33。終局: AIの勝ち（利用者 31・AI 33）",
	);
	expect(facts).toContain("角: a1 AI、h1 AI、a8 利用者、h8 AI");
});
