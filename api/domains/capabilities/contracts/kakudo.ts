import { z } from "zod";

export const kakudoProjectId = z
	.string()
	.regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/);

const shortText = z.string().trim().min(1).max(160);
export const kakudoTestPlanInput = z.strictObject({
	projectId: kakudoProjectId.nullable().optional(),
	baseline: z
		.string()
		.trim()
		.min(1)
		.max(120)
		.refine((value) =>
			[...value].every((character) => character.charCodeAt(0) >= 32),
		)
		.default("HEAD"),
	mode: z
		.enum(["quick", "standard", "optimized", "deep", "full"])
		.default("standard"),
	budgetSeconds: z.number().min(0).max(1e9).nullable().optional(),
});
export const kakudoEffortInput = z.strictObject({
	problem: z.string().trim().min(1).max(1200),
	items: z
		.array(
			z.strictObject({
				label: shortText,
				type: z.enum([
					"feature",
					"change",
					"api",
					"migration",
					"infrastructure",
				]),
				count: z.number().int().min(1).max(100).nullable().optional(),
				complexity: z.enum(["unknown", "standard", "complex"]).optional(),
				complexityDetail: z.string().trim().max(160).optional(),
			}),
		)
		.min(1)
		.max(28),
	teamSize: z.number().int().min(1).max(8),
	startDate: z.iso
		.date()
		.refine((value) => !value.startsWith("0000-"))
		.describe(
			"見積の起算日。依頼に指定がなければ会話の今日の日付をYYYY-MM-DDで渡す。",
		),
	acceptance: z.string().trim().min(1).max(600),
	outside: z.string().trim().max(600).optional(),
	acceptanceCount: z.number().int().min(1).max(400).nullable().optional(),
	dependency: z.enum(["none", "required", "unknown"]).optional(),
	dependencyDetail: z.string().trim().max(160).optional(),
	dependencyWait: z
		.strictObject({
			base: z.number().min(0).max(365),
			low: z.number().min(0).max(365).nullable().optional(),
			high: z.number().min(0).max(365).nullable().optional(),
		})
		.refine(
			({ low, base, high }) =>
				(low == null || low <= base) && (high == null || base <= high),
		)
		.nullable()
		.optional(),
	allowAssumptions: z.boolean().optional(),
});
export const kakudoSloInput = z.strictObject({
	arrivalRps: z.number().min(0).describe("想定ピーク負荷。リクエスト毎秒。"),
	workers: z.number().int().min(1).max(256),
	serviceMs: z
		.number()
		.positive()
		.describe("I/O待ちを含むワーカーの平均占有時間。ミリ秒。"),
	targetMs: z.number().positive().describe("p95の目標値。ミリ秒。"),
});

export type TestPlanInput = z.infer<typeof kakudoTestPlanInput>;
export type EffortInput = z.infer<typeof kakudoEffortInput>;
export type SloInput = z.infer<typeof kakudoSloInput>;
export * from "./kakudo-calc";
