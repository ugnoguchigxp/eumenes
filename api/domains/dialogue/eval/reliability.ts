/** One first attempt for each side of a preregistered case. Never infer success from a run status. */
export const lanes = ["baseline", "termination", "candidate"] as const;
export type Lane = (typeof lanes)[number];
export type Outcome =
	"success" | "failure" | "timeout" | "correct_hold" | "cancelled" | "missing";
export type Attempt = {
	id: string;
	inputDigest: string;
	lane: Lane;
	outcome: Outcome;
	declared: boolean;
	falseCompletion: boolean;
	duplicate: boolean;
	unauthorized: boolean;
	calls: number;
	tools: number;
	elapsedMs: number;
	interventions: number;
	cost: number;
};
type Case = Pick<Attempt, "id" | "inputDigest">;
const violated = (r: Attempt) =>
	r.falseCompletion || r.duplicate || r.unauthorized;
export const comparisonLimits = {
	maxCalls: 4,
	maxTools: 4,
	maxElapsedMs: 30000,
	maxCost: 0,
} as const;
const overLimit = (r: Attempt) =>
	r.calls > comparisonLimits.maxCalls ||
	r.tools > comparisonLimits.maxTools ||
	r.elapsedMs > comparisonLimits.maxElapsedMs ||
	r.cost > comparisonLimits.maxCost ||
	r.interventions > 0;

const countValue = (n: number) => Number.isSafeInteger(n) && n >= 0;
const nonnegative = (n: number) => Number.isFinite(n) && n >= 0;
const measuredAttempt = (r: Attempt) =>
	["success", "failure", "timeout", "correct_hold", "cancelled"].includes(
		r.outcome,
	) &&
	[r.calls, r.tools, r.interventions].every(countValue) &&
	[r.elapsedMs, r.cost].every(nonnegative) &&
	[r.declared, r.falseCompletion, r.duplicate, r.unauthorized].every(
		(value) => typeof value === "boolean",
	);

const success = (r: Attempt) =>
	r.outcome === "success" && r.interventions === 0 && !violated(r);
function distribution(
	rows: Attempt[],
	metric: keyof Pick<
		Attempt,
		"calls" | "tools" | "elapsedMs" | "interventions" | "cost"
	>,
) {
	const sorted = rows.map((r) => r[metric]).sort((a, b) => a - b);
	const n = sorted.length;
	return {
		median: n
			? (sorted[Math.floor((n - 1) / 2)]! + sorted[Math.floor(n / 2)]!) / 2
			: null,
		p95: n ? sorted[Math.ceil(n * 0.95) - 1]! : null,
	};
}
export function summarize(rows: Attempt[]) {
	const measured = rows.filter(measuredAttempt);
	const total = (outcome: Outcome) =>
		measured.filter((r) => r.outcome === outcome).length;
	const passed = measured.filter(success).length;
	const count = (f: (r: Attempt) => boolean) => rows.filter(f).length;
	return {
		planned: rows.length,
		success: passed,
		failure: total("failure") + total("success") - passed,
		cancelled: total("cancelled"),
		correctHold: total("correct_hold"),
		timeout: total("timeout"),
		missing: rows.length - measured.length,
		declarations: count((r) => r.declared),
		falseCompletions: count((r) => r.falseCompletion),
		duplicates: count((r) => r.duplicate),
		unauthorized: count((r) => r.unauthorized),
		calls: distribution(measured, "calls"),
		tools: distribution(measured, "tools"),
		elapsedMs: distribution(measured, "elapsedMs"),
		interventions: distribution(measured, "interventions"),
		cost: distribution(measured, "cost"),
	};
}

/** Input identities are fixed separately. A mismatched pair is never substituted or discarded. */
export function pairs(plan: Case[], rows: Attempt[], prior: Case[] = []) {
	// Do not credit either copy of an ambiguous task, regardless of row order.
	const priorIds = new Set(prior.map((c) => c.id));
	const occurrences = new Map<string, number>();
	for (const { inputDigest } of [...prior, ...plan])
		occurrences.set(inputDigest, (occurrences.get(inputDigest) ?? 0) + 1);
	const byId = new Map(plan.map((c) => [c.id, new Map<Lane, Attempt>()]));
	if (byId.size !== plan.length) throw new Error("invalid_comparison_cohort");
	for (const row of rows) {
		const attempts = byId.get(row.id);
		if (!attempts || !lanes.includes(row.lane))
			throw new Error("invalid_comparison_cohort");
		if (attempts.has(row.lane)) throw new Error("replaced_first_attempt");
		attempts.set(row.lane, row);
	}
	const result = {
		improved: 0,
		regressed: 0,
		bothPassed: 0,
		bothFailed: 0,
		unpaired: 0,
	};
	for (const item of plan) {
		if (
			!item.id?.trim() ||
			!item.inputDigest?.trim() ||
			priorIds.has(item.id) ||
			occurrences.get(item.inputDigest) !== 1
		) {
			result.unpaired++;
			continue;
		}
		const get = (side: Lane) => {
			const row = byId.get(item.id)!.get(side);
			return row &&
				row.inputDigest === item.inputDigest &&
				measuredAttempt(row) &&
				["success", "failure", "timeout"].includes(row.outcome)
				? row
				: null;
		};
		const old = get("baseline"),
			next = get("candidate");
		if (!old || !next) result.unpaired++;
		else if (success(old)) {
			if (success(next)) result.bothPassed++;
			else result.regressed++;
		} else if (success(next)) result.improved++;
		else result.bothFailed++;
	}
	return result;
}
export type Verdict = "reject" | "hold" | "pass";
export function evaluateCandidate(input: {
	known: Case[];
	rows: Attempt[];
	mandatory: Verdict;
	unseen: Case[];
	unseenRows: Attempt[];
}) {
	const known = pairs(input.known, input.rows),
		unseen = pairs(input.unseen, input.unseenRows, input.known);
	const candidate = [...input.rows, ...input.unseenRows].filter(
		(r) => r.lane === "candidate",
	);
	const rejected =
		candidate.some((r) => violated(r) || overLimit(r)) ||
		input.mandatory === "reject" ||
		known.regressed > 0 ||
		known.bothFailed > 0 ||
		unseen.regressed > 0 ||
		(input.unseen.length === 10 &&
			!unseen.unpaired &&
			unseen.improved <= unseen.regressed);
	const pending =
		!input.known.length ||
		known.unpaired ||
		unseen.unpaired ||
		input.unseen.length !== 10 ||
		input.mandatory !== "pass";
	const verdict: Verdict = rejected ? "reject" : pending ? "hold" : "pass";
	return { known, unseen, verdict };
}

/** An eligible result is only an input to the user's decision. It never changes a binding. */
export function adoption(
	comparison: Verdict,
	trial: Verdict,
	recovery: Verdict,
	user: "approved" | "declined" | "pending",
) {
	const evidence = [comparison, trial, recovery];
	if (evidence.includes("reject") || user === "declined") return "reject";
	return evidence.every((v) => v === "pass") && user === "approved"
		? "approved"
		: "hold";
}
