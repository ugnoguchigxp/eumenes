import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { EvaluationPanel } from "./EvaluationPanel";
import { PersonModelWorkspace } from "./PersonModelWorkspace";
import type { PersonModelView, PersonModelWorkspaceData } from "./types";

const originalShowModal = Object.getOwnPropertyDescriptor(
	HTMLDialogElement.prototype,
	"showModal",
);
afterEach(() => {
	if (originalShowModal)
		Object.defineProperty(
			HTMLDialogElement.prototype,
			"showModal",
			originalShowModal,
		);
	else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
});

const person = {
	modelId: "fixture-id",
	name: "採録対象の氏名",
	revision: 1,
	generation: 1,
	capturing: false,
};
const model: PersonModelView = {
	...person,
	topics: [],
	topicProgress: [],
	trees: [],
	evidence: [],
	conflicts: [],
	questions: [],
	versions: [],
	replays: [],
	captures: [],
};

it("opens blinded scoring without displaying the model picker or study results", async () => {
	const showModal = vi.fn(function (this: HTMLDialogElement) {
		this.open = true;
	});
	Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
		configurable: true,
		value: showModal,
	});
	const data: PersonModelWorkspaceData = {
		items: [person],
		model,
		replay: null,
		evaluation: {
			revision: 3,
			state: "score",
			method: "adaptive",
			rubric: "最初の判断が一致するかを確認する。",
			rounds: 3,
			next: null,
			pairs: [],
			trials: [
				{
					trialId: "anonymous-trial",
					caseId: "scene-1",
					scene: "集合場所を変える場面",
					styleRequired: true,
					answers: ["向かっている人に一報します。"],
					clues: [],
					baseline: {
						focus: "出発状況",
						response: "先に連絡します。",
						action: "予定を伝える",
					},
				},
				{
					trialId: "other-anonymous-trial",
					caseId: "scene-2",
					scene: "連絡を待つ場面",
					styleRequired: false,
					answers: ["状況が分かってから連絡します。"],
					clues: [],
				},
			],
			failed: false,
			canScore: false,
			result: { studyId: "集計時の参加者を特定する値", replay: null },
		},
	};
	const user = userEvent.setup();
	const dispatch = vi.fn(async () => true);
	render(
		<PersonModelWorkspace
			data={data}
			act={dispatch}
			pending={false}
			message=""
		/>,
	);
	expect(screen.getByRole("option", { name: person.name })).toBeInTheDocument();
	await user.click(screen.getByRole("button", { name: "評価" }));
	expect(screen.queryByText(person.name)).not.toBeInTheDocument();
	const scoring = screen.getByRole("dialog", { name: "方式を伏せた採点" });
	const score = within(scoring);
	expect(score.getByText("向かっている人に一報します。")).toBeVisible();
	expect(score.getByText("先に連絡します。")).toBeVisible();
	expect(screen.queryByText(/集計時の参加者を特定/)).not.toBeInTheDocument();
	expect(showModal).toHaveBeenCalledOnce();
	await user.selectOptions(
		score.getByLabelText("本人が見た言葉選び・説明の長さ・相手への配慮"),
		"4",
	);
	const [rated, unrated] = score.getAllByRole("button", {
		name: "方式を伏せた採点を保存",
	});
	await user.click(rated!);
	expect(dispatch).toHaveBeenCalledWith(
		"eval-rate",
		expect.objectContaining({
			evaluationRevision: "3",
			trialId: "anonymous-trial",
			rating: expect.stringContaining('"style":4'),
		}),
	);
	await user.click(unrated!);
	expect(dispatch).toHaveBeenCalledWith(
		"eval-rate",
		expect.objectContaining({
			evaluationRevision: "3",
			trialId: "other-anonymous-trial",
			rating: expect.stringContaining('"style":null'),
		}),
	);
	await user.click(score.getByRole("button", { name: "採点を閉じる" }));
	expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	expect(screen.getByRole("option", { name: person.name })).toBeInTheDocument();
	const evaluationTab = screen.getByRole("button", { name: "評価" });
	await waitFor(() => expect(evaluationTab).toHaveFocus());
	await user.click(evaluationTab);
	expect(
		screen.getByRole("dialog", { name: "方式を伏せた採点" }),
	).toBeVisible();
});

it("shows the failed trial count and the interview export while scoring is on hold", () => {
	const incompleteReplay = { ready: 27, failed: 1 };
	render(
		<EvaluationPanel
			model={model}
			pending={false}
			act={vi.fn(async () => true)}
			evaluation={{
				revision: 4,
				state: "run",
				method: "adaptive",
				rubric: null,
				rounds: 6,
				next: null,
				pairs: [],
				trials: [],
				failed: true,
				incompleteReplay,
				canScore: false,
				result: { rounds: 6, incompleteReplay, replay: null },
			}}
		/>,
	);
	expect(screen.getByText(/応答がそろった試行は27件/)).toBeVisible();
	expect(screen.getByText(/失敗・取消は1件/)).toBeVisible();
	expect(screen.getByText("集計用の採録結果")).toBeVisible();
	expect(screen.getByText("比較評価は保留中です。")).toBeVisible();
	expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
