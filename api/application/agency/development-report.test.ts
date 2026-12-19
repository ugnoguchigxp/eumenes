import { expect, test } from "bun:test";
import { llmOutputJsonSchema, type LlmPort } from "eumenes-agency";
import { prepareDevelopmentReport } from "./development-report";

test("a required direct check stays open without independent current evidence", async () => {
	const llm: LlmPort = {
		async complete(request) {
			return {
				value: request.schema.parse({
					work: "修正済み",
					requiredChecks: ["境界の試験"],
					checks: [{ scope: "境界の試験", status: "passed" }],
					remaining: [],
					decisions: [],
					review: null,
				}),
				model: "fixture",
				inputTokens: 1,
				outputTokens: 1,
				cacheReadTokens: 0,
				latencyMs: 1,
			};
		},
	};
	const input = { attemptId: "job", report: "担当の報告", files: [] };
	const signal = new AbortController().signal;
	const first = await prepareDevelopmentReport(
		llm,
		"境界の試験も頼む",
		input,
		[],
		signal,
	);
	expect(first.report.checks[0]?.source).toBe("assignee");
	expect(first.report.remaining[0]).toContain("境界の試験");
	const confirmed = await prepareDevelopmentReport(
		llm,
		"境界の試験も頼む",
		{
			...input,
			targetRevision: "v1",
			checks: [{ scope: "境界の試験", evidenceRef: "receipt" }],
		},
		[],
		signal,
	);
	expect(confirmed.report.checks[0]?.source).toBe("observed");
	expect(confirmed.report.remaining).toEqual([]);
});

test("report preparation keeps verification beyond note excerpts and labels evidence", async () => {
	const suffix = JSON.stringify({
		missing: ["画面操作は未実行"],
		observation: "型検査を未実行と報告",
	});
	const report = "動作の説明です。".repeat(100) + suffix;
	const actual = { scope: "型検査", evidenceRef: "check-1" };
	const llm: LlmPort = {
		async complete(request) {
			const schema = llmOutputJsonSchema(request.schema);
			expect(schema.required).toEqual(Object.keys(schema.properties ?? {}));
			const data = JSON.parse(request.prompt);
			expect(data.report).toBe(report);
			expect(data.observedChecks[0].evidenceRefs).toEqual(["check-1"]);
			return {
				value: request.schema.parse({
					work: "画面を追加しました。",
					checks: [
						{ scope: "型検査", status: "not_run" },
						{ scope: "画面操作", status: "not_run" },
					],
					remaining: ["担当の申告と型検査の記録が食い違っています。"],
					requiredChecks: [],
					decisions: [],
					review: null,
				}),
				model: "fixture",
				inputTokens: 1,
				outputTokens: 1,
				cacheReadTokens: 0,
				latencyMs: 1,
			};
		},
	};
	const prepared = await prepareDevelopmentReport(
		llm,
		"画面を追加して",
		{
			attemptId: "run",
			report,
			files: ["view.ts"],
			targetRevision: "v1",
			checks: [actual],
		},
		[],
		new AbortController().signal,
	);
	expect(prepared.report.checks).toEqual([
		{
			scope: "型検査",
			evidenceRefs: ["check-1"],
			status: "passed",
			source: "observed",
		},
		{
			scope: "画面操作",
			evidenceRefs: ["run"],
			status: "not_run",
			source: "assignee",
		},
	]);
	expect(prepared.report.remaining).toContain(
		"担当の申告と型検査の記録が食い違っています。",
	);
	const unknown = await prepareDevelopmentReport(
		llm,
		"画面を追加して",
		{
			attemptId: "run",
			report: "",
			files: [],
		},
		[],
		new AbortController().signal,
	);
	expect(unknown.report.checks[0]).toMatchObject({
		status: "unknown",
		source: "unavailable",
	});
});
