import { z } from "zod";
import { kakudoEnvelope } from "./contracts";

export const fermiTool = "kakudo_fermi_estimate";
export const informationValueTool = "kakudo_evaluate_information_value";
export const constraintCheckTool = "kakudo_check_constraints";
export const sloScenariosTool = "kakudo_evaluate_slo_scenarios";
export const workloadEstimateTool = "kakudo_estimate_workload";
export const systemEstimateTool = "kakudo_estimate_system_v2";

export const kakudoOptionalToolVersions = {
	[fermiTool]: "kakudo.mcp.fermi-estimate.v1",
	[informationValueTool]: "kakudo.mcp.information-value.v1",
	[constraintCheckTool]: "kakudo.mcp.constraint-check.v1",
	[sloScenariosTool]: "kakudo.mcp.slo-scenarios.v1",
	[workloadEstimateTool]: "kakudo.mcp.workload-estimate.v1",
	[systemEstimateTool]: "kakudo.mcp.system-estimate.v2",
} as const;

const fermiDistribution = z.object({
	p10: z.number(),
	p50: z.number(),
	p90: z.number(),
	min: z.number(),
	max: z.number(),
});

const fermiData = z.object({
	scope: z.string(),
	unit: z.string(),
	methods: z.array(
		z.object({
			name: z.string(),
			central: z.number(),
			distribution: fermiDistribution,
			sensitivity: z.array(
				z.object({
					id: z.string(),
					label: z.string(),
					atLow: z.number(),
					atHigh: z.number(),
					span: z.number(),
				}),
			),
		}),
	),
	methodComparison: z
		.object({
			ratio: z.number().nullable(),
			delta: z.number(),
			rangesOverlap: z.boolean(),
		})
		.nullable()
		.optional(),
	scenarios: z
		.array(
			z.object({
				id: z.string(),
				label: z.string(),
				methodIndex: z.number(),
				central: z.number(),
				delta: z.number(),
				ratio: z.number().nullable(),
				distribution: fermiDistribution,
			}),
		)
		.default([]),
});

const informationValueData = z.object({
	title: z.string(),
	unit: z.string(),
	baseline: z.object({
		recommendedActionId: z.string(),
		recommendedActionLabel: z.string(),
		expectedCost: z.number(),
		perfectInfoCost: z.number(),
		evpi: z.number(),
	}),
	recommendation: z.object({
		kind: z.enum(["decision", "study", "uncertain"]),
		actionId: z.string().nullable().optional(),
		actionLabel: z.string().nullable().optional(),
		studyId: z.string().nullable().optional(),
		studyTitle: z.string().nullable().optional(),
		expectedTotalCost: z.number(),
		lowerBound: z.number(),
		researchCost: z.number(),
		netBenefitVsNow: z.number(),
		exhaustive: z.boolean(),
	}),
	studies: z.array(
		z.object({
			id: z.string(),
			title: z.string(),
			status: z.enum([
				"ready",
				"late",
				"overBudget",
				"uninformative",
				"overlap",
				"observed",
				"pending",
			]),
			cost: z.number(),
			days: z.number(),
			evsi: z.number().nullable().optional(),
			netBenefit: z.number().nullable().optional(),
		}),
	),
	policyRanking: z.array(
		z.object({
			kind: z.enum(["decision", "study", "uncertain"]),
			id: z.string(),
			label: z.string(),
			expectedTotalCost: z.number(),
			netBenefitVsNow: z.number(),
		}),
	),
});

const constraintCheckData = z.object({
	title: z.string().nullable(),
	costUnit: z.string(),
	diagnosisStatus: z.enum([
		"consistent",
		"conflict",
		"escalation_required",
		"unknown",
	]),
	proof: z.enum(["SAT", "UNSAT", "UNKNOWN"]).nullable(),
	conflictsComplete: z.boolean(),
	conflicts: z.array(z.looseObject({})),
	repair: z.looseObject({}).nullable(),
	alternatives: z.array(z.looseObject({})),
	singleChanges: z.array(z.looseObject({})),
});

const sloScenarioMetrics = z.object({
	arrivalRps: z.number(),
	workers: z.number(),
	serviceMs: z.number(),
	targetMs: z.number(),
	capacityRps: z.number(),
	utilization: z.number(),
	p95Ms: z.number().nullable(),
	sloLimitRps: z.number().nullable(),
	serviceLimitMs: z.number().nullable(),
	status: z.enum(["within", "exceeds", "saturated", "unattainable"]),
	minWorkersForSlo: z.number().nullable().optional(),
});

const sloScenariosData = z.object({
	mode: z.enum(["analytical", "workload_profile"]),
	baseline: sloScenarioMetrics.nullable(),
	scenarios: z.array(
		z.object({
			id: z.string(),
			label: z.string(),
			metrics: sloScenarioMetrics,
			p95DeltaMs: z.number().nullable().optional(),
			sloLimitDeltaRps: z.number().nullable().optional(),
		}),
	),
	serviceRange: z.array(
		z.object({
			id: z.enum(["low", "base", "high"]),
			metrics: sloScenarioMetrics,
		}),
	),
});

const workloadMetricSummary = z.object({
	unit: z.string(),
	mean: z.number().nullable(),
	p50: z.number().nullable(),
	p80: z.number().nullable(),
	p90: z.number().nullable(),
	min: z.number().nullable(),
	max: z.number().nullable(),
});

const workloadEstimateData = z.object({
	name: z.string(),
	source: z.enum(["project_scan", "synthetic"]),
	estimateStatus: z.string(),
	apiCount: z.number(),
	sqlSites: z.number(),
	estimates: z.record(z.string(), workloadMetricSummary.nullable()),
	unverified: z.array(z.string()),
});

const systemEstimateData = z.object({
	projectId: z.string(),
	versionId: z.string(),
	engine: z.string(),
	scenarioId: z.string(),
	start: z.string(),
	validUntil: z.string().nullable(),
	currency: z.literal("JPY"),
	effortUnit: z.literal("人時"),
	durationUnit: z.literal("暦日"),
	cost: z.number(),
	totalCost: z.number().nullable(),
	spent: z.number(),
	hours: z.number(),
	inputTokens: z.number(),
	cachedTokens: z.number(),
	outputTokens: z.number(),
	totalTokens: z.number(),
	aiCost: z.number(),
	agentHours: z.number().nullable(),
	tokenMode: z.enum(["legacy", "base", "detail", "scale"]),
	days: z.number().nullable(),
	finish: z.string().nullable(),
	feasible: z.boolean(),
	acceptance: z.string(),
	reasons: z.array(z.string()),
	requirements: z.array(z.string()),
});

export const fermiResult = kakudoEnvelope(
	kakudoOptionalToolVersions[fermiTool],
	fermiData,
);
export const informationValueResult = kakudoEnvelope(
	kakudoOptionalToolVersions[informationValueTool],
	informationValueData,
);
export const constraintCheckResult = kakudoEnvelope(
	kakudoOptionalToolVersions[constraintCheckTool],
	constraintCheckData,
);
export const sloScenariosResult = kakudoEnvelope(
	kakudoOptionalToolVersions[sloScenariosTool],
	sloScenariosData,
);
export const workloadEstimateResult = kakudoEnvelope(
	kakudoOptionalToolVersions[workloadEstimateTool],
	workloadEstimateData,
);
export const systemEstimateResult = kakudoEnvelope(
	kakudoOptionalToolVersions[systemEstimateTool],
	systemEstimateData,
);

export type FermiResult = z.infer<typeof fermiResult>;
export type InformationValueResult = z.infer<typeof informationValueResult>;
export type ConstraintCheckResult = z.infer<typeof constraintCheckResult>;
export type SloScenariosResult = z.infer<typeof sloScenariosResult>;
export type WorkloadEstimateResult = z.infer<typeof workloadEstimateResult>;
export type SystemEstimateResult = z.infer<typeof systemEstimateResult>;
