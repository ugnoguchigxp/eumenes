import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../../api/infrastructure/sqlite";
import { createOthello, migrations } from "..";
import type { Cell, Disc, GameState } from "../contracts";
import { chooseMove } from "../service/ai";
import {
	conversationFacts,
	opponentNotice,
	screenNotice,
} from "../service/conversation";
import { boardData, newGame, opponentChoices, userMove } from "../service/game";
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
			"オセロの盤面（送信時の画面と同じ保存済みの対局 版0。列a–hは左から、行1–8は上から。黒●が利用者、白○がAI（オセロ画面の探索AI。会話のあなたは利用者の側で、頼まれたときだけ利用者の石を置く）、・は空き）",
			"列: a b c d e f g h",
			"1: ・ ・ ・ ・ ・ ・ ・ ・",
			"2: ・ ・ ・ ・ ・ ・ ・ ・",
			"3: ・ ・ ・ ・ ・ ・ ・ ・",
			"4: ・ ・ ・ ○ ● ・ ・ ・",
			"5: ・ ・ ・ ● ○ ・ ・ ・",
			"6: ・ ・ ・ ・ ・ ・ ・ ・",
			"7: ・ ・ ・ ・ ・ ・ ・ ・",
			"8: ・ ・ ・ ・ ・ ・ ・ ・",
			"手数 0、石の数 利用者 2・AI 2。利用者の番。置ける場所 4か所（d3 c4 f5 e6）。置ける場所は画面に表示済みのため、利用者に聞かれない限り読み上げない",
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
			`手数 2、石の数 利用者 ${after.counts.user}・AI ${after.counts.ai}。利用者の番。置ける場所 ${after.legalMoves.length}か所（${after.legalMoves.join(" ")}）。置ける場所は画面に表示済みのため、利用者に聞かれない限り読み上げない`,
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

test("the conversation places the user's disc on the revision it saw, and a refused move saves nothing", async () => {
	const store = database();
	const othello = createOthello({ clock: () => "2026-12-06T00:00:00.000Z" });
	try {
		const play = (cell: string, revision: number) =>
			store.write((db) =>
				othello.playInTransaction(db, crypto.randomUUID(), { cell, revision }),
			);
		const played = (await play("d3", 0)).split("\n");
		const after = store.read((db) => othello.gameInTransaction(db));
		expect(after.revision).toBe(1);
		expect(after.moveCount).toBe(2);
		expect(played[0]).toBe("利用者の石を d3 に置いた（版0→版1）。");
		expect(played[1]).toStartWith("オセロの盤面（保存済みの対局 版1。");
		expect(played).toContain(
			`直前の流れ: 利用者が d3 に置き1枚返した → AIが ${after.lastMove!.cell} に置き1枚返した`,
		);
		expect(played).toContain(
			`手数 2、石の数 利用者 ${after.counts.user}・AI ${after.counts.ai}。利用者の番`,
		);
		expect(played.join("\n")).not.toContain("置ける場所 ");
		expect(played.at(-1)).toBe(
			"利用者の置ける場所は画面に表示されているため、読み上げたり列挙したりしない。",
		);
		// The board moved on since the revision the conversation saw: no disc, the reason and the board as it is.
		const stale = (await play(after.legalMoves[0]!, 0)).split("\n");
		expect(stale[0]).toBe(
			"石を置いていない: 盤面が版0から版1に進んでいる（利用者が画面で打ったか、新しい対局が始まったか、前に頼んだ手がもう置かれている）。置き直さず、最新の盤面で利用者に確かめる。",
		);
		expect(stale[1]).toStartWith("オセロの盤面（保存済みの対局 版1。");
		expect((await play("a1", 1)).split("\n")[0]).toBe(
			"石を置いていない: a1 には置けない（空きマスでないか、相手の石を挟めない）。置ける場所から選ぶ。",
		);
		expect(store.read((db) => othello.gameInTransaction(db))).toEqual(after);
		await store.write((db) =>
			db.query("UPDATE othello_games SET state=? WHERE id='current'").run(
				JSON.stringify({
					...newGame("black", chooseMove),
					turn: null,
				}),
			),
		);
		expect((await play("d3", 1)).split("\n")[0]).toBe(
			"石を置いていない: この対局は終わっている。新しい対局は画面で始める。",
		);
		expect(store.read((db) => othello.gameInTransaction(db)).revision).toBe(1);
	} finally {
		await store.close();
	}
});

test("the notice of a screen move or new game names it and gives the saved board after the AI's replies", async () => {
	const store = database();
	const othello = createOthello({ clock: () => "2026-12-06T00:00:00.000Z" });
	try {
		await store.write((db) =>
			othello.moveInTransaction(db, "m1", {
				expectedRevision: "0",
				cell: "d3",
			}),
		);
		const moved = store
			.read((db) =>
				othello.screenNoticeInTransaction(db, { kind: "moved", cell: "d3" }),
			)
			.split("\n");
		expect(moved[0]).toBe(
			"【通知】利用者がオセロの画面で d3 に置いた（対局 版1）。",
		);
		expect(moved[1]).toStartWith("オセロの盤面（保存済みの対局 版1。");
		expect(moved.join("\n")).not.toContain("置ける場所 ");
		const afterMoved = store.read((db) => othello.gameInTransaction(db));
		expect(moved).toContain(
			`手数 2、石の数 利用者 ${afterMoved.counts.user}・AI ${afterMoved.counts.ai}。利用者の番`,
		);
		expect(moved.at(-1)).toBe(
			"利用者に、この手と盤面について一、二文で反応してください。利用者の置ける場所は画面に表示されているため、読み上げたり列挙したりしない。この通知への返事では石を置かない。",
		);
		await store.write((db) =>
			othello.startInTransaction(db, "s1", {
				expectedRevision: "1",
				userColor: "white",
			}),
		);
		const started = store.read((db) =>
			othello.screenNoticeInTransaction(db, {
				kind: "started",
				userColor: "white",
			}),
		);
		expect(started).toStartWith(
			"【通知】利用者がオセロの画面で新しい対局を始めた（利用者は白・後手）（対局 版2）。",
		);
		expect(started).toContain("白○が利用者、黒●がAI");
		expect(started).toContain("手数 1、");
		expect(started).not.toContain("置ける場所 ");
		expect(started.split("\n").at(-1)).toBe(
			"利用者に、新しい対局の開始について一、二文で反応してください。利用者の置ける場所は画面に表示されているため、読み上げたり列挙したりしない。この通知への返事では石を置かない。",
		);
		// Against the conversation: start as black, pass on opponent, and end-of-game notices tailor their instructions.
		await store.write((db) =>
			othello.startInTransaction(
				db,
				"s2",
				{ expectedRevision: "2", userColor: "black", opponent: "conversation" },
				"main",
			),
		);
		const vsStarted = store.read((db) =>
			othello.screenNoticeInTransaction(db, {
				kind: "started",
				userColor: "black",
			}),
		);
		expect(vsStarted).not.toContain("置ける場所 ");
		expect(vsStarted.split("\n").at(-1)).toBe(
			"この対局の相手はあなたです。利用者に、対局を始める挨拶を一、二文で伝えてください。利用者の置ける場所は画面に表示されているため、読み上げたり列挙したりしない。この通知への返事では石を置かない。",
		);
		const vsPass = screenNotice(
			boardData(
				{
					...newGame("black", chooseMove, { conversationId: "main" }),
					events: [
						{ by: "black", kind: "move", cell: "a1", flipped: ["b1"] },
						{ by: "white", kind: "pass" },
					],
				},
				5,
			),
			{ kind: "moved", cell: "a1" },
		);
		expect(vsPass.split("\n").at(-1)).toBe(
			"この対局の相手はあなたです。あなたに置ける場所がなくパスになったことと盤面について、利用者に一、二文で伝えてください。利用者の置ける場所は画面に表示されているため、読み上げたり列挙したりしない。この通知への返事では石を置かない。",
		);
		const finishedBoard = boardData(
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
				"black",
				null,
			),
			10,
		);
		expect(
			screenNotice(finishedBoard, { kind: "moved", cell: "h8" })
				.split("\n")
				.at(-1),
		).toBe(
			"利用者に、終局の結果について一、二文で反応してください。この通知への返事では石を置かない。",
		);
		expect(
			screenNotice(
				{ ...finishedBoard, opponent: "conversation" },
				{ kind: "moved", cell: "h8" },
			)
				.split("\n")
				.at(-1),
		).toBe(
			"この対局の相手はあなたです。利用者に、終局の結果について一、二文で伝えてください。この通知への返事では石を置かない。",
		);
		expect(opponentNotice(finishedBoard, "終局").split("\n").at(-1)).toBe(
			"利用者に、あなたが置いた手と終局の結果を一、二文で伝えてください。この通知への返事では石を置かない。",
		);
	} finally {
		await store.close();
	}
});

test("against the conversation the game stops on its turn, takes its move on that revision and drops a stale one", async () => {
	const store = database();
	const othello = createOthello({ clock: () => "2026-12-06T00:00:00.000Z" });
	try {
		await expect(
			store.write((db) =>
				othello.startInTransaction(db, "s0", {
					expectedRevision: "0",
					userColor: "black",
					opponent: "conversation",
				}),
			),
		).rejects.toThrow("othello_opponent_unavailable");
		await store.write((db) =>
			othello.startInTransaction(
				db,
				"s1",
				{ expectedRevision: "0", userColor: "black", opponent: "conversation" },
				"main",
			),
		);
		expect(
			store.read((db) => othello.awaitingOpponentInTransaction(db)),
		).toBeNull();
		await store.write((db) =>
			othello.moveInTransaction(db, "m1", {
				expectedRevision: "1",
				cell: "d3",
			}),
		);
		const waiting = store.read((db) => othello.gameInTransaction(db));
		expect(waiting).toMatchObject({
			revision: 2,
			moveCount: 1,
			opponent: "conversation",
			opponentState: "thinking",
			legalMoves: [],
		});
		expect(
			store.read((db) => othello.awaitingOpponentInTransaction(db)),
		).toEqual({ revision: 2, conversationId: "main" });
		const turn = store.read((db) => othello.opponentTurnInTransaction(db, 2))!;
		expect(turn.cells).toEqual(["c3", "e3", "c5"]);
		const task = turn.task.split("\n");
		expect(task[0]).toContain(
			"黒●が利用者、白○があなた（この対局の利用者の相手）",
		);
		expect(turn.task).toContain("あなたの番（手を選んでいるところ）");
		expect(task.slice(-4)).toEqual([
			"あなたの置ける場所 3か所:",
			"- c3: 返る石 1枚、置いた後に利用者が置ける場所 4か所",
			"- e3: 返る石 1枚、置いた後に利用者が置ける場所 5か所",
			"- c5: 返る石 1枚、置いた後に利用者が置ける場所 5か所",
		]);
		expect(
			store.read((db) => othello.opponentTurnInTransaction(db, 1)),
		).toBeNull();
		// The search AI does not answer for the conversation, and the conversation places no disc for the user.
		expect(
			(
				await store.write((db) =>
					othello.playInTransaction(db, "p1", { cell: "c3", revision: 2 }),
				)
			).split("\n")[0],
		).toBe(
			"石を置いていない: この対局の相手はあなた。相手のあなたが利用者の石を置くことはできない。利用者に画面で置いてもらう。",
		);
		await expect(
			store.write((db) =>
				othello.opponentMoveInTransaction(db, {
					revision: 1,
					cell: "c3",
					remark: "古い",
				}),
			),
		).rejects.toThrow("revision_conflict");
		const placed = await store.write((db) =>
			othello.opponentMoveInTransaction(db, {
				revision: 2,
				cell: "c3",
				remark: "中央を保つ",
			}),
		);
		expect(placed.receipt).toEqual({
			id: "opponent:2",
			action: "moved",
			revision: 3,
		});
		const notice = placed.notice!.split("\n");
		expect(notice[0]).toBe(
			"【通知】オセロの対局（相手はあなた）で、あなたの手が盤面に置かれた（対局 版3）。流れ: 利用者が d3 に置き1枚返した → あなたが c3 に置き1枚返した。",
		);
		expect(notice[1]).toBe("あなたが手を選んだときのメモ: 中央を保つ");
		expect(notice.find((l) => l.startsWith("手数 2、"))).toBe(
			"手数 2、石の数 利用者 3・あなた 3。利用者の番",
		);
		expect(notice.join("\n")).not.toContain("置ける場所 ");
		expect(notice.at(-1)).toBe(
			"利用者に、あなたが置いた手を一、二文で伝えてください。利用者の置ける場所は画面に表示されているため、利用者がどこに置けるかは読み上げたり列挙したりしない。この通知への返事では石を置かない。",
		);
		expect(store.read((db) => othello.gameInTransaction(db))).toMatchObject({
			revision: 3,
			opponentState: null,
			lastMove: { by: "ai", cell: "c3" },
		});
		// A replayed settlement places nothing twice.
		expect(
			await store.write((db) =>
				othello.opponentMoveInTransaction(db, {
					revision: 2,
					cell: "c3",
					remark: "中央を保つ",
				}),
			),
		).toMatchObject({ replay: true, notice: null });
	} finally {
		await store.close();
	}
});

test("a conversation that chose no move stalls the game until the screen asks again; the user as white waits for it first", async () => {
	const store = database();
	const othello = createOthello({ clock: () => "2026-12-06T00:00:00.000Z" });
	try {
		await store.write((db) =>
			othello.startInTransaction(
				db,
				"s1",
				{ expectedRevision: "0", userColor: "white", opponent: "conversation" },
				"main",
			),
		);
		expect(store.read((db) => othello.gameInTransaction(db))).toMatchObject({
			revision: 1,
			moveCount: 0,
			opponentState: "thinking",
		});
		await expect(
			store.write((db) =>
				othello.retryOpponentInTransaction(db, "r0", { expectedRevision: "1" }),
			),
		).rejects.toThrow("othello_not_opponent_turn");
		expect(
			await store.write((db) =>
				othello.opponentStalledInTransaction(db, 0, "othello_opponent_timeout"),
			),
		).toBe(false);
		// A failure code the saved game does not take (digits) is kept as a general failure: the game stays readable.
		expect(
			await store.write((db) =>
				othello.opponentStalledInTransaction(db, 1, "larm_inference_500"),
			),
		).toBe(true);
		expect(
			JSON.parse(
				store.read(
					(db) =>
						db.query("SELECT state FROM othello_games").get() as {
							state: string;
						},
				).state,
			).opponent,
		).toEqual({ conversationId: "main", stalled: "othello_opponent_failed" });
		expect(store.read((db) => othello.gameInTransaction(db))).toMatchObject({
			revision: 1,
			opponentState: "stalled",
		});
		expect(
			store.read((db) => othello.awaitingOpponentInTransaction(db)),
		).toBeNull();
		expect(store.read((db) => othello.boardAnswerInTransaction(db))).toContain(
			"あなたの番（前回は手を決められなかった。利用者が画面で頼み直すと、もう一度選ぶ）",
		);
		const retried = await store.write((db) =>
			othello.retryOpponentInTransaction(db, "r1", { expectedRevision: "1" }),
		);
		expect(retried.receipt).toEqual({
			id: "r1",
			action: "retried",
			revision: 2,
		});
		expect(
			store.read((db) => othello.awaitingOpponentInTransaction(db)),
		).toEqual({ revision: 2, conversationId: "main" });
		expect(
			store.read((db) => othello.gameInTransaction(db)).opponentState,
		).toBe("thinking");
	} finally {
		await store.close();
	}
});

test("opponentChoices flags moves adjacent to an empty corner and moves that let the user take a corner", async () => {
	const store = database();
	const othello = createOthello({ clock: () => "2026-12-06T00:00:00.000Z" });
	try {
		// a1 is empty; white playing b2 flips b3 (via b4=W) and lets black take a1 (via c3=B).
		const crafted = board(
			"........",
			"........",
			".BB.....",
			".W......",
			"........",
			"........",
			"........",
			"........",
		);
		const gameState: GameState = {
			userColor: "black",
			board: crafted,
			turn: "white",
			events: [],
			opponent: { conversationId: "main" },
		};
		expect(opponentChoices(gameState)).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					cell: "b2",
					flipped: 1,
					corner: false,
					adjacentToEmptyCorner: true,
					userCanTakeCorner: true,
				}),
			]),
		);

		// When a1 is already occupied, b2 is not adjacent to an empty corner.
		const adjOccupied = board(
			"W.......",
			"........",
			"..B.....",
			"...W....",
			"........",
			"........",
			"........",
			"........",
		);
		expect(
			opponentChoices({
				...gameState,
				board: adjOccupied,
			}),
		).toEqual([
			{
				cell: "b2",
				flipped: 1,
				corner: false,
				adjacentToEmptyCorner: false,
				userMoves: 0,
				userCanTakeCorner: false,
			},
		]);

		await store.write((db) =>
			db
				.query(
					"INSERT INTO othello_games(id,state,revision,updated_at) VALUES('current',?,?,?)",
				)
				.run(JSON.stringify(gameState), 1, "2026-12-06T00:00:00.000Z"),
		);
		const task = store.read(
			(db) => othello.opponentTurnInTransaction(db, 1)!.task,
		);
		expect(task).toContain(
			"- b2: 返る石 1枚、空きの角の隣、置いた後に利用者が置ける場所 3か所、次に利用者が角を取れる",
		);
	} finally {
		await store.close();
	}
});
