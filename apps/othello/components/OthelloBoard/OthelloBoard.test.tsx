import "../../../component-test-env";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "bun:test";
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
	expect(start).toHaveBeenCalledExactlyOnceWith("white", "search");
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

it("starts a game against the agent, shows it choosing and offers to ask again when it chose nothing", () => {
	const start = vi.fn();
	const retry = vi.fn();
	const { rerender } = render(
		<OthelloBoard
			{...base}
			legalMoves={[]}
			opponent="conversation"
			agentName="光"
			opponentState="thinking"
			recent={[{ by: "ai", kind: "move", cell: "c3", flipped: 1 }]}
			onStart={start}
			onRetryOpponent={retry}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent("光が考えています…");
	expect(screen.getByText("光（白）")).toBeInTheDocument();
	expect(screen.getByText("光が c3 に置き、1枚返しました")).toBeInTheDocument();
	expect(
		screen.queryByRole("button", { name: "もう一度考えてもらう" }),
	).not.toBeInTheDocument();
	// The next game keeps the agent unless the user picks the AI.
	expect(screen.getByRole("radio", { name: "光" })).toBeChecked();
	fireEvent.click(screen.getByRole("radio", { name: "AI（探索）" }));
	fireEvent.click(
		screen.getByRole("button", { name: "黒（先手）で新しい対局" }),
	);
	expect(start).toHaveBeenCalledExactlyOnceWith("black", "search");
	rerender(
		<OthelloBoard
			{...base}
			legalMoves={[]}
			opponent="conversation"
			agentName="光"
			opponentState="stalled"
			onStart={start}
			onRetryOpponent={retry}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"光が手を決められませんでした",
	);
	fireEvent.click(screen.getByRole("button", { name: "もう一度考えてもらう" }));
	expect(retry).toHaveBeenCalledOnce();
	// Without a configured agentName it falls back to Eumenes.
	cleanup();
	render(
		<OthelloBoard
			{...base}
			legalMoves={[]}
			opponent="conversation"
			opponentState="thinking"
			onStart={start}
		/>,
	);
	expect(screen.getByRole("status")).toHaveTextContent(
		"Eumenesが考えています…",
	);
	expect(screen.getByText("Eumenes（白）")).toBeInTheDocument();
	expect(screen.getByRole("radio", { name: "Eumenes" })).toBeChecked();
});
