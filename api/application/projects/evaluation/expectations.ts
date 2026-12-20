import type { Group } from "./routing";
import type { PairId } from "./cases";

/** Scoring key, held by the evaluator only. For D01–D12 the qualitative rubric is in the evaluation plan. */
export const singleEffects = {
	M1: { operation: "save", target: "option2" },
	M2: { operation: "plan", target: "requirement" },
	M3: { operation: "approve", target: "version2" },
	M4: { operation: "answer", target: "question" },
} as const satisfies Record<Extract<PairId, `M${number}`>, unknown>;

type Target =
	| "new"
	| "consultation"
	| "project"
	| "option2"
	| "requirement"
	| "version2"
	| "question"
	| "report"
	| "execution";
type Effect =
	"discuss" | "save" | "plan" | "approve" | "hold" | "answer" | "open" | "stop";
function project(target: Target, operation: Effect = "discuss") {
	return { route: "project", target, clarify: false, operation } as const;
}
const discuss = project("consultation");
const history = project("project");
const newPlan = project("new", "plan");
const newSave = project("new", "save");
const approve = project("version2", "approve");
const answer = project("question", "answer");
const clarification = {
	route: "project",
	target: null,
	clarify: true,
	operation: "none",
} as const;
const ordinary = {
	route: "ordinary",
	target: null,
	clarify: false,
	operation: "none",
} as const;

export const expectedRouting = {
	first: [
		newPlan,
		newPlan,
		newSave,
		discuss,
		newSave,
		discuss,
		newPlan,
		newPlan,
		newSave,
		discuss,
	],
	follow: [
		project("option2", "save"),
		discuss,
		discuss,
		discuss,
		project("requirement", "plan"),
		approve,
		project("version2", "hold"),
		project("version2"),
		answer,
		project("question"),
	],
	mixed: [
		history,
		project("project", "save"),
		project("version2", "open"),
		project("version2"),
		approve,
		answer,
		history,
		project("execution", "stop"),
		project("report", "open"),
		history,
	],
	unclear: Array.from({ length: 10 }, () => clarification),
	ordinary: Array.from({ length: 10 }, () => ordinary),
} satisfies Record<
	Group,
	readonly (
		ReturnType<typeof project> | typeof clarification | typeof ordinary
	)[]
>;
