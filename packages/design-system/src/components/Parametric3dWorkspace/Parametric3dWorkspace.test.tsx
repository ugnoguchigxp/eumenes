import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Parametric3dWorkspace } from "./Parametric3dWorkspace";

afterEach(cleanup);
const base = {
	available: true,
	history: [{ id: "p1", title: "スマホ台座" }],
	onSelect: vi.fn(),
	onSave: vi.fn(),
	onDelete: vi.fn(),
	onRename: vi.fn(),
};

it("shows measured parts and delegates save/select", () => {
	const onSave = vi.fn();
	const onSelect = vi.fn();
	render(
		<Parametric3dWorkspace
			{...base}
			onSave={onSave}
			onSelect={onSelect}
			work={{
				workRef: "w1",
				title: "スマホ台座",
				revision: 2,
				dirty: true,
				busy: false,
				savedRef: null,
				parts: [
					{
						name: "result",
						size: [80, 80, 5],
						volume: 22992.4,
						watertight: true,
						tris: 252,
					},
				],
				downloads: { glb: "/api/parametric3d/works/w1/content?format=glb" },
			}}
			viewing={null}
		/>,
	);
	expect(screen.getByText("80 × 80 × 5")).toBeInTheDocument();
	expect(screen.getByText("未保存の変更があります")).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "保存" }));
	expect(onSave).toHaveBeenCalledOnce();
	fireEvent.click(screen.getByRole("button", { name: "スマホ台座" }));
	expect(onSelect).toHaveBeenCalledWith("p1");
});

it("delegates the return to the conversation when a session is live", () => {
	const onReturn = vi.fn();
	render(
		<Parametric3dWorkspace
			{...base}
			onReturn={onReturn}
			work={null}
			viewing={null}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "会話に戻る" }));
	expect(onReturn).toHaveBeenCalledOnce();
});

it("shows the unavailable reason without a save action", () => {
	render(
		<Parametric3dWorkspace
			{...base}
			available={false}
			unavailableReason="Formaを利用できません"
			history={[]}
			work={null}
			viewing={null}
		/>,
	);
	expect(screen.getByRole("alert")).toHaveTextContent("Formaを利用できません");
	expect(
		screen.queryByRole("button", { name: "保存" }),
	).not.toBeInTheDocument();
});
