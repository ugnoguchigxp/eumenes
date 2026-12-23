import "../../../component-test-env";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "bun:test";
import { choosePlacement, LEVELS, readyChain } from "./decision";
import { DropDuel } from "./DropDuel";
import { TitleAnimation } from "./TitleAnimation";
import { SETTLED_TITLE_TIME } from "./titleTimeline";
import {
	clearScore,
	cloneGrid,
	createPairs,
	dropPair,
	findClear,
	type Grid,
	newGrid,
	simulate,
	STONE,
	setCell,
} from "./engine";
import { createMatch, type DuelMoment } from "./match";

afterEach(cleanup);

/** A grid from rows written bottom-up: digits are colours, `#` a stone, `.` empty. */
function grid(...bottomUp: string[]): Grid {
	const g = newGrid();
	bottomUp.forEach((row, i) => {
		[...row].forEach((ch, x) => {
			setCell(g, x, 12 - i, ch === "." ? 0 : ch === "#" ? STONE : Number(ch));
		});
	});
	return g;
}
const fixed = () => 0;

it("clears four of a colour with the stones next to them, and scores chains higher", () => {
	const g = grid("1111#.", "22#...");
	const c = findClear(g);
	expect(c?.count).toBe(4);
	expect(c?.stones).toEqual(
		expect.arrayContaining([
			[4, 12],
			[2, 11],
		]),
	);
	expect(clearScore(c!, 1)).toBe(40);
	expect(clearScore(c!, 2)).toBe(320);
	// Green four clears, the red above it falls next to three reds: a 2-chain.
	expect(simulate(grid("2111", "22..", "2...", "1...")).chain).toBe(2);
});

it("deals the same pairs to both sides from a seed, in four colours", () => {
	const a = createPairs(7);
	const b = createPairs(7);
	expect(a.colors).toHaveLength(4);
	expect(Array.from({ length: 20 }, (_, i) => a.at(i))).toEqual(
		Array.from({ length: 20 }, (_, i) => b.at(i)),
	);
});

it("the decision model takes a placement that fires a chain long enough for its level", () => {
	// Three greens under a red, three reds beside: one more green sets off a 2-chain.
	const g = grid("2111", "2...", "2...", "1...");
	expect(readyChain(g, [1, 2, 3, 4])).toBe(2);
	const pair = { a: 2, b: 2 };
	const chosen = choosePlacement(
		g,
		pair,
		{ incoming: 0, colors: [1, 2, 3, 4] },
		{ ...LEVELS.normal, fire: 2 },
		fixed,
	);
	expect(chosen).not.toBeNull();
	const after = cloneGrid(g);
	dropPair(after, chosen!.x, chosen!.r, pair.a, pair.b);
	expect(simulate(after).chain).toBe(2);
});

it("a match runs both sides on one clock and reports long chains", () => {
	const moments: DuelMoment[] = [];
	const clears: number[] = [];
	const match = createMatch({
		seed: 3,
		level: LEVELS.hard,
		onMoment: (m) => moments.push(m),
		onClear: (side, chain) => {
			if (side === "agent") clears.push(chain);
		},
		random: fixed,
	});
	// The user does nothing; the decision model keeps playing until the user's side tops out.
	for (let i = 0; i < 20_000 && !match.result(); i++) match.step(16);
	expect(match.result()).toBe("agent");
	expect(match.players[1].score).toBeGreaterThan(0);
	for (const m of moments) expect(["chain", "pinch"]).toContain(m.kind);
	// The strong level builds a long chain and buries the idle side with it.
	expect(moments).toContainEqual(
		expect.objectContaining({ kind: "chain", by: "agent", chain: 5 }),
	);
	// Each clear is reported with its step, so the 5-chain sounded steps 1 to 5 in order.
	expect(clears.join()).toContain("1,2,3,4,5");
});

it("the user's presses move the falling pair, and its landing is reported once", () => {
	const landed: string[] = [];
	const match = createMatch({
		seed: 1,
		level: LEVELS.easy,
		random: fixed,
		onLand: (side) => landed.push(side),
	});
	match.press("left");
	match.release("left");
	match.step(16);
	expect(match.players[0].piece?.x).toBe(1);
	expect(landed).toEqual([]);
	match.press("drop");
	match.step(16);
	expect(match.players[0].piece).toBeNull();
	expect(landed).toEqual(["user"]);
	// Settling and the next pair's fall report nothing more until it locks.
	for (let i = 0; i < 10; i++) match.step(16);
	expect(landed).toEqual(["user"]);
});

it("opens on the title screen, moves to the menu, starts, and pauses when focus leaves", () => {
	const onPhase = vi.fn();
	render(<DropDuel agentName="ルリ" onPhase={onPhase} />);
	expect(screen.getByText("ぷにぷにドロップ")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "はじめる" }));
	expect(screen.getByText("ルリとぷにぷにドロップで対戦")).toBeTruthy();
	expect(screen.getByText("決定モデルが操作")).toBeTruthy();
	fireEvent.click(screen.getByLabelText("つよい"));
	fireEvent.click(screen.getByRole("button", { name: "対戦を始める" }));
	expect(onPhase).toHaveBeenCalledWith({
		kind: "start",
		game: 1,
		level: "hard",
		wins: { user: 0, agent: 0 },
	});
	fireEvent.blur(screen.getByRole("application"));
	expect(screen.getByText("一時停止中")).toBeTruthy();
});

it("navigates between the title screen and menu via Enter and button", () => {
	render(<DropDuel agentName="ルリ" />);
	fireEvent.keyDown(screen.getByRole("application"), { code: "Enter" });
	expect(screen.getByText("ルリとぷにぷにドロップで対戦")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "タイトルを見る" }));
	expect(screen.getByRole("button", { name: "はじめる" })).toBeTruthy();
});

it("renders the title animation deterministically at the chain and title scenes", () => {
	const chain = render(<TitleAnimation time={6.9} />);
	expect(screen.getByText("1れんさ!")).toBeTruthy();
	chain.unmount();

	render(<TitleAnimation time={SETTLED_TITLE_TIME} />);
	expect(screen.getByText("PUNI PUNI DROP")).toBeTruthy();
	expect(screen.getByText("PRESS START")).toBeTruthy();
	expect(screen.getAllByText("ぷ")).toHaveLength(2);
	expect(screen.getAllByText("に")).toHaveLength(2);
	for (const ch of ["ド", "ロ", "ッ", "プ"]) {
		expect(screen.getByText(ch)).toBeTruthy();
	}
});
