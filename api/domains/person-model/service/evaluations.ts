import type { Database } from "bun:sqlite";
import { minimumPilotRounds, validStyleCaseIds } from "../contracts/evaluation";
import type {
	BaselineAnswer,
	CaseReplacement,
	EvaluationPlan,
	EvaluationRating,
	HeldOutCase,
	IncompleteReplay,
	InterviewRating,
} from "../contracts/evaluation";
import {
	acceptedRoundCount,
	draftOf,
	recentCaptures,
	saveModel,
	topicsOf,
	versionById,
	versionsFor,
} from "../repository";
import {
	evaluationOf,
	saveEvaluation,
	type Evaluation,
	type Trial,
} from "../repository/evaluations";
import { replayById, replayTurns } from "../repository/replays";
import { readModel, readVersion } from "./sources";
import {
	createReplay,
	currentAnswers,
	pauseForEvaluation,
	queueReplayTurn,
	replayContent,
	type ReplayDeps,
} from "./replays";

const pilotWaves = [
	{ first: "A", adaptive: "B" },
	{ first: "B", adaptive: "B" },
	{ first: "A", adaptive: "A" },
	{ first: "B", adaptive: "A" },
] as const;
const METHODS = ["tree", "excerpts"] as const;

export type EvaluationEdit = { modelId: string; evaluationRevision: number };

function requirePlan(plan: EvaluationPlan, method: Evaluation["method"]) {
	const scenarios = [...plan.cases, ...(plan.reserveCases ?? [])];
	const ids = new Set(scenarios.map(({ id }) => id));
	if (
		ids.size !== scenarios.length ||
		(plan.reserveCases?.length && !plan.replaceWhen)
	)
		throw new Error("person_model_evaluation_plan_invalid");
	const pairs = new Map<string, HeldOutCase[]>();
	for (const scenario of scenarios) {
		if (
			new Set(scenario.clues.map(({ id }) => id)).size !== scenario.clues.length
		)
			throw new Error("person_model_evaluation_plan_invalid");
		const paired = scenario.kind === "condition" || scenario.kind === "surface";
		if (paired !== (scenario.pairId !== null))
			throw new Error("person_model_evaluation_plan_invalid");
		if (scenario.pairId)
			pairs.set(scenario.pairId, [
				...(pairs.get(scenario.pairId) ?? []),
				scenario,
			]);
	}
	if (method === "fixed") {
		if (
			scenarios.length ||
			plan.fixedQuestions.length !== 12 ||
			plan.styleCaseIds !== undefined
		)
			throw new Error("person_model_evaluation_plan_invalid");
		return;
	}
	const kinds = plan.cases.map(({ kind }) => kind);
	const activePairs = new Set(
		plan.cases.flatMap(({ pairId }) => (pairId ? [pairId] : [])),
	);
	if (
		plan.cases.length !== 14 ||
		!validStyleCaseIds(
			new Set(plan.cases.map(({ id }) => id)),
			plan.styleCaseIds,
		) ||
		plan.fixedQuestions.length ||
		kinds.filter((kind) => kind === "outside").length !== 1 ||
		kinds.filter((kind) => kind === "insufficient").length !== 1 ||
		activePairs.size !== 6 ||
		[...pairs.values()].some(
			([one, two, ...more]) =>
				!one || !two || more.length || one.kind !== two.kind,
		) ||
		plan.reserveCases?.some(
			({ pairId }) => pairId && activePairs.has(pairId),
		) ||
		!kinds.includes("surface") ||
		!kinds.includes("condition")
	)
		throw new Error("person_model_evaluation_plan_invalid");
}

function replaceCases(plan: EvaluationPlan, replacements: CaseReplacement[]) {
	const replaces = new Map(
		replacements.map(({ original, reserve }) => [original, reserve]),
	);
	const originalIds = new Set(plan.cases.map(({ id }) => id));
	if (
		replaces.size !== replacements.length ||
		new Set(replaces.values()).size !== replacements.length ||
		replacements.some(({ original }) => !originalIds.has(original))
	)
		throw new Error("person_model_evaluation_case_invalid");
	const cases = plan.cases.map((scenario) => {
		const reserveId = replaces.get(scenario.id);
		if (reserveId === undefined) return scenario;
		const replacement = plan.reserveCases?.find(({ id }) => id === reserveId);
		if (!replacement || replacement.kind !== scenario.kind)
			throw new Error("person_model_evaluation_case_invalid");
		return replacement;
	});
	const replaced = { ...plan, cases };
	if (plan.styleCaseIds)
		replaced.styleCaseIds = plan.styleCaseIds.map(
			(id) => replaces.get(id) ?? id,
		);
	requirePlan({ ...replaced, reserveCases: [] }, "adaptive");
	return replaced;
}

function trialView(
	deps: ReplayDeps,
	db: Database,
	row: Evaluation,
	trial: Trial,
) {
	const replay = replayById(db, trial.replayId);
	if (
		!replay ||
		replay.evaluation_ref !== trial.id ||
		replay.model_id !== row.modelId
	)
		return null;
	const content = replayContent(deps, db, replay);
	if (!content?.trees.length) return null;
	const turns = currentAnswers(replay, replayTurns(db, replay.id), content);
	if (turns.some(({ available }) => !available)) return null;
	const last = turns.at(-1);
	const scenario = row.plan.cases.find(({ id }) => id === trial.caseId)!;
	const followUp =
		last?.answer?.kind === "ask" &&
		last.turn.prior_revision < 2 &&
		!trial.closed;
	return {
		trialId: trial.id,
		caseId: trial.caseId,
		scene: scenario.scene,
		styleRequired: row.plan.styleCaseIds?.includes(scenario.id) ?? true,
		revision: replay.revision,
		state: last?.turn.state ?? "queued",
		awaitingClue: followUp,
		clues: scenario.clues
			.filter(({ id }) => !trial.clues.includes(id))
			.map(({ id, whenAsked }) => ({ id, whenAsked })),
		answers: turns.flatMap(({ answer }) => (answer ? [answer.text] : [])),
	};
}

function summarize(
	row: Evaluation,
	complete: boolean,
	incompleteReplay: IncompleteReplay | null = null,
) {
	const ratings = row.trials.flatMap((trial) =>
		trial.rating && trial.grounded !== undefined
			? [
					{
						caseId: trial.caseId,
						method: trial.method,
						...trial.rating,
						grounded: trial.grounded,
					},
				]
			: [],
	);
	return {
		studyId: row.plan.studyId,
		participant: row.plan.participant,
		topic: row.plan.topic,
		firstTopic: pilotWaves[row.plan.participant - 1]!.first,
		method: row.method,
		interview: row.interview,
		rounds: row.rounds,
		...(incompleteReplay ? { incompleteReplay } : {}),
		replay:
			complete && row.method === "adaptive"
				? {
						cases: row.plan.cases.map(({ id, pairId, kind }) => ({
							id,
							pairId,
							kind,
						})),
						changedPairs: row.changedPairs,
						...(row.plan.styleCaseIds
							? { styleCaseIds: row.plan.styleCaseIds }
							: {}),
						ratings,
					}
				: null,
	};
}

function evaluationView(deps: ReplayDeps, db: Database, modelId: string) {
	const model = readModel(db, deps.owner, modelId);
	const row = evaluationOf(db, modelId);
	if (!row) return null;
	const next =
		row.state === "baseline"
			? row.plan.cases.find(({ id }) => !row.baselines[id])
			: null;
	const trialViews = ["run", "score", "audit", "complete"].includes(row.state)
		? row.trials.map((trial) => ({
				id: trial.id,
				view: trialView(deps, db, row, trial),
			}))
		: [];
	const available = trialViews.every(({ view }) => view !== null);
	const failed = trialViews.filter(
		({ view }) => view?.state === "failed" || view?.state === "cancelled",
	).length;
	const ready = trialViews.filter(
		({ view }) => view?.state === "completed" && !view.awaitingClue,
	).length;
	const valid = available && failed === 0;
	const incompleteReplay =
		available && failed > 0 && row.state === "run" ? { ready, failed } : null;
	const complete = row.state === "complete";
	const unfinishedEvaluation =
		!complete &&
		available &&
		row.draftRevision === model.draft_revision &&
		row.interview &&
		(row.interview.stopped ||
			(row.rounds !== null && row.rounds < minimumPilotRounds) ||
			incompleteReplay !== null);
	return {
		revision: row.revision,
		state: row.state,
		method: row.method,
		rubric: row.state === "score" ? (row.plan.rubric ?? null) : null,
		rounds: row.rounds ?? acceptedRoundCount(db, modelId),
		next: next ? { id: next.id, scene: next.scene } : null,
		pairs:
			row.state === "review"
				? [
						...new Set(
							row.plan.cases.flatMap(({ pairId }) => (pairId ? [pairId] : [])),
						),
					]
				: [],
		trials:
			row.state === "run"
				? trialViews.flatMap(({ view }) => (view?.awaitingClue ? [view] : []))
				: row.state === "score"
					? trialViews.flatMap(({ id, view }) =>
							view && !row.trials.find((trial) => trial.id === id)?.rating
								? [{ ...view, baseline: row.baselines[view.caseId] }]
								: [],
						)
					: row.state === "audit"
						? row.trials.flatMap((trial) => {
								if (trial.grounded !== undefined) return [];
								const view = trialViews.find(({ id }) => id === trial.id)?.view;
								const replay = replayById(db, trial.replayId);
								if (!view || !replay) return [];
								const content = replayContent(deps, db, replay);
								if (!content) return [];
								const answers = currentAnswers(
									replay,
									replayTurns(db, replay.id),
									content,
								);
								const linked = new Set(
									answers.flatMap(({ answer }) => answer?.evidenceIds ?? []),
								);
								return [
									{
										...view,
										method: trial.method,
										evidence: content.evidence.filter(({ id }) =>
											linked.has(id),
										),
									},
								];
							})
						: [],
		failed: !valid,
		incompleteReplay,
		canScore: valid && row.state === "run" && ready === trialViews.length,
		result:
			valid && complete
				? summarize(row, true)
				: unfinishedEvaluation
					? summarize(row, false, incompleteReplay)
					: null,
	};
}

export function createPersonEvaluations(deps: ReplayDeps) {
	function get(db: Database, modelId: string) {
		const model = readModel(db, deps.owner, modelId);
		return { model, row: evaluationOf(db, modelId) };
	}
	function edit(
		db: Database,
		input: EvaluationEdit,
		state: Evaluation["state"],
	) {
		const { model, row } = get(db, input.modelId);
		if (
			!row ||
			row.revision !== input.evaluationRevision ||
			row.state !== state
		)
			throw new Error("revision_conflict");
		return { model, row };
	}
	function commit(db: Database, row: Evaluation) {
		row.revision++;
		saveEvaluation(db, row);
		return { modelId: row.modelId, evaluationRevision: row.revision };
	}
	return {
		planInTransaction(
			db: Database,
			input: {
				modelId: string;
				expectedRevision: number;
				plan: EvaluationPlan;
			},
		) {
			const { model, row } = get(db, input.modelId);
			if (
				row ||
				model.revision !== input.expectedRevision ||
				model.capture_since ||
				model.draft_revision > 0 ||
				acceptedRoundCount(db, model.id, true) ||
				versionsFor(db, model.id).length
			)
				throw new Error("person_model_evaluation_requires_new_model");
			const method =
				pilotWaves[input.plan.participant - 1]?.adaptive === input.plan.topic
					? "adaptive"
					: "fixed";
			requirePlan(input.plan, method);
			const draft = draftOf(model);
			const topic = topicsOf(model)[0]!;
			draft.questions = input.plan.fixedQuestions.map((question, index) => ({
				id: `fixed_${index + 1}`,
				topic,
				question,
				condition: question,
				difference: "",
				opportunity: "",
				evidenceIds: [],
				status: "ready",
			}));
			saveModel(db, {
				...model,
				draft_json: JSON.stringify(draft),
				revision: model.revision + 1,
				updated_at: deps.now(),
			});
			return commit(db, {
				modelId: model.id,
				revision: 0,
				plan: input.plan,
				method,
				state: "collect",
				draftRevision: null,
				interview: null,
				rounds: null,
				version: null,
				baselines: {},
				changedPairs: [],
				trials: [],
			});
		},
		freezeInTransaction(
			db: Database,
			input: EvaluationEdit & {
				interview: InterviewRating;
				replacements?: CaseReplacement[];
			},
		) {
			const { model, row } = edit(db, input, "collect");
			if (
				recentCaptures(db, model.id, 12).some(
					({ status }) => status === "queued",
				)
			)
				throw new Error("person_model_evaluation_capture_pending");
			if (input.interview.spontaneous > input.interview.decisionPoints)
				throw new Error("person_model_evaluation_plan_invalid");
			if (input.replacements?.length) {
				if (row.method !== "adaptive")
					throw new Error("person_model_evaluation_case_invalid");
				row.plan = replaceCases(row.plan, input.replacements);
			}
			pauseForEvaluation(db, model, deps.now());
			row.interview = input.interview;
			row.rounds = acceptedRoundCount(db, model.id);
			row.draftRevision = model.draft_revision;
			row.state = row.method === "fixed" ? "complete" : "baseline";
			return commit(db, row);
		},
		recordBaselineInTransaction(
			db: Database,
			input: EvaluationEdit & { caseId: string; answer: BaselineAnswer },
		) {
			const { row } = edit(db, input, "baseline");
			const scenario = row.plan.cases.find(({ id }) => id === input.caseId);
			if (
				!scenario ||
				new Set(input.answer.clueIds).size !== input.answer.clueIds.length ||
				input.answer.clueIds.some(
					(key) => !scenario.clues.some(({ id }) => id === key),
				)
			)
				throw new Error("person_model_evaluation_case_invalid");
			row.baselines[scenario.id] = input.answer;
			if (Object.keys(row.baselines).length === row.plan.cases.length)
				row.state = "review";
			return commit(db, row);
		},
		launchInTransaction(
			db: Database,
			input: EvaluationEdit & {
				version: number;
				changedPairs: string[];
				verifiedHoldout: boolean;
			},
		) {
			const { model, row } = edit(db, input, "review");
			const version = versionById(db, model.id, input.version);
			const pairs = new Set(
				row.plan.cases.flatMap(({ pairId }) => (pairId ? [pairId] : [])),
			);
			if (
				!input.verifiedHoldout ||
				!version?.allowed ||
				version.draft_revision !== row.draftRevision ||
				!readVersion(deps, db, model, version).trees.length ||
				new Set(input.changedPairs).size !== input.changedPairs.length ||
				input.changedPairs.some((id) => !pairs.has(id))
			)
				throw new Error("person_model_evaluation_plan_invalid");
			row.version = version.version;
			row.changedPairs = input.changedPairs;
			row.trials = row.plan.cases
				.flatMap((scenario) =>
					METHODS.map((method) => {
						const id = crypto.randomUUID();
						const replay = createReplay(db, model, version, {
							method,
							evaluationRef: id,
						});
						queueReplayTurn(deps, db, replay, {
							requestId: crypto.randomUUID(),
							expectedTurn: 0,
							text: scenario.scene,
						});
						return {
							id,
							caseId: scenario.id,
							replayId: replay.id,
							method,
							clues: [],
							closed: false,
						};
					}),
				)
				.sort((a, b) => a.id.localeCompare(b.id));
			row.state = "run";
			return commit(db, row);
		},
		clueInTransaction(
			db: Database,
			input: EvaluationEdit & { trialId: string; clueId: string },
		) {
			const { row } = edit(db, input, "run");
			const trial = row.trials.find(({ id }) => id === input.trialId);
			const view = trial && trialView(deps, db, row, trial);
			if (!trial || !view?.awaitingClue)
				throw new Error("person_model_evaluation_case_invalid");
			if (input.clueId) {
				const scenario = row.plan.cases.find(({ id }) => id === trial.caseId);
				const clue = scenario?.clues.find(
					({ id }) => id === input.clueId && !trial.clues.includes(id),
				);
				const replay = replayById(db, trial.replayId);
				if (!clue || !replay)
					throw new Error("person_model_evaluation_case_invalid");
				queueReplayTurn(deps, db, replay, {
					requestId: crypto.randomUUID(),
					expectedTurn: view.revision,
					text: clue.answer,
				});
				trial.clues.push(clue.id);
			} else trial.closed = true;
			return commit(db, row);
		},
		blindInTransaction(db: Database, input: EvaluationEdit) {
			const { row } = edit(db, input, "run");
			const trials = row.trials.map((trial) => trialView(deps, db, row, trial));
			if (
				trials.some(
					(trial) =>
						!trial || trial.state !== "completed" || trial.awaitingClue,
				)
			)
				throw new Error("person_model_evaluation_incomplete");
			row.state = "score";
			return commit(db, row);
		},
		rateInTransaction(
			db: Database,
			input: EvaluationEdit & { trialId: string; rating: EvaluationRating },
		) {
			const { row } = edit(db, input, "score");
			const trial = row.trials.find(({ id }) => id === input.trialId);
			const view = trial && trialView(deps, db, row, trial);
			if (!trial || !view)
				throw new Error("person_model_evaluation_case_invalid");
			if (view.styleRequired !== (input.rating.style !== null))
				throw new Error("person_model_evaluation_style_invalid");
			trial.rating = input.rating;
			if (row.trials.every((entry) => entry.rating)) row.state = "audit";
			return commit(db, row);
		},
		auditInTransaction(
			db: Database,
			input: EvaluationEdit & { trialId: string; grounded: boolean },
		) {
			const { row } = edit(db, input, "audit");
			const trial = row.trials.find(({ id }) => id === input.trialId);
			if (!trial || !trialView(deps, db, row, trial))
				throw new Error("person_model_evaluation_case_invalid");
			trial.grounded = input.grounded;
			if (row.trials.every((entry) => entry.grounded !== undefined))
				row.state = "complete";
			return commit(db, row);
		},
		getInTransaction: (db: Database, modelId: string) =>
			evaluationView(deps, db, modelId),
	};
}
