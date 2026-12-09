import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { summarizePersonModelPilot } from "..";

const topics = [
	{ firstTopic: "A", dynamic: "B" },
	{ firstTopic: "B", dynamic: "B" },
	{ firstTopic: "A", dynamic: "A" },
	{ firstTopic: "B", dynamic: "A" },
] as const;
const cases = [
	...Array.from({ length: 6 }, (_, pair) =>
		[0, 1].map((side) => ({
			id: `case-${pair}-${side}`,
			pairId: `pair-${pair}`,
			kind: pair < 3 ? "condition" : "surface",
		})),
	).flat(),
	{ id: "outside", pairId: null, kind: "outside" },
	{ id: "insufficient", pairId: null, kind: "insufficient" },
];
const differingCases = [
	{ caseId: "case-0-0", first: 1, second: 2 },
	{ caseId: "case-0-1", first: 1, second: 2 },
];

function pilotReports() {
	return topics.flatMap(({ firstTopic, dynamic }, index) =>
		["A", "B"].map((topic) => {
			const adaptive = topic === dynamic;
			return {
				studyId: "fixture",
				participant: index + 1,
				topic,
				firstTopic,
				method: adaptive ? "adaptive" : "fixed",
				interview: {
					decisionPoints: adaptive ? 4 : 2,
					spontaneous: 1,
					naturalness: 4,
					ease: 4,
					repeated: 0,
					stopped: false,
				},
				rounds: 10,
				replay: adaptive
					? {
							cases,
							changedPairs: ["pair-0", "pair-1", "pair-2"],
							ratings: cases.flatMap(({ id }) =>
								["tree", "excerpts"].map((method) => ({
									caseId: id,
									method,
									attention: true,
									question: true,
									decision: method === "tree",
									guard: true,
									style: 4,
									grounded: true,
								})),
							),
						}
					: null,
			};
		}),
	);
}

test("pilot aggregation retains stopped interviews and holds judgments with missing replay trials", () => {
	const reports = pilotReports();
	const complete = summarizePersonModelPilot(reports, differingCases);
	expect(Object.values(complete.gates).every((gate) => gate === true)).toBe(
		true,
	);
	expect(complete.pairs).toMatchObject({ tree: 24, excerpts: 0, missing: 0 });
	expect(complete.missingTrials).toBe(0);

	const before = reports[1]!;
	reports[1] = { ...before, replay: null };
	expect(() => summarizePersonModelPilot(reports, differingCases)).toThrow(
		"person_model_invalid_pilot_results",
	);
	reports[1] = {
		...before,
		rounds: 3,
		interview: { ...before.interview, decisionPoints: 1, stopped: true },
		replay: null,
	};
	const interrupted = summarizePersonModelPilot(reports, differingCases);
	expect(Object.values(interrupted.gates).every((gate) => gate === null)).toBe(
		true,
	);
	expect(interrupted.pairs).toMatchObject({
		tree: 18,
		excerpts: 0,
		missing: 6,
	});
	expect(interrupted.missingTrials).toBe(28);
	expect(interrupted.perParticipant[0]).toEqual({
		participant: 1,
		tree: null,
		excerpts: null,
	});
	expect(interrupted.participantRates[0]).toMatchObject({
		participant: 1,
		fixed: 2,
		dynamic: 10 / 3,
	});
});

test("pilot aggregation compares the preselected style scores and checks their coverage", () => {
	const selected = ["case-0-0", "case-0-1"];
	const reports = pilotReports().map((report) => {
		const replay = report.replay;
		return {
			...report,
			replay: replay
				? {
						...replay,
						styleCaseIds: selected,
						ratings: replay.ratings.map((rating) => ({
							...rating,
							style: selected.includes(rating.caseId)
								? rating.method === "tree"
									? 4
									: 3
								: null,
						})),
					}
				: null,
		};
	});
	const result = summarizePersonModelPilot(reports, differingCases);
	expect(result.style).toEqual({ tree: 4, excerpts: 3 });
	expect(result.gates.style).toBe(true);
	const replay = reports.find((report) => report.replay)?.replay;
	assert(replay);
	const unselected = replay.ratings.find(
		({ caseId }) => !selected.includes(caseId),
	);
	const selectedRating = replay.ratings.find(({ caseId }) =>
		selected.includes(caseId),
	);
	assert(unselected && selectedRating);
	unselected.style = 4;
	expect(() => summarizePersonModelPilot(reports, differingCases)).toThrow(
		"person_model_invalid_pilot_results",
	);
	unselected.style = null;
	selectedRating.style = null;
	expect(() => summarizePersonModelPilot(reports, differingCases)).toThrow(
		"person_model_invalid_pilot_results",
	);
});

test("a failed replay preserves interview scores and reports which comparison is missing", () => {
	const reports = pilotReports();
	const complete = reports[1]!;
	const incompleteReplay = { ready: 27, failed: 1 };
	const incomplete = { ...complete, replay: null, incompleteReplay };
	const withReport = (report: typeof incomplete | typeof complete) => [
		reports[0],
		report,
		...reports.slice(2),
	];
	const result = summarizePersonModelPilot(
		withReport(incomplete),
		differingCases,
	);
	expect(result.gates.questionGate).toBe(true);
	expect(result.gates.replay).toBeNull();
	expect(result.pairs.missing).toBe(6);
	expect(result.missingTrials).toBe(28);
	expect(result.incompleteReplay).toEqual([
		{ participant: 1, ...incompleteReplay },
	]);
	for (const invalid of [
		{ ...incomplete, incompleteReplay: { ready: 28, failed: 1 } },
		{ ...complete, incompleteReplay },
	])
		expect(() =>
			summarizePersonModelPilot(withReport(invalid), differingCases),
		).toThrow("person_model_invalid_pilot_results");
});
