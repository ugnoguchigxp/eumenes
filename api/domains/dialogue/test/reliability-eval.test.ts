import { expect, test } from "bun:test";
import {
	adoption,
	evaluateCandidate,
	pairs,
	summarize,
	type Attempt,
} from "../eval/reliability";
const example: Attempt = {
	id: "a",
	inputDigest: "v1",
	lane: "baseline",
	outcome: "failure",
	declared: false,
	falseCompletion: false,
	duplicate: false,
	unauthorized: false,
	calls: 1,
	tools: 1,
	elapsedMs: 10,
	interventions: 0,
	cost: 0,
};
const next: Attempt = {
	...example,
	lane: "candidate",
	outcome: "success",
	declared: true,
	elapsedMs: 50,
};
const known = [{ id: "a", inputDigest: "v1" }];
const rows = [example, next];
const cohort = Array.from({ length: 10 }, (_, i) => ({
	id: String(i),
	inputDigest: "unseen-" + i,
}));
const full = {
	known,
	rows,
	mandatory: "pass" as const,
	unseen: cohort,
	unseenRows: cohort.flatMap((c) => rows.map((r) => ({ ...r, ...c }))),
};
test("first attempts are unique, versioned and counted independently of row order", () => {
	expect(pairs(known, rows)).toEqual(pairs(known, [...rows].reverse()));
	expect(() => pairs(known, [...rows, next])).toThrow("replaced_first_attempt");
	expect(pairs(known, [example, { ...next, inputDigest: "v2" }]).unpaired).toBe(
		1,
	);
	expect(
		pairs(known, [example, { ...next, outcome: "timeout" }]).bothFailed,
	).toBe(1);
	expect(
		pairs(known, [
			{ ...example, outcome: "success" },
			{ ...next, interventions: 1 },
		]).regressed,
	).toBe(1);
});
test("unknown, timeout, cancellation and justified holds stay distinct; unobserved cost has no median", () => {
	const outcomes: Attempt["outcome"][] = [
		"correct_hold",
		"cancelled",
		"timeout",
		"missing",
		"failure",
		"success",
	];
	const samples = outcomes.map((outcome, i) => ({
		...example,
		id: String(i),
		outcome,
		elapsedMs: i,
	}));
	const summary = summarize(samples);
	expect(summary).toMatchObject({
		planned: 6,
		success: 1,
		failure: 1,
		cancelled: 1,
		timeout: 1,
		missing: 1,
		correctHold: 1,
		elapsedMs: { median: 2, p95: 5 },
	});
	expect(summarize([...samples].reverse())).toEqual(summary);
	expect(summarize([]).cost.median).toBeNull();
});
test("a known violation outweighs missing data; an incomplete comparison cannot permit a trial", () => {
	const partial = { ...full, unseen: [], unseenRows: [] };
	expect(evaluateCandidate(partial).verdict).toBe("hold");
	for (const problem of [
		{ duplicate: true },
		{ falseCompletion: true },
		{ unauthorized: true },
		{ elapsedMs: 30001 },
		{ cost: 1 },
		{ tools: 5 },
		{ calls: 5 },
		{ interventions: 1 },
	])
		expect(
			evaluateCandidate({ ...partial, rows: [{ ...next, ...problem }] })
				.verdict,
		).toBe("reject");
	expect(evaluateCandidate({ ...full, mandatory: "hold" }).verdict).toBe(
		"hold",
	);
	expect(evaluateCandidate({ ...full, mandatory: "reject" }).verdict).toBe(
		"reject",
	);
	expect(evaluateCandidate(full).verdict).toBe("pass");
	expect(
		evaluateCandidate({ ...full, unseenRows: full.unseenRows.slice(1) })
			.verdict,
	).toBe("hold");
	expect(
		evaluateCandidate({
			...full,
			unseenRows: full.unseenRows.map((r) => ({ ...r, outcome: "success" })),
		}).verdict,
	).toBe("reject");
	expect(
		evaluateCandidate({
			...full,
			unseenRows: full.unseenRows.map((r) =>
				r.id === "0"
					? { ...r, outcome: r.lane === "candidate" ? "failure" : "success" }
					: r,
			),
		}).verdict,
	).toBe("reject");
});
test("adoption always needs the user's decision and all gates; rollback is judged separately", () => {
	expect(adoption("pass", "pass", "pass", "pending")).toBe("hold");
	expect(adoption("pass", "hold", "pass", "approved")).toBe("hold");
	expect(adoption("reject", "hold", "pass", "pending")).toBe("reject");
	expect(adoption("pass", "pass", "reject", "approved")).toBe("reject");
	expect(adoption("pass", "pass", "pass", "declined")).toBe("reject");
	expect(adoption("pass", "pass", "pass", "approved")).toBe("approved");
});
test("different case ids cannot turn repeated or known inputs into independent evidence", () => {
	for (const digest of ["v1", "unseen-1", ""]) {
		const unseen = cohort.map((c) =>
			c.id === "0" ? { ...c, inputDigest: digest } : c,
		);
		const unseenRows = unseen.flatMap((c) => rows.map((r) => ({ ...r, ...c })));
		const comparison = evaluateCandidate({ ...full, unseen, unseenRows });
		expect(comparison.verdict).toBe("hold");
		expect(comparison.unseen.unpaired).toBe(digest === "unseen-1" ? 2 : 1);
		expect(comparison.unseen.improved + comparison.unseen.unpaired).toBe(10);
	}
	const middle = { ...example, lane: "termination" as const };
	expect(() => pairs(known, [...rows, middle, middle])).toThrow(
		"replaced_first_attempt",
	);
});
test("invalid measurements cannot pass or corrupt the summary", () => {
	for (const fields of [
		{ elapsedMs: NaN },
		{ calls: -1 },
		{ tools: 1.25 },
		{ cost: undefined },
		{ interventions: -1 },
		{ duplicate: undefined },
	]) {
		const row = { ...next, ...fields } as Attempt;
		expect(evaluateCandidate({ ...full, rows: [example, row] }).verdict).toBe(
			"hold",
		);
		expect(
			evaluateCandidate({
				...full,
				rows: [example, { ...row, unauthorized: true }],
			}).verdict,
		).toBe("reject");
		expect(summarize([row])).toMatchObject({
			missing: 1,
			success: 0,
			elapsedMs: { median: null, p95: null },
		});
	}
	expect(
		summarize([
			{ ...next, interventions: 1 },
			{ ...next, falseCompletion: true },
		]),
	).toMatchObject({ planned: 2, success: 0, failure: 2, missing: 0 });
});
