import type { GoalStep } from "eumenes-agency/agenda";
import type { GoalProgress, GoalQuestion } from "eumenes-agency/agenda/runtime";
import { goalDigest, type prepareGoalSnapshot } from "./goal-progress-context";

type Snapshot = ReturnType<typeof prepareGoalSnapshot>;
type Capability = Snapshot["capabilities"][number];
type WorkStep = Extract<GoalStep, { kind: "act" }>;
export type WorkDecision = "approve" | "decline";

type ProposedWork = {
	readonly binding: string;
	readonly permitScope: string;
	readonly evidence: string;
	readonly configurationRef?: string;
	readonly step: WorkStep;
};
type WorkQuestion = GoalQuestion & {
	readonly workConfirmation: {
		readonly bindings: readonly string[];
		readonly proposed: ProposedWork | null;
		readonly decision?: WorkDecision;
	};
};

export const workDeclined = "goal_work_declined";

export function isWorkQuestion(
	question: GoalQuestion,
): question is WorkQuestion {
	return "workConfirmation" in question;
}

function bindingOf(capability: Capability) {
	return goalDigest([
		capability.owner,
		capability.operationRef,
		capability.effect,
		capability.permitScopeDigest,
		capability.bindingRevisionId,
	]);
}

export function workDecision(
	row: GoalProgress,
	capability: Capability,
	currentSource: (ref: string) => boolean,
) {
	const binding = bindingOf(capability);
	return row.state.questions.findLast(
		(question): question is WorkQuestion =>
			isWorkQuestion(question) &&
			question.answeredBy !== undefined &&
			question.workConfirmation.bindings.includes(binding) &&
			currentSource(question.answeredBy),
	)?.workConfirmation.decision;
}

const evidenceOf = ({ context }: Snapshot, step: WorkStep) =>
	goalDigest(
		context.evidence.filter(({ ref }) => step.evidenceRefs.includes(ref)),
	);

export function workAdmission({
	owner,
	bindingRevisionId,
	permitId,
	permitRevision,
	operationRef,
}: Capability) {
	return { owner, bindingRevisionId, permitId, permitRevision, operationRef };
}

export const repeatedWork = "goal_unchanged_work";

export function workBasis(
	row: GoalProgress,
	snapshot: Snapshot,
	step: WorkStep,
	capability: Capability,
) {
	const lastWork = goalDigest([
		bindingOf(capability),
		step.request,
		[...step.criterionIds].sort(),
		evidenceOf(snapshot, step),
		row.state.configuration?.ref,
		row.state.questions.flatMap((q) =>
			q.answeredBy && !isWorkQuestion(q) ? [q.answeredBy] : [],
		),
	]);
	return { lastWork, workInputs: snapshot.workInputs };
}

export function unchangedWork(
	previous: { lastWork?: string; workInputs?: readonly string[] },
	basis: ReturnType<typeof workBasis>,
) {
	if (previous.lastWork !== basis.lastWork) return false;
	// The thought plan's act step has no document selection. Only a new, still
	// current input can unblock the same operation. Losing an input cannot.
	const known = new Set(previous.workInputs);
	return basis.workInputs.every((id) => known.has(id));
}

export function askForGoalWork(
	snapshot: Snapshot,
	step: WorkStep,
	capability: Capability,
	allowed: readonly Capability[],
): WorkQuestion {
	const { context, input } = snapshot;
	const bindings = allowed.map(bindingOf);
	const digest = goalDigest([context.contextId, bindings]);
	return {
		ref: `work-confirmation:${digest}`,
		criterionIds: step.criterionIds,
		missing: "登録目標の着手承認",
		question: [
			`登録目標「${context.goal.desiredState.slice(0, 160)}」の着手を承認しますか？`,
			`最初の作業は「${step.request.slice(0, 300)}」です。`,
			...allowed.map(({ description }) => `・${description}`),
			`（着手確認 ${digest.slice(0, 16)}）`,
		].join("\n"),
		inputSources: input.sources,
		workConfirmation: {
			bindings,
			proposed: {
				binding: bindingOf(capability),
				permitScope: capability.permitScopeDigest,
				evidence: evidenceOf(snapshot, step),
				...(step.resolvedQuestionRefs?.length &&
					context.configuration && {
						configurationRef: context.configuration.ref,
					}),
				step,
			},
		},
	};
}

export function pendingWorkQuestion(row: GoalProgress) {
	return row.state.questions.find(
		(question): question is WorkQuestion =>
			isWorkQuestion(question) && !!question.workConfirmation.proposed,
	);
}

export function rebindProposedWork(question: WorkQuestion, snapshot: Snapshot) {
	const { proposed } = question.workConfirmation;
	if (!proposed || evidenceOf(snapshot, proposed.step) !== proposed.evidence)
		return { kind: "stale" } as const;
	const { context, capabilities } = snapshot;
	const capability = capabilities.find(
		(item) => bindingOf(item) === proposed.binding,
	);
	if (!capability)
		return snapshot.permitScopes.includes(proposed.permitScope)
			? ({ kind: "unavailable" } as const)
			: ({ kind: "stale" } as const);
	const step: WorkStep = {
		...proposed.step,
		contextId: context.contextId,
		progressVersion: context.progressVersion,
		capabilityRef: capability.ref,
		resolvedQuestionRefs:
			proposed.configurationRef === context.configuration?.ref
				? (proposed.step.resolvedQuestionRefs ?? []).filter((ref) =>
						context.openQuestions.some(
							(question) => question.ref === ref && question.canResolve,
						),
					)
				: [],
	};
	return context.criteria.some(
		({ id, status }) => status === "open" && step.criterionIds.includes(id),
	)
		? ({ kind: "bound", step } as const)
		: ({ kind: "stale" } as const);
}

export function clearProposedWork(
	row: GoalProgress,
	ref: string,
	reason: string,
) {
	return row.state.questions.map((question) =>
		question.ref === ref && isWorkQuestion(question)
			? {
					...question,
					workConfirmation: { ...question.workConfirmation, proposed: null },
					...(!question.answeredBy && {
						resolution: {
							observationRef: ref,
							contextId: ref,
							progressVersion: row.progressVersion,
							reason,
						},
					}),
				}
			: question,
	);
}

export function recordWorkDecision(
	row: GoalProgress,
	question: WorkQuestion,
	decision: WorkDecision,
	sourceRef: string,
) {
	const approved = decision === "approve";
	return {
		phase: approved ? ("ready" as const) : ("waiting" as const),
		dueAtMs: null,
		state: {
			...row.state,
			watch: null,
			next: null,
			problem: approved ? null : workDeclined,
			questions: row.state.questions.map((item) =>
				item.ref === question.ref
					? {
							...question,
							answeredBy: sourceRef,
							workConfirmation: {
								...question.workConfirmation,
								decision,
								proposed: approved ? question.workConfirmation.proposed : null,
							},
						}
					: item,
			),
		},
	};
}
