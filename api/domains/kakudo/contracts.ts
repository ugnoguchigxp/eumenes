import { z } from "zod";

import {
	kakudoProjectId as projectId,
	type TestPlanInput,
	type EffortInput,
	type SloInput,
} from "../capabilities";

export const project = z.strictObject({
	id: projectId,
	name: z.string().trim().min(1).max(160),
});
export type Project = z.infer<typeof project>;

export const testPlanTool = "kakudo_test_plan";
export const effortTool = "kakudo_estimate_effort";
export const sloTool = "kakudo_evaluate_slo";
const versions = {
	[testPlanTool]: "kakudo.mcp.test-plan.v1",
	[effortTool]: "kakudo.mcp.effort-estimate.v1",
	[sloTool]: "kakudo.mcp.slo-evaluate.v1",
} as const;
export const kakudoToolVersions = versions;

const quantiles = { p50: z.number().nullable(), p80: z.number().nullable() };
const missingInput = z.object({
	field: z.string(),
	reason: z.string(),
	choices: z.array(
		z.object({
			id: projectId,
			name: z.string().trim().min(1).max(160),
		}),
	),
});
export function kakudoEnvelope<V extends string, D extends z.ZodType>(
	version: V,
	data: D,
) {
	const common = {
		schemaVersion: z.literal(version),
		assumptions: z.array(z.string()),
		missingInputs: z.array(missingInput),
		provenance: z.looseObject({
			kakudoVersion: z.string(),
			inputs: z.record(z.string(), z.unknown()),
		}),
	};
	return z.discriminatedUnion("status", [
		z.object({
			...common,
			status: z.literal("needs_input"),
			data: z.null(),
		}),
		z.object({
			...common,
			status: z.enum(["complete", "conditional", "partial"]),
			data,
		}),
	]);
}

const reportedCommand = z.looseObject({
	command: z.string(),
	args_file: z.string().nullable(),
});
const testPlanData = z.object({
	projectId,
	projectName: z.string(),
	artifactId: z.string().nullable().optional(),
	plannedTime: z
		.object({
			...quantiles,
			withinBudgetProbability: z.number().min(0).max(1).nullable(),
			testsWithHistory: z.number().int().nonnegative(),
			testsWithExplicitDuration: z.number().int().nonnegative(),
			testsWithAssumedDuration: z.number().int().nonnegative(),
		})
		.nullable(),
	plan: z.looseObject({
		git: z.looseObject({
			baseline: z.string().nullable(),
			head: z.string().nullable(),
			status: z.string(),
		}),
		scan: z.looseObject({
			status: z.string(),
			unanalysed: z.array(z.unknown()),
		}),
		selection: z.looseObject({ ordered_tests: z.array(z.string()) }),
		impact: z.looseObject({ expanded_for: z.array(z.string()) }),
		full_runner_scope: z.boolean(),
		execution: z.looseObject({
			commands: z.array(reportedCommand),
			missing_javascript_parser: z.boolean(),
		}),
		unverified_files: z.array(z.string()),
		pytestArgs: z.string().nullable(),
	}),
});
const effortData = z.object({
	wbs: z.array(z.looseObject({ id: z.string() })),
	acceptedPersonDays: z.object(quantiles),
	completionCalendarDays: z.object(quantiles),
	acceptanceRate: z.number().min(0).max(1),
});
const sloData = z.object({
	p95Ms: z.number().nullable(),
	sloLimitRps: z.number().nullable(),
	serviceLimitMs: z.number(),
	status: z.enum(["within", "exceeds", "saturated", "unattainable"]),
});

export const testPlanResult = kakudoEnvelope(
	versions[testPlanTool],
	testPlanData,
);
export const effortResult = kakudoEnvelope(versions[effortTool], effortData);
export const sloResult = kakudoEnvelope(versions[sloTool], sloData);

export type TestPlanResult = z.infer<typeof testPlanResult>;
export type EffortResult = z.infer<typeof effortResult>;
export type SloResult = z.infer<typeof sloResult>;

export type CallOptions = { signal: AbortSignal; timeout: number };
export interface KakudoPort {
	projects: readonly Project[];
	ready(): boolean;
	hasTool?(name: string): boolean;
	testPlan(
		input: TestPlanInput & { scanSeconds: number },
		options: CallOptions,
	): Promise<TestPlanResult>;
	effort(input: EffortInput, options: CallOptions): Promise<EffortResult>;
	slo(input: SloInput, options: CallOptions): Promise<SloResult>;
	fermi?(
		input: Record<string, unknown>,
		options: CallOptions,
	): Promise<import("./calc-contracts").FermiResult>;
	informationValue?(
		input: Record<string, unknown>,
		options: CallOptions,
	): Promise<import("./calc-contracts").InformationValueResult>;
	checkConstraints?(
		input: Record<string, unknown>,
		options: CallOptions,
	): Promise<import("./calc-contracts").ConstraintCheckResult>;
	sloScenarios?(
		input: Record<string, unknown>,
		options: CallOptions,
	): Promise<import("./calc-contracts").SloScenariosResult>;
	workload?(
		input: Record<string, unknown>,
		options: CallOptions,
	): Promise<import("./calc-contracts").WorkloadEstimateResult>;
	systemEstimate?(
		input: Record<string, unknown>,
		options: CallOptions,
	): Promise<import("./calc-contracts").SystemEstimateResult>;
}
