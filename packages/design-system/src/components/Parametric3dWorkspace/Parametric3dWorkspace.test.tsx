import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	Parametric3dWorkspace,
	type Parametric3dPreviewState,
} from "./Parametric3dWorkspace";

afterEach(cleanup);
const base = {
	available: true,
	history: [
		{
			id: "p1",
			title: "スマホ台座",
			updatedAt: Date.UTC(2026, 11, 6, 12),
			thumbnailUrl: "/api/parametric3d/projects/p1/content?format=png&view=iso",
		},
	],
	onSelect: vi.fn(),
	onSave: vi.fn(),
	onDelete: vi.fn(),
	onRename: vi.fn(),
};
const parts = [
	{
		name: "base",
		size: [80, 80, 5] as [number, number, number],
		bboxMin: [-40, -40, 0] as [number, number, number],
		bboxMax: [40, 40, 5] as [number, number, number],
		volume: 25092.388,
		surfaceArea: 11293.09,
		watertight: true,
		components: 1,
		tris: 252,
	},
	{
		name: "posts",
		size: [66, 66, 40] as [number, number, number],
		bboxMin: [-33, -33, 5] as [number, number, number],
		bboxMax: [33, 33, 45] as [number, number, number],
		volume: 4494.881,
		watertight: false,
		components: 4,
		tris: 496,
	},
];
const work = {
	workRef: "w1",
	title: "スマホ台座",
	revision: 2,
	dirty: true,
	busy: false,
	savedRef: null,
	parts,
	warnings: [],
	script: 'units("mm")\nbase = cyl(40, 5, segs=64, z0=0)',
	downloads: { glb: "/api/parametric3d/works/w1/content?format=glb" },
};

it("shows the measured extent and parts, and hands the shown model to the viewer", () => {
	const onSave = vi.fn();
	const states: Parametric3dPreviewState[] = [];
	render(
		<Parametric3dWorkspace
			{...base}
			onSave={onSave}
			work={work}
			viewing={null}
			renderPreview={(state) => {
				states.push(state);
				return <div>viewer</div>;
			}}
		/>,
	);
	expect(screen.getByText("80 × 80 × 45 mm")).toBeInTheDocument();
	expect(screen.getByText("1部品が水密ではありません")).toBeInTheDocument();
	expect(screen.getByText("未保存")).toBeInTheDocument();
	expect(screen.getByText("（4個）")).toBeInTheDocument();
	expect(states.at(-1)).toMatchObject({
		targetKind: "works",
		targetId: "w1",
		modelKey: "works:w1:2",
		partNames: ["base", "posts"],
		selectedPart: null,
		hiddenParts: [],
	});
	fireEvent.click(screen.getByRole("button", { name: "保存" }));
	expect(onSave).toHaveBeenCalledOnce();
});

it("selects and hides parts from the table and from the viewer pick", () => {
	const states: Parametric3dPreviewState[] = [];
	render(
		<Parametric3dWorkspace
			{...base}
			work={work}
			viewing={null}
			renderPreview={(state) => {
				states.push(state);
				return null;
			}}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: /^posts/ }));
	expect(states.at(-1)?.selectedPart).toBe("posts");
	expect(screen.getByLabelText("postsの実測")).toHaveTextContent("Z 5〜45");
	fireEvent.click(screen.getByRole("checkbox", { name: "baseを表示" }));
	expect(states.at(-1)?.hiddenParts).toEqual(["base"]);
	act(() => states.at(-1)?.onPickPart(null));
	expect(screen.queryByLabelText("postsの実測")).not.toBeInTheDocument();
});

it("opens a saved model from the library grid", () => {
	const onSelect = vi.fn();
	render(
		<Parametric3dWorkspace
			{...base}
			onSelect={onSelect}
			work={null}
			viewing={null}
		/>,
	);
	// Nothing is shown yet, so the screen starts on the library.
	const open = screen.getByRole("button", { name: "スマホ台座を開く" });
	expect(open.querySelector("img")).toHaveAttribute(
		"src",
		base.history[0]!.thumbnailUrl,
	);
	fireEvent.click(open);
	expect(onSelect).toHaveBeenCalledWith("p1");
});

it("shows a chosen saved model over an unrelated draft, and can go back to the draft", () => {
	const onSelect = vi.fn();
	const states: Parametric3dPreviewState[] = [];
	render(
		<Parametric3dWorkspace
			{...base}
			onSelect={onSelect}
			work={work}
			viewing={{
				id: "p1",
				title: "古い台座",
				savedRevision: 3,
				parts,
				downloads: {},
			}}
			renderPreview={(state) => {
				states.push(state);
				return null;
			}}
		/>,
	);
	expect(states.at(-1)).toMatchObject({
		targetKind: "projects",
		targetId: "p1",
		modelKey: "projects:p1:3",
	});
	expect(
		screen.getByRole("button", { name: "名前を変更" }),
	).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "作業中の下書きを表示" }));
	expect(onSelect).toHaveBeenCalledWith("");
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
