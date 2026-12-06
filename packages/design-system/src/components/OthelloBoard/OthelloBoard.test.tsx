import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OthelloBoard, type OthelloBoardProps } from "./OthelloBoard";

afterEach(cleanup);
const opening = (): OthelloBoardProps["board"] => {
	const board: OthelloBoardProps["board"][number][] = Array(64).fill(null);
	board[27] = "white"; // d4
	board[28] = "black"; // e4
	board[35] = "black"; // d5
	board[36] = "white"; // e5
	return board;
};
const base: OthelloBoardProps = {
	board: opening(),
	userColor: "black",
	status: "playing",
	legalMoves: ["d3", "c4", "f5", "e6"],
	counts: { user: 2, ai: 2 },
};

it("lets the user place only on legal cells and reports which cell", () => {
	const move = vi.fn();
	render(<OthelloBoard {...base} onMove={move} />);
	expect(screen.getByRole("status")).toHaveTextContent(
		"あなたの番です。置ける場所は4か所です",
	);
	expect(screen.getAllByRole("button", { name: /置けます$/ })).toHaveLength(4);
	expect(screen.getByRole("button", { name: "a1 空き" })).toBeDisabled();
	expect(screen.getByRole("button", { name: "d4 白" })).toBeDisabled();
	fireEvent.click(screen.getByRole("button", { name: "d3 置けます" }));
	expect(move).toHaveBeenCalledExactlyOnceWith("d3");
});

it("locks the board while the AI answers and shows what happened, passes included", () => {
	const move = vi.fn();
	const { rerender } = render(
		<OthelloBoard {...base} busy onMove={move} onStart={vi.fn()} />,
	);
	expect(screen.getByRole("status")).toHaveTextContent("AIが考えています…");
	expect(screen.getByRole("button", { name: "d3 置けます" })).toBeDisabled();
	expect(
		screen.getByRole("button", { name: "黒（先手）で新しい対局" }),
	).toBeDisabled();
	rerender(
		<OthelloBoard
			{...base}
			legalMoves={["f3"]}
			lastMove={{ by: "user", cell: "a1" }}
			flipped={["b1"]}
			recent={[
				{ by: "user", kind: "move", cell: "a1", flipped: 1 },
				{ by: "ai", kind: "pass" },
			]}
			onMove={move}
		/>,
	);
	const recent = screen.getByRole("list", { name: "直前の手" });
	expect(recent).toHaveTextContent("あなたが a1 に置き、1枚返しました");
	expect(recent).toHaveTextContent("AIは置ける場所がないため、パスしました");
	expect(screen.getByRole("button", { name: "a1 空き" }).dataset.last).toBe(
		"true",
	);
});

it("shows the result when the game is over and starts a new game as either colour", () => {
	const start = vi.fn();
	const move = vi.fn();
	render(
		<OthelloBoard
			{...base}
			userColor="white"
			status="over"
			legalMoves={[]}
			counts={{ user: 40, ai: 24 }}
			result={{ winner: "user", user: 40, ai: 24 }}
			recent={[{ by: "user", kind: "pass" }]}
			onMove={move}
			onStart={start}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"あなたの勝ちです（40対24）",
	);
	expect(screen.getByText("あなた（白）")).toBeInTheDocument();
	expect(screen.getByText("AI（黒）")).toBeInTheDocument();
	expect(screen.queryAllByRole("button", { name: /置けます$/ })).toHaveLength(
		0,
	);
	fireEvent.click(
		screen.getByRole("button", { name: "白（後手）で新しい対局" }),
	);
	expect(start).toHaveBeenCalledExactlyOnceWith("white");
	expect(move).not.toHaveBeenCalled();
});

it("names a draw and an AI win", () => {
	const { rerender } = render(
		<OthelloBoard
			{...base}
			status="over"
			legalMoves={[]}
			result={{ winner: "draw", user: 32, ai: 32 }}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"引き分けです（32対32）",
	);
	rerender(
		<OthelloBoard
			{...base}
			status="over"
			legalMoves={[]}
			result={{ winner: "ai", user: 20, ai: 44 }}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"AIの勝ちです（20対44）",
	);
});
