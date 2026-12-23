import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../../api/infrastructure/sqlite";
import { createChess, migrations } from "..";
import type { Color, GameState, Square } from "../contracts";
import { chooseMove } from "../service/ai";
import { conversationFacts } from "../service/conversation";
import {
	boardData,
	newGame,
	opponentChoices,
	resolveMove,
	userMove,
	type MoveChooser,
} from "../service/game";
import {
	findMove,
	initialPosition,
	insufficientMaterial,
	legalMoves,
	makeMove,
	positionKey,
	sanOf,
	squareName,
	uciOf,
	type Position,
} from "../service/rules";

const squareIndex = (name: string) =>
	(8 - Number(name[1])) * 8 + "abcdefgh".indexOf(name[0]!);
const directories: string[] = [];
afterEach(() => {
	for (const dir of directories.splice(0))
		rmSync(dir, { recursive: true, force: true });
});
function database() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-chess-"));
	directories.push(dir);
	return openStore(
		join(dir, "fixture.db"),
		migrations.map((m) => m.sql),
	);
}
/** A position from the piece placement of a FEN (`8/8/...`). */
function position(
	placement: string,
	turn: Color = "white",
	castling = "",
	enPassant: string | null = null,
): Position {
	const board: Square[] = [];
	for (const ch of placement.replaceAll("/", ""))
		if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) board.push(null);
		else board.push(ch as Square);
	expect(board).toHaveLength(64);
	return { board, turn, castling, enPassant, halfmove: 0 };
}
function state(
	p: Position,
	userColor: Color,
	extra: Partial<GameState> = {},
): GameState {
	return {
		userColor,
		...p,
		events: [],
		positions: [positionKey(p)],
		outcome: null,
		...extra,
	};
}
function perft(p: Position, depth: number): number {
	if (!depth) return 1;
	let nodes = 0;
	for (const move of legalMoves(p))
		nodes += perft(makeMove(p, move).position, depth - 1);
	return nodes;
}
const play = (p: Position, ...ucis: string[]) =>
	ucis.reduce((pos, uci) => {
		const move = findMove(pos, uci);
		expect(move).not.toBeNull();
		return makeMove(pos, move!).position;
	}, p);
/** An AI that plays the given moves in order. */
const scripted = (...ucis: string[]): MoveChooser => {
	const queue = [...ucis];
	return (p) => findMove(p, queue.shift()!)!;
};

test("move generation matches the known perft counts, castling, en passant and promotion included", () => {
	expect(squareIndex("a8")).toBe(0);
	expect(squareIndex("h1")).toBe(63);
	expect(squareName(squareIndex("e4"))).toBe("e4");
	const start = initialPosition();
	expect([1, 2, 3].map((d) => perft(start, d))).toEqual([20, 400, 8902]);
	// "Kiwipete": every special move in one position.
	const kiwipete = position(
		"r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R",
		"white",
		"KQkq",
	);
	expect([1, 2, 3].map((d) => perft(kiwipete, d))).toEqual([48, 2039, 97862]);
	// Promotions and checks around the edge.
	const promotions = position("n1n5/PPPk4/8/8/8/8/4Kppp/5N1N", "black");
	expect([1, 2].map((d) => perft(promotions, d))).toEqual([24, 496]);
});

test("castling, en passant and promotion move the right pieces and keep the rights straight", () => {
	const castle = position("r3k2r/8/8/8/8/8/8/R3K2R", "white", "KQkq");
	const short = play(castle, "e1g1");
	expect(short.board[squareIndex("g1")]).toBe("K");
	expect(short.board[squareIndex("f1")]).toBe("R");
	expect(short.board[squareIndex("h1")]).toBeNull();
	expect(short.castling).toBe("kq");
	// Taking a rook on its corner removes that side's right.
	const takes = play(
		position("r3k2r/8/8/8/8/8/8/R3K2R", "white", "KQkq"),
		"a1a8",
	);
	expect(takes.castling).toBe("Kk");
	// No castling through an attacked square or out of check.
	const through = position("r3k2r/8/8/8/8/8/5r2/R3K2R", "white", "KQ");
	expect(legalMoves(through).map(uciOf)).not.toContain("e1g1");
	expect(legalMoves(through).map(uciOf)).toContain("e1c1");
	const checked = position("4k3/8/8/8/8/8/4r3/R3K2R", "white", "KQ");
	expect(legalMoves(checked).map(uciOf)).not.toContain("e1g1");
	// En passant only right after the double step; promotion puts the chosen piece on the last rank.
	const stepped = play(position("4k3/4p3/8/3P4/8/8/2p5/4K3", "black"), "e7e5");
	expect(stepped.enPassant).toBe("e6");
	expect(legalMoves(stepped).map(uciOf)).toContain("d5e6");
	const taken = play(stepped, "d5e6");
	expect(taken.board[squareIndex("e5")]).toBeNull();
	expect(taken.board[squareIndex("e6")]).toBe("P");
	const later = play(stepped, "e1f1", "e8d8");
	expect(legalMoves(later).map(uciOf)).not.toContain("d5e6");
	const promoted = play(position("4k3/8/8/8/8/8/2p5/4K3", "black"), "c2c1n");
	expect(promoted.board[squareIndex("c1")]).toBe("n");
});

test("moves are written in standard notation with disambiguation, castling, promotion, check and mate", () => {
	const san = (pos: Position, uci: string) => sanOf(pos, findMove(pos, uci)!);
	expect(san(position("4k3/8/8/8/8/8/8/4K2R", "white", "K"), "e1g1")).toBe(
		"O-O",
	);
	const p = position("4k3/8/8/8/8/8/4K3/R6R");
	expect(san(p, "a1d1")).toBe("Rad1");
	expect(san(p, "h1f1")).toBe("Rhf1");
	expect(san(p, "a1a8")).toBe("Ra8+");
	const knights = position("4k3/8/8/1N6/8/1N6/8/4K3");
	expect(san(knights, "b5d4")).toBe("N5d4");
	const promote = position("8/1P2k3/8/8/8/8/8/4K3");
	expect(san(promote, "b7b8q")).toBe("b8=Q");
	const mate = play(initialPosition(), "f2f3", "e7e5", "g2g4");
	expect(san(mate, "d8h4")).toBe("Qh4#");
	expect(san(initialPosition(), "g1f3")).toBe("Nf3");
	expect(san(play(initialPosition(), "e2e4", "d7d5"), "e4d5")).toBe("exd5");
});

test("a game ends by mate, stalemate, too little material, the fifty-move rule or threefold repetition", () => {
	// Fool's mate: the user as white is mated by the AI.
	const mated = userMove(
		userMove(newGame("white", scripted("e7e5")), "f2f3", scripted("e7e5")),
		"g2g4",
		scripted("d8h4"),
	);
	expect(mated.outcome).toEqual({ kind: "checkmate", winner: "black" });
	const data = boardData(mated, 4);
	expect(data).toMatchObject({
		status: "over",
		turn: null,
		check: true,
		legalMoves: [],
		result: { winner: "ai", reason: "checkmate" },
		moves: ["f3", "e5", "g4", "Qh4#"],
	});
	expect(() => userMove(mated, "a2a3", chooseMove)).toThrow("chess_game_over");
	// Stalemate: the user's queen move leaves black without a move and out of check.
	const stale = userMove(
		state(position("k7/8/1K6/8/8/8/8/2Q5"), "white"),
		"c1c7",
		chooseMove,
	);
	expect(stale.outcome).toEqual({ kind: "stalemate" });
	// The user's rook is taken and only kings are left.
	const bare = userMove(
		state(position("8/8/8/8/8/2k5/3R4/K7"), "white"),
		"d2d3",
		scripted("c3d3"),
	);
	expect(bare.outcome).toEqual({ kind: "insufficient" });
	expect(insufficientMaterial(position("8/8/8/8/8/2kb4/8/K1B5").board)).toBe(
		false,
	);
	expect(insufficientMaterial(position("8/8/8/8/8/2k5/8/KB3b2").board)).toBe(
		true,
	);
	// Fifty moves without a capture or a pawn move.
	const fifty = userMove(
		state({ ...position("k7/8/8/8/8/8/8/K6R"), halfmove: 98 }, "white"),
		"h1h2",
		scripted("a8b8"),
	);
	expect(fifty.outcome).toEqual({ kind: "fifty" });
	// Knights shuffling back and forth repeat the starting position a third time.
	let game = newGame("white", chooseMove);
	const knights = ["g1f3", "f3g1"];
	const replies = scripted("g8f6", "f6g8", "g8f6", "f6g8");
	for (let i = 0; i < 4 && !game.outcome; i++)
		game = userMove(game, knights[i % 2]!, replies);
	expect(game.outcome).toEqual({ kind: "repetition" });
});

test("the search AI takes a free queen, mates in one, and plays a whole game to a legal end", () => {
	const free = position("4k3/8/8/3q4/8/8/8/3RK3", "white");
	expect(uciOf(chooseMove(free)!)).toBe("d1d5");
	const mateInOne = position("6k1/5ppp/8/8/8/8/8/R5K1", "white");
	expect(uciOf(chooseMove(mateInOne)!)).toBe("a1a8");
	// Two search AIs at depth 1 until the game ends or 200 plies pass.
	let game = newGame("white", chooseMove);
	const quick: MoveChooser = (p, h) => chooseMove(p, h, 1);
	for (let ply = 0; ply < 200 && !game.outcome; ply++) {
		const move = quick(
			{
				board: game.board,
				turn: game.turn,
				castling: game.castling,
				enPassant: game.enPassant,
				halfmove: game.halfmove,
			},
			game.positions,
		);
		game = userMove({ ...game, userColor: game.turn }, uciOf(move!), quick);
	}
	expect(game.events.length).toBeGreaterThan(10);
	for (const event of game.events) expect(event.uci).toMatch(/^[a-h][1-8]/);
});

test("the saved game checks the revision, replays a repeated request and starts as either colour", async () => {
	const store = database();
	const chess = createChess({ clock: () => "2026-12-06T00:00:00.000Z" });
	try {
		const fresh = await store.read((db) => chess.gameInTransaction(db));
		expect(fresh).toMatchObject({
			kind: "chess-board",
			revision: 0,
			userColor: "white",
			turn: "user",
			check: false,
			moveCount: 0,
			fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
		});
		expect(fresh.legalMoves).toHaveLength(20);
		expect(fresh.legalMoves).toContainEqual({ uci: "g1f3", san: "Nf3" });
		const moved = await store.write((db) =>
			chess.moveInTransaction(db, "r1", {
				expectedRevision: "0",
				move: "e2e4",
			}),
		);
		expect(moved).toEqual({
			receipt: { id: "r1", action: "moved", revision: 1 },
			replay: false,
		});
		const after = await store.read((db) => chess.gameInTransaction(db));
		expect(after.moveCount).toBe(2);
		expect(after.recent[0]).toEqual({ by: "user", san: "e4" });
		expect(after.recent[1]?.by).toBe("ai");
		expect(after.lastMove?.by).toBe("ai");
		const replay = await store.write((db) =>
			chess.moveInTransaction(db, "r1", {
				expectedRevision: "0",
				move: "e2e4",
			}),
		);
		expect(replay.replay).toBe(true);
		await expect(
			store.write((db) =>
				chess.moveInTransaction(db, "r2", {
					expectedRevision: "0",
					move: "d2d4",
				}),
			),
		).rejects.toThrow("revision_conflict");
		await expect(
			store.write((db) =>
				chess.moveInTransaction(db, "r3", {
					expectedRevision: "1",
					move: "e4e6",
				}),
			),
		).rejects.toThrow("chess_illegal_move");
		await expect(
			store.write((db) =>
				chess.moveInTransaction(db, "r4", {
					expectedRevision: "1",
					move: "e4",
				}),
			),
		).rejects.toThrow("invalid_chess_input");
		await store.write((db) =>
			chess.startInTransaction(db, "s1", {
				expectedRevision: "1",
				userColor: "black",
			}),
		);
		const black = await store.read((db) => chess.gameInTransaction(db));
		expect(black).toMatchObject({
			revision: 2,
			userColor: "black",
			turn: "user",
			moveCount: 1,
		});
		expect(black.lastMove?.by).toBe("ai");
		await expect(
			store.write((db) =>
				chess.startInTransaction(db, "s2", {
					expectedRevision: "2",
					userColor: "white",
					opponent: "conversation",
				}),
			),
		).rejects.toThrow("chess_opponent_unavailable");
	} finally {
		store.close();
	}
});

test("the board data counts the pieces each side took from the moves, a taken promoted piece as what it became", () => {
	let p = initialPosition();
	const events: GameState["events"] = [];
	// White's d-pawn takes three pawns and the a8 rook, promoting; the knight takes the new queen.
	for (const uci of "e2e4 d7d5 e4d5 c7c6 d5c6 b8d7 c6b7 d7b6 b7a8q b6a8".split(
		" ",
	)) {
		const move = findMove(p, uci)!;
		events.push({ by: p.turn, uci, san: sanOf(p, move) });
		p = makeMove(p, move).position;
	}
	const s: GameState = {
		userColor: "white",
		...p,
		events,
		positions: [],
		outcome: null,
	};
	const data = boardData(s, 10);
	expect(data.captured.user).toEqual(["p", "p", "p", "r"]);
	expect(data.captured.ai).toEqual(["Q"]);
});

test("the conversation reads the saved board only when the screen drew that revision", () => {
	const data = boardData(newGame("white", chooseMove), 3);
	const lines = conversationFacts(data, { phase: "ready", contentRevision: 3 });
	expect(lines[0]).toContain("版3");
	expect(lines).toContain("8: r n b q k b n r");
	expect(lines.join("\n")).toContain("Nf3=g1f3");
	expect(lines.join("\n")).toContain(
		"指せる手は画面に表示済みのため、利用者に聞かれない限り読み上げない",
	);
	expect(lines.join("\n")).toContain(
		"FEN: rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
	);
	expect(
		conversationFacts(data, { phase: "ready", contentRevision: 2 })[0],
	).toContain("受け取れていない");
	expect(conversationFacts(data, { phase: "loading" })).toHaveLength(1);
});

test("the conversation moves for the user in either notation on the revision it saw, and a refused move saves nothing", async () => {
	const store = database();
	const chess = createChess({ choose: scripted("e7e5", "b8c6") });
	try {
		expect(resolveMove(newGame("white", chooseMove), "Nf3")).toBe("g1f3");
		expect(resolveMove(newGame("white", chooseMove), "e2e4")).toBe("e2e4");
		expect(resolveMove(newGame("white", chooseMove), "Ke2")).toBeNull();
		const fresh = newGame("white", chooseMove);
		for (const written of ["nf3", "Ng1f3", "Nxf3", "Nf3+"])
			expect(resolveMove(fresh, written)).toBe("g1f3");
		expect(resolveMove(fresh, "Bg1f3")).toBeNull();
		const promoting = state(position("4k3/1P6/8/8/8/8/8/4K3"), "white");
		for (const written of ["b8=q", "b8q", "b7b8q", "b8=Q+"])
			expect(resolveMove(promoting, written)).toBe("b7b8q");
		const first = await store.write((db) =>
			chess.playInTransaction(db, "c1", { move: "e4", revision: 0 }),
		);
		expect(first).toStartWith("利用者の手 e4 を指した（版0→版1）。");
		expect(first).toContain("棋譜: 1. e4 e5");
		expect(first).not.toContain("指せる手 ");
		expect(first.split("\n").at(-1)).toBe(
			"利用者の指せる手は画面に表示されているため、読み上げたり列挙したりしない。",
		);
		const stale = await store.write((db) =>
			chess.playInTransaction(db, "c2", { move: "Nf3", revision: 0 }),
		);
		expect(stale).toStartWith("指していない: 盤面が版0から版1に進んでいる");
		const illegal = await store.write((db) =>
			chess.playInTransaction(db, "c3", { move: "Ke3", revision: 1 }),
		);
		expect(illegal).toStartWith("指していない: Ke3 は今の局面で指せない");
		expect(
			(await store.read((db) => chess.gameInTransaction(db))).revision,
		).toBe(1);
		const notice = await store.write((db) => {
			chess.moveInTransaction(db, "m1", {
				expectedRevision: "1",
				move: "g1f3",
			});
			return chess.screenNoticeInTransaction(db, {
				kind: "moved",
				move: "g1f3",
			});
		});
		expect(notice).toStartWith(
			"【通知】利用者がチェスの画面で Nf3 と指した（対局 版2）。",
		);
		expect(notice).toContain("直前の流れ: 利用者 Nf3 → AI Nc6");
		expect(notice).not.toContain("指せる手 ");
		expect(notice.split("\n").at(-1)).toBe(
			"利用者に、この手と盤面について一、二文で反応してください。利用者の指せる手は画面に表示されているため、読み上げたり列挙したりしない。この通知への返事では駒を動かさない。",
		);
	} finally {
		store.close();
	}
});

test("against the conversation the game waits on its turn, takes its move on that revision, stalls and retries", async () => {
	const store = database();
	const chess = createChess();
	try {
		await store.write((db) =>
			chess.startInTransaction(
				db,
				"s1",
				{ expectedRevision: "0", userColor: "black", opponent: "conversation" },
				"main",
			),
		);
		const waiting = await store.read((db) => chess.gameInTransaction(db));
		expect(waiting).toMatchObject({
			revision: 1,
			turn: "ai",
			opponent: "conversation",
			opponentState: "thinking",
			moveCount: 0,
			legalMoves: [],
		});
		expect(
			await store.read((db) => chess.awaitingOpponentInTransaction(db)),
		).toEqual({ revision: 1, conversationId: "main" });
		const turn = await store.read((db) =>
			chess.opponentTurnInTransaction(db, 1),
		);
		expect(turn?.moves).toHaveLength(20);
		expect(turn?.task).toContain("- e2e4: e4");
		// The conversation cannot move the user's pieces in a game it plays.
		const refused = await store.write((db) =>
			chess.playInTransaction(db, "c1", { move: "e5", revision: 1 }),
		);
		expect(refused).toContain("相手のあなたが利用者の駒を動かすことはできない");
		const moved = await store.write((db) =>
			chess.opponentMoveInTransaction(db, {
				revision: 1,
				move: "e2e4",
				remark: "中央を取る",
			}),
		);
		expect(moved.notice).toContain("あなたが手を選んだときのメモ: 中央を取る");
		expect(moved.notice).toContain("流れ: あなた e4");
		expect(moved.notice).not.toContain("指せる手 ");
		expect(moved.notice!.split("\n").at(-1)).toBe(
			"利用者に、あなたが指した手を一、二文で伝えてください。利用者の指せる手は画面に表示されているため、利用者が何を指せるかは読み上げたり列挙したりしない。この通知への返事では駒を動かさない。",
		);
		await expect(
			store.write((db) =>
				chess.opponentMoveInTransaction(db, {
					revision: 1,
					move: "d2d4",
					remark: "",
				}),
			),
		).resolves.toMatchObject({ replay: true });
		await store.write((db) =>
			chess.moveInTransaction(db, "u1", {
				expectedRevision: "2",
				move: "e7e5",
			}),
		);
		expect(
			await store.read((db) => chess.awaitingOpponentInTransaction(db)),
		).toEqual({ revision: 3, conversationId: "main" });
		expect(
			await store.write((db) =>
				chess.opponentStalledInTransaction(db, 3, "chess_opponent_timeout"),
			),
		).toBe(true);
		expect(await store.read((db) => chess.gameInTransaction(db))).toMatchObject(
			{
				revision: 3,
				opponentState: "stalled",
			},
		);
		expect(
			await store.read((db) => chess.awaitingOpponentInTransaction(db)),
		).toBeNull();
		await store.write((db) =>
			chess.retryOpponentInTransaction(db, "t1", { expectedRevision: "3" }),
		);
		expect(
			await store.read((db) => chess.awaitingOpponentInTransaction(db)),
		).toEqual({ revision: 4, conversationId: "main" });
		await expect(
			store.write((db) =>
				chess.opponentMoveInTransaction(db, {
					revision: 3,
					move: "d2d4",
					remark: "",
				}),
			),
		).rejects.toThrow("revision_conflict");
		await expect(
			store.write((db) =>
				chess.opponentMoveInTransaction(db, {
					revision: 4,
					move: "e4e5",
					remark: "",
				}),
			),
		).rejects.toThrow("chess_illegal_move");
	} finally {
		store.close();
	}
});

test("each of the conversation's choices names what it takes, check and mate, and a piece left to be taken", () => {
	const s = state(position("6k1/5ppp/8/4p3/8/8/2N5/R5K1", "white"), "black", {
		opponent: { conversationId: "main" },
	});
	const choices = opponentChoices(s);
	expect(choices.find((c) => c.uci === "a1a8")).toMatchObject({
		san: "Ra8#",
		mate: true,
		check: true,
	});
	expect(choices.find((c) => c.uci === "c2b4")).toMatchObject({
		attacked: false,
	});
	expect(choices.find((c) => c.uci === "c2d4")).toMatchObject({
		attacked: true,
		defended: false,
	});
	expect(opponentChoices({ ...s, opponent: undefined })).toEqual([]);
});

test("recordResultInTransaction fires once on checkmate transition and screenNotice adapts to start and end", async () => {
	const store = database();
	const recorded: unknown[] = [];
	const chess = createChess({
		recordResultInTransaction: (_db, result) => recorded.push(result),
	});
	try {
		await store.write((db) =>
			db
				.query(
					"INSERT INTO chess_games(id,state,revision,updated_at) VALUES('current',?,?,?)",
				)
				.run(
					JSON.stringify(
						state(position("6k1/5ppp/8/8/8/8/8/R5K1", "white"), "white"),
					),
					5,
					"2026-12-06T00:00:00Z",
				),
		);
		await store.write((db) =>
			chess.moveInTransaction(db, "mate-1", {
				expectedRevision: "5",
				move: "a1a8",
			}),
		);
		// Replayed request does not record twice.
		await store.write((db) =>
			chess.moveInTransaction(db, "mate-1", {
				expectedRevision: "5",
				move: "a1a8",
			}),
		);
		expect(recorded).toEqual([
			{ revision: 6, winner: "user", reason: "checkmate" },
		]);
		const endNotice = store.read((db) =>
			chess.screenNoticeInTransaction(db, { kind: "moved", move: "a1a8" }),
		);
		expect(endNotice.split("\n").at(-1)).toBe(
			"利用者に、終局の結果について一、二文で反応してください。この通知への返事では駒を動かさない。",
		);
		await store.write((db) =>
			chess.startInTransaction(
				db,
				"s-vs",
				{ expectedRevision: "6", userColor: "white", opponent: "conversation" },
				"main",
			),
		);
		const startNotice = store.read((db) =>
			chess.screenNoticeInTransaction(db, {
				kind: "started",
				userColor: "white",
			}),
		);
		expect(startNotice.split("\n").at(-1)).toBe(
			"この対局の相手はあなたです。利用者に、対局を始める挨拶を一、二文で伝えてください。利用者の指せる手は画面に表示されているため、読み上げたり列挙したりしない。この通知への返事では駒を動かさない。",
		);
	} finally {
		store.close();
	}
});
