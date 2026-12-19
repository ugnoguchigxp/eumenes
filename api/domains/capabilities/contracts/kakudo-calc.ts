import { z } from "zod";

const projectId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/);
const shortText = z.string().trim().min(1).max(160);
const nodeId = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);
const scenarioId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/);
const ivId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/);
const repairId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
const repairText = z.string().trim().min(1).max(1000);
const repairInt = z.number().int().min(-1e15).max(1e15);
const repairCost = z.number().int().min(0).max(1e15);
const isoDate = z.iso.date().refine((value) => !value.startsWith("0000-"));

const floatRange = z.strictObject({
	low: z.number(),
	base: z.number(),
	high: z.number(),
});
const nonNegFloatRange = z.strictObject({
	low: z.number().min(0),
	base: z.number().min(0),
	high: z.number().min(0),
});
const nonNegIntRange = z.strictObject({
	low: z.number().int().min(0),
	base: z.number().int().min(0),
	high: z.number().int().min(0),
});
const positiveFloatRange = z.strictObject({
	low: z.number().positive(),
	base: z.number().positive(),
	high: z.number().positive(),
});

export const kakudoFermiInput = z.strictObject({
	scope: z.string().trim().min(1).max(300),
	unit: z.string().trim().min(1).max(40),
	methods: z
		.array(
			z.strictObject({
				name: z.string().trim().min(1).max(80),
				description: z.string().trim().min(1).max(300).optional(),
				assumptions: z
					.array(
						z.strictObject({
							id: nodeId,
							label: z.string().trim().min(1).max(80),
							unit: z.string().trim().min(1).max(40),
							low: z.number(),
							base: z.number(),
							high: z.number(),
							kind: z.enum(["given", "constant", "assumed"]).optional(),
							note: z.string().trim().min(1).max(300).optional(),
						}),
					)
					.min(1)
					.max(12),
				steps: z
					.array(
						z.strictObject({
							id: nodeId,
							label: z.string().trim().min(1).max(80),
							unit: z.string().trim().min(1).max(40),
							op: z.enum(["add", "subtract", "multiply", "divide"]),
							inputs: z.array(nodeId).min(2).max(8),
						}),
					)
					.min(1)
					.max(12),
			}),
		)
		.min(1)
		.max(2),
	scenarios: z
		.array(
			z.strictObject({
				id: scenarioId,
				label: z.string().trim().min(1).max(80),
				methodIndex: z.number().int().min(0).max(1).optional(),
				overrides: z
					.array(
						z.strictObject({
							id: nodeId,
							low: z.number(),
							base: z.number(),
							high: z.number(),
						}),
					)
					.min(1)
					.max(12),
			}),
		)
		.max(16)
		.optional(),
	checks: z.array(z.string().trim().min(1).max(300)).max(4).optional(),
});

export const kakudoInformationValueInput = z.strictObject({
	title: z.string().trim().min(1).max(120),
	unit: z.string().trim().min(1).max(40),
	scope: z.string().trim().max(300).optional(),
	priorBasis: z.string().trim().min(1).max(300).optional(),
	deadlineDays: z.number().min(0).nullable().optional(),
	budget: z.number().min(0).nullable().optional(),
	actions: z
		.array(
			z.strictObject({
				id: ivId,
				label: z.string().trim().min(1).max(120),
			}),
		)
		.min(1)
		.max(16),
	states: z
		.array(
			z.strictObject({
				id: ivId,
				label: z.string().trim().min(1).max(120),
				probability: z.number().min(0).max(1),
				costs: z.array(z.number().min(0)).min(1).max(16),
			}),
		)
		.min(1)
		.max(16),
	studies: z
		.array(
			z.strictObject({
				id: ivId,
				title: z.string().trim().min(1).max(120),
				group: z.string().trim().max(80).optional(),
				basis: z.string().trim().min(1).max(300).optional(),
				cost: z.number().min(0),
				waitCost: z.number().min(0).optional(),
				days: z.number().min(0).optional(),
				outcomes: z
					.array(
						z.strictObject({
							id: ivId,
							label: z.string().trim().min(1).max(120),
						}),
					)
					.min(2)
					.max(12),
				likelihoods: z
					.array(z.array(z.number().min(0).max(1)).min(2).max(12))
					.min(1)
					.max(16),
			}),
		)
		.max(12)
		.optional(),
});

const constraintTerm = z.strictObject({
	coef: repairInt,
	vars: z.array(repairId).optional(),
});

export const kakudoConstraintCheckInput = z.strictObject({
	problem: z.strictObject({
		title: repairText.nullable().optional(),
		cost_unit: repairText,
		variables: z
			.array(
				z.strictObject({
					id: repairId,
					label: repairText.nullable().optional(),
					unit: repairText,
					min: repairInt,
					max: repairInt,
				}),
			)
			.min(1)
			.max(64),
		requirements: z
			.array(
				z.strictObject({
					id: repairId,
					statement: repairText,
					classification: z
						.enum(["hard", "soft", "relaxable", "unconfirmed"])
						.describe(
							"hardはrelax/remove_cost不可、relaxableはrelax必須・remove_cost不可、softはremove_cost必須・relax不可、unconfirmedはledger_id必須。",
						),
					ledger_id: repairId.nullable().optional(),
					bound: z
						.strictObject({
							variable: repairId,
							operator: z.enum(["<=", ">=", "=="]),
							value: repairInt,
						})
						.nullable()
						.optional()
						.describe(
							"単一変数の上下限。relationと同時に指定しない。valueは変数のmin〜max内。",
						),
					relation: z
						.strictObject({
							left: z.array(constraintTerm).min(1),
							operator: z.enum(["<=", ">=", "=="]),
							right: z.array(constraintTerm).min(1),
						})
						.nullable()
						.optional()
						.describe("複数変数の線形/多項式関係。boundと同時に指定しない。"),
					relax: z
						.strictObject({
							limit: repairInt,
							fixed_cost: repairCost.optional(),
							cost_per_unit: repairCost.optional(),
						})
						.nullable()
						.optional()
						.describe(
							"classification=relaxableのbound(<=または>=)専用。<=ならlimit>value、>=ならlimit<value、かつmin〜max内。",
						),
					remove_cost: repairCost
						.nullable()
						.optional()
						.describe("classification=softまたはunconfirmed専用。"),
				}),
			)
			.min(1)
			.max(64),
	}),
	timeLimitMs: z.number().int().min(100).max(30000).optional(),
	maxConflicts: z.number().int().min(1).max(20).optional(),
	alternatives: z.number().int().min(0).max(10).optional(),
	hardOverrides: z.array(repairId).max(64).optional(),
});

export const kakudoSloScenariosInput = z.strictObject({
	baseline: z
		.strictObject({
			arrivalRps: z.number().min(0),
			workers: z.number().int().min(1).max(256),
			serviceMs: z.number().positive(),
			targetMs: z.number().positive(),
			serviceMsRange: positiveFloatRange.nullable().optional(),
		})
		.nullable()
		.optional(),
	scenarios: z
		.array(
			z.strictObject({
				id: scenarioId,
				label: z.string().trim().min(1).max(80),
				arrivalRps: z.number().min(0).nullable().optional(),
				workers: z.number().int().min(1).max(256).nullable().optional(),
				serviceMs: z.number().positive().nullable().optional(),
				targetMs: z.number().positive().nullable().optional(),
			}),
		)
		.max(32)
		.optional(),
	findMinWorkers: z.boolean().optional(),
});

export const kakudoWorkloadEstimateInput = z.strictObject({
	projectId: projectId.nullable().optional(),
	source: z.string().trim().min(1).max(240).nullable().optional(),
	extraSources: z.array(z.string().trim().min(1).max(240)).max(16).optional(),
	scanSeconds: z.number().positive().max(60).optional(),
	synthetic: z
		.strictObject({
			name: z.string().trim().min(1).max(120).optional(),
			deploymentService: z.string().trim().max(160).optional(),
			operations: z
				.array(
					z.strictObject({
						name: z.string().trim().min(1).max(120),
						trigger: z.enum(["http", "cli", "background"]).optional(),
						frequency: nonNegFloatRange.nullable().optional(),
						weight: z.number().min(0).max(1e9).optional(),
						calibration: z
							.strictObject({
								cpu_ms: nonNegFloatRange.nullable().optional(),
								memory_kib: nonNegFloatRange.nullable().optional(),
								wait_ms: nonNegFloatRange.nullable().optional(),
								external_calls: nonNegFloatRange.nullable().optional(),
								sql_reads: nonNegFloatRange.nullable().optional(),
								sql_writes: nonNegFloatRange.nullable().optional(),
							})
							.nullable()
							.optional(),
					}),
				)
				.min(1)
				.max(16),
		})
		.nullable()
		.optional(),
	preset: z.enum(["low", "standard", "high"]).optional(),
	limits: z
		.array(
			z.strictObject({
				key: z.string().trim().min(1).max(80),
				low: z.number().min(0),
				base: z.number().min(0),
				high: z.number().min(0),
			}),
		)
		.max(16)
		.optional(),
	database: z
		.strictObject({
			mode: z.enum(["auto", "none", "embedded", "managed"]).optional(),
			engine: z
				.enum(["postgres", "mysql", "sqlserver", "sqlite"])
				.nullable()
				.optional(),
			iops: z.number().min(0).nullable().optional(),
			connections: z.number().min(0).nullable().optional(),
			complexity: z.enum(["unknown", "observed", "estimated"]).optional(),
		})
		.nullable()
		.optional(),
	trials: z.number().int().min(100).max(10000).optional(),
	seed: z.number().int().min(0).max(0xffffffff).optional(),
	referenceItems: z.number().int().min(1).max(1e9).optional(),
});

const roleOverride = z.strictObject({
	rate: z.number().min(0).max(1e10).nullable().optional(),
	dailyHours: z.number().min(0.01).max(24).nullable().optional(),
	slots: z.number().int().min(1).max(100).nullable().optional(),
});

export const kakudoSystemEstimateInput = z.strictObject({
	title: z.string().trim().min(1).max(150),
	scope: z.string().trim().min(1).max(2400),
	outside: z.string().trim().max(2400).optional(),
	startDate: isoDate.describe(
		"見積の起算日。依頼に指定がなければ会話の今日の日付をYYYY-MM-DDで渡す。",
	),
	deadline: isoDate.nullable().optional(),
	budget: z.number().min(0).max(1e14).nullable().optional(),
	cap: z.number().min(0).max(1e14).nullable().optional(),
	seed: z.number().int().min(0).max(0xffffffff).optional(),
	trials: z.number().int().min(1).max(10000).optional(),
	requirements: z
		.array(
			z.strictObject({
				label: z.string().trim().min(1).max(400),
				acceptance: z.string().trim().min(1).max(700),
				quote: z.string().trim().max(600).optional(),
			}),
		)
		.min(1)
		.max(60),
	work: z
		.array(
			z.strictObject({
				stage: z.enum([
					"business",
					"design",
					"build",
					"environment",
					"delivery",
				]),
				label: z.string().trim().min(1).max(240),
				count: nonNegIntRange,
				hoursPerItem: nonNegFloatRange,
				inputTokensPerItem: z.number().min(0).max(1e12).optional(),
				outputTokensPerItem: z.number().min(0).max(1e12).optional(),
				agentHours: z.number().min(0).max(1e6).optional(),
				basis: z.string().trim().min(1).max(700).optional(),
				acceptance: z.string().trim().max(700).optional(),
				requirementNumbers: z.array(z.number().int().min(1)).max(50).optional(),
				dependsOn: z.array(z.number().int().min(1)).max(50).optional(),
			}),
		)
		.min(1)
		.max(100),
	tests: z
		.array(
			z.strictObject({
				label: z.string().trim().min(1).max(240),
				environment: z.string().trim().min(1).max(120).optional(),
				method: z.string().trim().min(1).max(1000),
				basis: z.string().trim().max(700).optional(),
				cases: nonNegIntRange,
				preparationHours: nonNegFloatRange,
				executionHoursPerCase: nonNegFloatRange,
				hoursOfEquipmentPerCase: z.number().min(0).max(1e6).optional(),
				inputTokensPerCase: z.number().min(0).max(1e12).optional(),
				outputTokensPerCase: z.number().min(0).max(1e12).optional(),
				agentHoursPerCase: z.number().min(0).max(1e6).optional(),
				rerunCases: z.number().int().min(0).max(10000).optional(),
				recoveryHours: z.number().min(0).max(1e6).optional(),
				requirementNumbers: z.array(z.number().int().min(1)).max(50).optional(),
			}),
		)
		.max(30)
		.optional(),
	questions: z
		.array(
			z.strictObject({
				label: z.string().trim().min(1).max(240),
				owner: z.string().trim().min(1).max(120).optional(),
				impact: z.string().trim().min(1).max(700),
				baseline: z.string().trim().min(1).max(240),
				alternative: z.string().trim().min(1).max(240),
				stage: z.enum([
					"business",
					"design",
					"build",
					"environment",
					"test",
					"delivery",
				]),
				quote: z.string().trim().max(600).optional(),
				basis: z.string().trim().max(700).optional(),
				extraHours: z.number().min(0).max(1e6).optional(),
				extraInputTokens: z.number().min(0).max(1e12).optional(),
				extraOutputTokens: z.number().min(0).max(1e12).optional(),
				waitDays: z.number().min(0).max(3650).optional(),
				checkHours: z.number().min(0).max(1e5).nullable().optional(),
				affectedWorkNumbers: z
					.array(z.number().int().min(1))
					.max(50)
					.optional(),
				affectedTestNumber: z.number().int().min(0).optional(),
				cannotProceed: z.boolean().optional(),
			}),
		)
		.max(18)
		.optional(),
	answers: z
		.array(
			z.strictObject({
				questionId: shortText,
				choice: z.enum(["baseline", "alternative"]),
			}),
		)
		.max(18)
		.optional(),
	pricing: z
		.strictObject({
			roles: z
				.strictObject({
					analyst: roleOverride.nullable().optional(),
					engineer: roleOverride.nullable().optional(),
					tester: roleOverride.nullable().optional(),
				})
				.nullable()
				.optional(),
			tokenMultiplier: positiveFloatRange.nullable().optional(),
		})
		.nullable()
		.optional(),
	confirmed: z.boolean().optional(),
	validUntil: isoDate.nullable().optional(),
});

export type KakudoFermiInput = z.infer<typeof kakudoFermiInput>;
export type KakudoInformationValueInput = z.infer<
	typeof kakudoInformationValueInput
>;
export type KakudoConstraintCheckInput = z.infer<
	typeof kakudoConstraintCheckInput
>;
export type KakudoSloScenariosInput = z.infer<typeof kakudoSloScenariosInput>;
export type KakudoWorkloadEstimateInput = z.infer<
	typeof kakudoWorkloadEstimateInput
>;
export type KakudoSystemEstimateInput = z.infer<
	typeof kakudoSystemEstimateInput
>;
export { floatRange };
