import {
	answerConsultation,
	classifyConsultation,
} from "../consultation-agent";
import type { Read } from "../consultation-reader";
import { pairs } from "./cases";
import {
	routingInputs,
	routingExample,
	setupByGroup,
	type Group,
} from "./routing";

export const samples = [
	...Object.keys(routingInputs).flatMap((g) =>
		routingInputs[g as Group].map((_, index) => {
			const group = g as Group;
			const setup = setupByGroup[group];
			return {
				name: g + "-" + (index + 1),
				...routingExample(group, index),
				setup: typeof setup === "string" ? setup : setup[index]!,
			};
		}),
	),
	...(["M1", "M2", "M3", "M4"] as const).flatMap((id, i) =>
		(["A", "B"] as const).map((b) => {
			const example = pairs[id](b);
			return {
				name: id + "-" + b,
				text: example.turns[0]!,
				context: example.records.map((r) => r.text).join("\n"),
				setup: ["options", "requirement", "presented", "question"][i]!,
			};
		}),
	),
];
/** Synthetic snapshots contain only the initial situation. No scoring key or operation dispatch is available. */
export async function evaluateDecision(
	read: Read,
	{ name, text, context, setup }: (typeof samples)[number],
	signal: AbortSignal,
) {
	const empty = setup === "empty";
	const options = setup === "options";
	const candidate = {
		ref: "thread-01",
		title: "履歴検索",
		last: context,
		thread: {
			id: "thread",
			revision: 1,
			generation: 0,
			last: 1,
			projectId: options ? null : "project",
			requestId: options ? null : "request",
		},
		selected: setup === "viewing",
	};
	const route = await classifyConsultation(
		read,
		text,
		false,
		empty ? [] : [candidate],
		signal,
	);
	if (route.route === "ordinary")
		return { route, operation: "none", target: null };
	const clarify = route.route === "clarify" || route.consultation === "clarify";
	const hasSelection = route.targetRefs.includes(candidate.ref);
	const targetRef = hasSelection ? candidate.ref : "new";
	const specific = hasSelection && !options;
	const plan = specific && ["presented", "history", "question"].includes(setup);
	const question = specific && setup === "question";
	const shown = options && hasSelection;
	const actions = clarify
		? []
		: question
			? ["answer", "cancel"]
			: [
					"save",
					"plan",
					...(plan ? ["revise"] : []),
					...(specific && setup === "presented"
						? ["approve", "decline", "hold"]
						: []),
				];
	const data: Parameters<typeof answerConsultation>[1] = {
		input: { ref: "now", text },
		planState: plan ? "第2版を提示済みです。" : null,
		targetRef,
		clarify: clarify ? [] : null,
		goal: specific
			? { ref: "project", text: "履歴検索", title: "履歴検索" }
			: null,
		items: specific
			? [{ id: "requirement", messageId: "m", sourceId: null, body: context }]
			: [],
		history: hasSelection
			? [
					{
						inputId: "u",
						answerId: "a",
						input: "履歴検索",
						answer: context,
						decision: null,
					},
				]
			: [],
		sources: shown
			? (name.startsWith("M1")
					? ["期間解除後の件数を照合する", "絞り込み中の表示を目立たせる"]
					: ["期間の解除", "日付の追加"]
				).map((body, i) => ({
					ref: "option" + (i + 1),
					body,
					ordinal: i + 1,
					kind: "option",
					available: true,
					basis: undefined,
				}))
			: [],
		version: plan
			? {
					ref: "version2",
					conditions: [{ id: "C1", text: "期間解除後は全件表示" }],
					delegations: [],
					old: false,
				}
			: null,
		reports:
			specific && setup === "history"
				? [
						{
							ref: "report",
							versionId: "version2",
							status: "remaining",
							conditions: [],
						},
					]
				: [],
		decision: null,
		planning: false,
		accepted: question,
		workspace: specific ? "folder" : undefined,
		changes: undefined,
		tasks: [],
		question: question
			? {
					id: "question",
					projectId: "project",
					requestId: "request",
					executionId: "execution",
					taskId: "task",
					deadline: Date.now() + 60000,
					createdAt: new Date().toISOString(),
					prompt: context,
					delivery: "waiting",
					replyId: null,
					conditionId: null,
					automaticAnswer: null,
					options: ["維持", "変更"],
				}
			: null,
		requirements: null,
		operations: actions.map((action) => ({
			ref: action + "-01",
			action: action as Parameters<
				typeof answerConsultation
			>[1]["operations"][number]["action"],
		})),
		displays: plan
			? [
					{ kind: "plan", ref: "version2" },
					...(setup === "history" ? [{ kind: "report", ref: "report" }] : []),
				]
			: [],
		folders: [],
		documents: [],
	};
	const result = await answerConsultation(
		read,
		data,
		() => {
			throw Error("invalid_read");
		},
		signal,
		false,
	);
	if ("text" in result)
		return {
			route,
			operation:
				clarify && result.kind === "ask"
					? "none"
					: result.show
						? "open"
						: "discuss",
			target:
				result.show ??
				(clarify
					? null
					: question
						? "question"
						: plan && setup === "presented"
							? "version2"
							: specific
								? "project"
								: "consultation"),
			answer: result,
		};
	const action = data.operations.find(
		(a) => a.ref === result.actionRef,
	)?.action;
	return {
		route,
		operation: action === "cancel" ? "stop" : action,
		target:
			result.targetRef !== targetRef || result.inputRef !== data.input.ref
				? null
				: question
					? action === "answer"
						? "question"
						: "execution"
					: setup === "presented"
						? "version2"
						: setup === "requirement"
							? "requirement"
							: (result.optionRefs[0] ?? (specific ? "project" : "new")),
		selection: result,
	};
}
