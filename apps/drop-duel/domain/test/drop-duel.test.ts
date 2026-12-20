import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../../../api/infrastructure/sqlite";
import { createDropDuel, migrations } from "..";
import { phaseInputSchema } from "../contracts";
import { phaseFacts, phaseNotice } from "../service/conversation";

const directories: string[] = [];
afterEach(() => {
	for (const dir of directories.splice(0))
		rmSync(dir, { recursive: true, force: true });
});
function database() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-drop-duel-"));
	directories.push(dir);
	return openStore(
		join(dir, "fixture.db"),
		migrations.map((m) => m.sql),
	);
}
const parse = (input: Record<string, string | boolean>) =>
	phaseInputSchema.parse(input);

test("phases arrive as strings and are read as numbers", () => {
	expect(
		parse({
			kind: "chain",
			game: "2",
			side: "agent",
			chain: "5",
			sent: "42",
			cancelled: "6",
		}),
	).toEqual({
		kind: "chain",
		game: 2,
		side: "agent",
		chain: 5,
		sent: 42,
		cancelled: 6,
	});
	for (const bad of [
		{ kind: "chain", game: "1", side: "user" },
		{ kind: "start", game: "1", level: "max", winsUser: "0", winsAgent: "0" },
		{ kind: "pinch", game: "1", side: "user", height: "-1", incoming: "0" },
		{
			kind: "pinch",
			game: "1",
			side: "user",
			height: "3",
			incoming: "0",
			extra: "x",
		},
	])
		expect(phaseInputSchema.safeParse(bad).success).toBe(false);
});

test("each phase is worded as one line of facts", () => {
	expect(
		phaseFacts(
			parse({
				kind: "start",
				game: "1",
				level: "hard",
				winsUser: "0",
				winsAgent: "0",
			}),
		),
	).toBe(
		"第1試合が始まった（2本先取、決定モデルの強さ: つよい、ここまで 利用者0勝・あなた0勝）。",
	);
	expect(
		phaseFacts(
			parse({
				kind: "chain",
				game: "1",
				side: "agent",
				chain: "3",
				sent: "0",
				cancelled: "14",
			}),
		),
	).toBe("第1試合: あなたの側が3連鎖、届く石を14個相殺した。");
	expect(
		phaseFacts(
			parse({
				kind: "pinch",
				game: "2",
				side: "user",
				height: "11",
				incoming: "24",
			}),
		),
	).toBe("第2試合: 利用者がピンチ（×の列の高さ 11/12、届く石 24個）。");
	expect(
		phaseFacts(
			parse({
				kind: "end",
				game: "3",
				winner: "agent",
				winsUser: "1",
				winsAgent: "2",
				matchOver: true,
				scoreUser: "5230",
				scoreAgent: "12880",
				maxChainUser: "3",
				maxChainAgent: "6",
				seconds: "141",
			}),
		),
	).toBe(
		"第3試合が終わった: あなたの側の勝ち（141秒、最大連鎖 利用者3・あなた6、得点 利用者5230・あなた12880）。マッチ終了（利用者1勝・あなた2勝）。",
	);
});

test("the notice says who plays the agent's side and asks for one remark on this phase", () => {
	const text = phaseNotice(
		parse({
			kind: "pinch",
			game: "1",
			side: "agent",
			height: "10",
			incoming: "0",
		}),
	);
	const lines = text.split("\n");
	expect(lines[0]).toBe(
		"【通知】ぷにぷにドロップの画面で局面が動いた。第1試合: あなたの側がピンチ（×の列の高さ 10/12、届く石 0個）。",
	);
	expect(lines[1]).toContain(
		"あなたの側の盤は決定モデル（探索AI）がリアルタイムに操作していて、あなたは操作していない",
	);
	expect(lines[2]).toStartWith(
		"自分の側が危ないことに、焦る・踏ん張るなど一言で反応する。",
	);
	expect(lines[2]).toContain("あなたが操作した・これからこう積むとは言わない");
});

test("a phase is recorded once per request id and the newest ones are the screen's facts", async () => {
	const store = database();
	const duel = createDropDuel({ clock: () => "2026-12-06T10:00:00.000Z" });
	const start = {
		kind: "start",
		game: "1",
		level: "normal",
		winsUser: "0",
		winsAgent: "0",
	};
	await store.write((db) => {
		const first = duel.recordPhaseInTransaction(db, "r1", start);
		expect(first.replay).toBe(false);
		const again = duel.recordPhaseInTransaction(db, "r1", {});
		expect(again).toEqual({ receipt: first.receipt, replay: true });
		expect(() =>
			duel.recordPhaseInTransaction(db, "r2", { kind: "start" }),
		).toThrow("invalid_drop_duel_input");
		duel.recordPhaseInTransaction(db, "r3", {
			kind: "chain",
			game: "1",
			side: "user",
			chain: "3",
			sent: "9",
			cancelled: "0",
		});
	});
	const facts = store.read((db) => duel.screenFactsInTransaction(db, true));
	expect(facts.slice(-2)).toEqual([
		"- 第1試合が始まった（2本先取、決定モデルの強さ: ふつう、ここまで 利用者0勝・あなた0勝）。",
		"- 第1試合: 利用者が3連鎖、石を9個送った。",
	]);
	expect(store.read((db) => duel.screenFactsInTransaction(db, false))).toEqual([
		"ぷにぷにドロップの画面はまだ表示を終えていない。",
	]);
	expect(store.read((db) => duel.readInTransaction(db, "r2"))).toBeNull();
});

test("the screen's facts are only the game on screen: since its start, while recent", async () => {
	const store = database();
	let now = "2026-12-06T10:00:00.000Z";
	const duel = createDropDuel({ clock: () => now });
	const phase = (id: string, input: Record<string, string | boolean>) =>
		store.write((db) => duel.recordPhaseInTransaction(db, id, input));
	await phase("a", {
		kind: "start",
		game: "1",
		level: "easy",
		winsUser: "0",
		winsAgent: "0",
	});
	await phase("b", {
		kind: "pinch",
		game: "1",
		side: "user",
		height: "10",
		incoming: "0",
	});
	await phase("c", {
		kind: "start",
		game: "2",
		level: "easy",
		winsUser: "0",
		winsAgent: "1",
	});
	const facts = () =>
		store.read((db) => duel.screenFactsInTransaction(db, true));
	expect(facts().filter((l) => l.startsWith("- "))).toEqual([
		"- 第2試合が始まった（2本先取、決定モデルの強さ: よわい、ここまで 利用者0勝・あなた1勝）。",
	]);
	// Yesterday's match is not the game on screen.
	now = "2026-12-06T10:20:00.000Z";
	expect(facts().at(-1)).toBe(
		"今の対戦の局面は届いていない（まだ始まっていないか、前の対戦から時間がたっている）。",
	);
});

test("only the most recent completed match supplies a result, independent of later rounds and retries", async () => {
	const store = database();
	try {
		const duel = createDropDuel();
		const end = (id: string, score: string, matchOver: boolean) =>
			store.write((db) =>
				duel.recordPhaseInTransaction(db, id, {
					kind: "end",
					game: matchOver ? "3" : "1",
					winner: "user",
					winsUser: matchOver ? "2" : "1",
					winsAgent: matchOver ? "1" : "0",
					matchOver,
					scoreUser: score,
					scoreAgent: "800",
					maxChainUser: "7",
					maxChainAgent: "3",
					seconds: "100",
				}),
			);
		const read = () => store.read((db) => duel.latestResultInTransaction(db));
		await end("part", "1500", false);
		expect(read()).toBeNull();
		await end("final-1", "2000", true);
		expect(read()).toContain("2000");
		await end("final-2", "3400", true);
		await end("final-1", "2000", true);
		await end("another", "2400", false);
		expect(read()).toContain("3400");
		expect(read()).not.toContain("2000");
		expect(read()).not.toContain("連鎖");
	} finally {
		await store.close();
	}
});
