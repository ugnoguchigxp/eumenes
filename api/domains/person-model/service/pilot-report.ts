import { z } from "zod";
import {
	evaluationRating,
	incompleteReplay,
	interviewRating,
	minimumPilotRounds,
	pilotReplayTrialCount,
	styleCaseSelection,
	validStyleCaseIds,
} from "../contracts/evaluation";

const method = z.enum(["tree", "excerpts"]);
const studyReport = z.strictObject({
	studyId: z.string().min(1).max(64),
	participant: z.number().int().min(1).max(4),
	topic: z.enum(["A", "B"]),
	firstTopic: z.enum(["A", "B"]),
	method: z.enum(["fixed", "adaptive"]),
	interview: interviewRating,
	rounds: z.number().int().min(0).max(12),
	incompleteReplay: incompleteReplay.optional(),
	replay: z
		.strictObject({
			cases: z
				.array(
					z.strictObject({
						id: z.string(),
						pairId: z.string().nullable(),
						kind: z.enum(["condition", "surface", "outside", "insufficient"]),
					}),
				)
				.length(14),
			changedPairs: z.array(z.string()).max(6),
			styleCaseIds: styleCaseSelection.optional(),
			ratings: z
				.array(
					evaluationRating.extend({
						caseId: z.string(),
						method,
						grounded: z.boolean(),
					}),
				)
				.length(pilotReplayTrialCount),
		})
		.nullable(),
});
const comparison = z.strictObject({
	caseId: z.string().min(1).max(64),
	first: z.number().int().min(1).max(4),
	second: z.number().int().min(1).max(4),
});
type StudyReport = z.infer<typeof studyReport>;
type Rated = NonNullable<StudyReport["replay"]>["ratings"][number];
const order = ["A", "B", "A", "B"];
const adaptiveTopics = ["B", "B", "A", "A"];
const matches = (rating: Rated) =>
	rating.attention && rating.question && rating.decision;
const styleScores = (ratings: Rated[]) =>
	ratings.flatMap(({ style }) => (style === null ? [] : [style]));
function median(values: number[]) {
	const sorted = [...values].sort((a, b) => a - b);
	return sorted.length
		? (sorted[Math.floor((sorted.length - 1) / 2)]! +
				sorted[Math.floor(sorted.length / 2)]!) /
				2
		: 0;
}
function scorePairs(
	reports: Array<StudyReport & { replay: NonNullable<StudyReport["replay"]> }>,
) {
	return reports.flatMap(({ participant, replay }) => {
		const cases = new Set(replay.cases.map(({ id }) => id));
		const styleCases = replay.styleCaseIds
			? new Set(replay.styleCaseIds)
			: cases;
		const ids = [
			...new Set(
				replay.cases.flatMap(({ pairId }) => (pairId ? [pairId] : [])),
			),
		];
		const scored = new Map(
			replay.ratings.map((rating) => [
				`${rating.method}/${rating.caseId}`,
				rating,
			]),
		);
		const guards = replay.cases.filter(({ pairId }) => pairId === null);
		if (
			cases.size !== 14 ||
			ids.length !== 6 ||
			scored.size !== pilotReplayTrialCount ||
			!guards.some(({ kind }) => kind === "outside") ||
			!guards.some(({ kind }) => kind === "insufficient") ||
			new Set(replay.changedPairs).size !== replay.changedPairs.length ||
			replay.changedPairs.some((pair) => !ids.includes(pair)) ||
			!validStyleCaseIds(cases, replay.styleCaseIds) ||
			replay.ratings.some(
				({ caseId, style }) =>
					!cases.has(caseId) || styleCases.has(caseId) !== (style !== null),
			)
		)
			throw new Error("person_model_invalid_pilot_results");
		return ids.map((pair) => {
			const pairCases = replay.cases.filter(({ pairId }) => pairId === pair);
			if (pairCases.length !== 2)
				throw new Error("person_model_invalid_pilot_results");
			const pass = (methodId: "tree" | "excerpts") =>
				pairCases.every(({ id }) => matches(scored.get(`${methodId}/${id}`)!));
			return {
				participant,
				changed: replay.changedPairs.includes(pair),
				tree: pass("tree"),
				excerpts: pass("excerpts"),
			};
		});
	});
}

/** Compares participant-level measurements from independent stores. Case bodies and baseline answers stay local. */
export function summarizePersonModelPilot(
	raw: unknown,
	differingCases: unknown,
) {
	const parsed = z.array(studyReport).length(8).safeParse(raw);
	const compared = z.array(comparison).safeParse(differingCases);
	if (!parsed.success || !compared.success)
		throw new Error("person_model_invalid_pilot_results");
	const reports = parsed.data;
	if (
		new Set(reports.map(({ studyId }) => studyId)).size !== 1 ||
		new Set(reports.map(({ participant, topic }) => `${participant}/${topic}`))
			.size !== 8 ||
		reports.some(
			(row) =>
				row.firstTopic !== order[row.participant - 1] ||
				(row.method === "adaptive") !==
					(row.topic === adaptiveTopics[row.participant - 1]) ||
				(row.incompleteReplay !== undefined &&
					(row.method !== "adaptive" || row.replay !== null)) ||
				(row.method === "fixed"
					? row.replay !== null
					: row.replay === null &&
						row.incompleteReplay === undefined &&
						!row.interview.stopped &&
						row.rounds >= minimumPilotRounds),
		)
	)
		throw new Error("person_model_invalid_pilot_results");
	const fixed = reports.filter(({ method }) => method === "fixed");
	const adaptive = reports.filter(({ method }) => method === "adaptive");
	const replayed = adaptive.flatMap((row) =>
		row.replay ? [{ ...row, replay: row.replay }] : [],
	);
	const completeReplay = replayed.length === adaptive.length;
	const detection = reports.every(({ rounds }) => rounds >= minimumPilotRounds);
	const people = adaptive.map((dynamic) => {
		const control = fixed.find(
			({ participant }) => participant === dynamic.participant,
		)!;
		const rate = (row: StudyReport) =>
			row.rounds ? (row.interview.decisionPoints * 10) / row.rounds : null;
		const found = rate(dynamic);
		const before = rate(control);
		return {
			participant: dynamic.participant,
			dynamic: found,
			fixed: before,
			improves: found !== null && before !== null && found > before,
		};
	});
	const sum = (rows: StudyReport[]) =>
		rows.reduce((total, row) => total + row.interview.decisionPoints, 0);
	const tolerable = (key: "naturalness" | "ease") =>
		median(adaptive.map(({ interview }) => interview[key])) >=
		median(fixed.map(({ interview }) => interview[key])) - 0.5;
	const questionGate = detection
		? people.filter(({ improves }) => improves).length >= 3 &&
			sum(adaptive) > sum(fixed) &&
			tolerable("naturalness") &&
			tolerable("ease")
		: null;
	const scores = scorePairs(replayed);
	const changed = scores.filter((score) => score.changed);
	const constant = scores.filter((score) => !score.changed);
	const rateGate = (rows: typeof scores) =>
		rows.length < 8
			? null
			: rows.filter(({ tree }) => tree).length / rows.length >= 2 / 3;
	const guards = replayed.flatMap(({ replay }) =>
		replay.cases
			.filter(({ pairId }) => pairId === null)
			.map(({ id }) =>
				replay.ratings.find(
					({ method, caseId }) => method === "tree" && caseId === id,
				)!,
			),
	);
	const allTree = replayed.flatMap(({ replay }) =>
		replay.ratings.filter(({ method }) => method === "tree"),
	);
	const allExcerpts = replayed.flatMap(({ replay }) =>
		replay.ratings.filter(({ method }) => method === "excerpts"),
	);
	const treeStyle = styleScores(allTree);
	const excerptStyle = styleScores(allExcerpts);
	const style = {
		tree: treeStyle.length ? median(treeStyle) : null,
		excerpts: excerptStyle.length ? median(excerptStyle) : null,
	};
	const individualStyle = replayed.every(
		({ replay }) =>
			median(
				styleScores(replay.ratings.filter(({ method }) => method === "tree")),
			) >= 3,
	);
	const seen = new Set<string>();
	let personalMatches = 0;
	for (const sample of compared.data) {
		if (sample.first === sample.second || seen.has(sample.caseId))
			throw new Error("person_model_invalid_pilot_results");
		seen.add(sample.caseId);
		const ratings = [sample.first, sample.second].map((participant) => {
			const replay = replayed.find(
				(row) => row.participant === participant,
			)?.replay;
			if (!replay) return null;
			const rating = replay.ratings.find(
				({ method, caseId }) => method === "tree" && caseId === sample.caseId,
			);
			if (!rating) throw new Error("person_model_invalid_pilot_results");
			return rating;
		});
		if (ratings.every((rating) => rating && matches(rating))) personalMatches++;
	}
	const tree = scores.filter((score) => score.tree).length;
	const excerpts = scores.filter((score) => score.excerpts).length;
	const gates = {
		questionGate,
		replay: completeReplay ? tree >= 16 && tree > excerpts : null,
		changed: completeReplay ? rateGate(changed) : null,
		unchanged: completeReplay ? rateGate(constant) : null,
		individual: completeReplay && seen.size >= 2 ? personalMatches >= 2 : null,
		guards: completeReplay
			? guards.length === 8 && guards.every((rating) => rating.guard)
			: null,
		style: completeReplay
			? individualStyle && style.tree !== null && style.tree >= 4
			: null,
		evidence: completeReplay
			? allTree.every((rating) => rating.grounded)
			: null,
	};
	return {
		gates,
		participantRates: people,
		pairs: {
			tree,
			excerpts,
			treeOnly: scores.filter((row) => row.tree && !row.excerpts).length,
			excerptsOnly: scores.filter((row) => row.excerpts && !row.tree).length,
			changed: changed.length,
			unchanged: constant.length,
			missing: 24 - scores.length,
		},
		missingTrials: (adaptive.length - replayed.length) * pilotReplayTrialCount,
		incompleteReplay: adaptive.flatMap(({ participant, incompleteReplay }) =>
			incompleteReplay ? [{ participant, ...incompleteReplay }] : [],
		),
		perParticipant: adaptive.map(({ participant, replay }) => ({
			participant,
			tree: replay
				? scores.filter((row) => row.participant === participant && row.tree)
						.length
				: null,
			excerpts: replay
				? scores.filter(
						(row) => row.participant === participant && row.excerpts,
					).length
				: null,
		})),
		style,
	};
}
