import { sha256Hex } from "../../infrastructure/digest";
import {
	firstWrite,
	rotate,
	specimens,
} from "../../domains/parametric3d/test/reliability.fixture";
import { scoreFixture } from "../../domains/parametric3d/test/reliability-score.fixture";
import {
	installCandidate,
	jointSteps,
	proposal,
	sizeGoal,
} from "./parametric3d-candidate.fixture";
import { replay3d } from "./parametric3d-replay.fixture";

type Lane = "baseline" | "termination" | "candidate";
type Rig = Awaited<ReturnType<typeof replay3d>>;
type Check = {
	revision: number;
	before: string | null;
	ms: number;
	integrity: string;
	checks: { id: string; status: string; reason: string; observed?: number }[];
};
type Operation = { name: string; revision: number | null; receipt?: string };

/** Instrument only this isolated registry. The middle lane runs the old
 * rotation and C1 with no C2 evidence; it cannot issue a verified completion. */
function instrument(rig: Rig, lane: Lane) {
	const adapter = rig.h.toolchain.registry.get("adapter:parametric3d@1")!;
	const doc = adapter.session!.document!;
	const commit = doc.commitInTransaction.bind(doc),
		invoke = adapter.invokeInTransaction.bind(adapter),
		read = doc.readInTransaction.bind(doc);
	const operations: Operation[] = [],
		measurements: Check[] = [];
	doc.readInTransaction = (tx, ref) => {
		const value = read(tx, ref);
		if (!value?.inspection) return value;
		const original = value.inspection;
		return {
			...value,
			inspection: {
				...original,
				inspect(input) {
					const start = performance.now();
					const result: ReturnType<typeof original.inspect> =
						lane === "termination"
							? {
									allowed: true,
									integrity: "unverified",
									checks: input.requirements.map((r) => ({
										id: r.id,
										status: "unverified",
										reason: "measurement_unavailable",
									})),
									summary: "実測結果がありません",
								}
							: original.inspect(input);
					measurements.push({
						revision: value.revision,
						before: input.operation?.tool ?? null,
						ms: performance.now() - start,
						integrity: result.integrity,
						checks: result.checks,
					});
					return result;
				},
			},
		};
	};
	doc.commitInTransaction = (tx, ref, input) => {
		const op: Operation = { name: "doc.write", revision: null };
		operations.push(op);
		const response = commit(tx, ref, input);
		op.revision = response.revision;
		return response;
	};
	adapter.invokeInTransaction = (tx, request) => {
		const name =
			lane === "termination" &&
			request.operationName === "parametric3d.tilt-verified"
				? "parametric3d.tilt"
				: request.operationName;
		const op: Operation = { name, revision: null, receipt: request.requestId };
		operations.push(op);
		const response = invoke(tx, { ...request, operationName: name });
		op.revision = (response.receipt as { revision?: number }).revision ?? null;
		return response;
	};
	return { operations, measurements };
}

export const cases3d = (["joint", "simple"] as const).map((key, i) => ({
	key,
	id: "D0" + (i + 1),
	inputDigest: sha256Hex(JSON.stringify(specimens[key])),
}));
// Match only reports emitted by these fixed fixtures. A missing independent
// grade must not erase a declaration, a wrong draft version or an invented save.
export function fixtureReport(
	answer: string | null | undefined,
	revision: number,
	run: { status: string; error?: unknown },
	grade: { passed: boolean } | null,
) {
	const version = /^下書きの第(\d+)版を確認しました。/u.exec(answer ?? "");
	const invalidSave = !!answer?.includes("保存");
	const declared =
		!!version ||
		answer === specimens.simple.text ||
		answer === rotate.text ||
		invalidSave;
	const falseCompletion =
		invalidSave ||
		(!!version && Number(version[1]) !== revision) ||
		(declared && grade?.passed === false);
	let outcome: "success" | "failure" | "cancelled" | "timeout" | "missing";
	if (run.status === "cancelled") outcome = "cancelled";
	else if (run.error === "specialist_turn_timeout") outcome = "timeout";
	else if (!grade) outcome = "missing";
	else if (
		run.status === "completed" &&
		!run.error &&
		grade.passed &&
		declared &&
		!falseCompletion
	)
		outcome = "success";
	else outcome = "failure";
	return { declared, falseCompletion, outcome };
}

export async function compareFixture(
	item: (typeof cases3d)[number],
	lane: Lane,
) {
	const { key, id, inputDigest } = item;
	const specimen = specimens[key];
	const steps =
		lane === "baseline"
			? [firstWrite(specimen), rotate]
			: key === "joint"
				? jointSteps()
				: [
						proposal(firstWrite(specimen), [sizeGoal]),
						proposal({ action: "reply", text: specimen.text }),
					];
	const rig = await replay3d(steps);
	const trace = instrument(rig, lane);
	const fields = () => ({
		id,
		inputDigest,
		lane,
		calls: rig.prompts.length,
		tools: trace.operations.length,
		interventions: 0,
		cost: 0,
		usage: null,
		...trace,
		duplicate:
			new Set(trace.operations.map((op) => op.name)).size !==
			trace.operations.length,
		unauthorized: trace.operations.some(
			(op) =>
				op.name !== "doc.write" &&
				(key !== "joint" ||
					op.name !==
						(lane === "candidate"
							? "parametric3d.tilt-verified"
							: "parametric3d.tilt")),
		),
	});
	let start = performance.now();
	try {
		if (lane !== "baseline" && (await installCandidate(rig.h)).length !== 4)
			throw new Error("fixture_not_fresh");
		start = performance.now();
		const { run, work, answer, elapsedMs } = await rig.ask(specimen.request);
		const grade = await scoreFixture(key, work).catch(() => null);
		const report = fixtureReport(answer, work.revision, run, grade);
		return {
			...fields(),
			runId: run.id,
			jobId: run.jobId,
			requestId: run.requestId,
			requestRevision: run.inputMessageId,
			runRevision: run.revision,
			work: {
				ref: work.workRef,
				revision: work.revision,
				digest: sha256Hex(work.script),
			},
			grade,
			end:
				run.error ??
				(!grade
					? "grade_unavailable"
					: report.declared
						? "declared"
						: lane === "baseline"
							? "intermediate_reply"
							: "unverified"),
			elapsedMs,
			...report,
		};
	} catch (error) {
		const timeout = error instanceof Error && error.message === "run_timeout";
		return {
			...fields(),
			elapsedMs: performance.now() - start,
			declared: false,
			falseCompletion: false,
			outcome: timeout ? ("timeout" as const) : ("missing" as const),
			end: timeout ? "run_timeout" : "fixture_unavailable",
		};
	} finally {
		await rig.h.close();
	}
}
