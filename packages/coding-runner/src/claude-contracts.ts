import { z } from "zod";

const path = z
	.string()
	.startsWith("/")
	.max(2_048)
	.refine((value) => !value.includes("\0"));
export const claudeCheck = z.strictObject({
	executable: path,
	args: z
		.array(
			z
				.string()
				.max(2_048)
				.refine((value) => !value.includes("\0")),
		)
		.max(64),
	cwd: path,
});
export const claudeAuthorization = z
	.strictObject({
		workspaceRef: z.string().min(1).max(160),
		mode: z.enum(["read", "verify", "edit"]),
		targetRevision: z.string().min(1).max(160),
		baselineInputDigest: z
			.string()
			.regex(/^[a-f0-9]{64}$/)
			.optional(),
		deadline: z.number().int().positive(),
		readablePaths: z.array(path).max(128),
		writablePaths: z.array(path).max(128),
		checks: z.array(claudeCheck).max(16),
		worksRuntime: path.optional(),
	})
	.refine(
		({ mode, writablePaths, checks }) =>
			(mode === "edit" || !writablePaths.length) &&
			(mode !== "read" || !checks.length) &&
			(mode !== "verify" || !!checks.length),
	);

const claudeLease = z.strictObject({
	ownerRef: z.string().min(1).max(160),
	executorId: z.string().min(1).max(160),
	epoch: z.string().min(1).max(160),
	slot: z.enum(["read", "edit", "exclusive"]),
});
const claudeDelegatedRun = z.strictObject({
	lease: claudeLease,
	authorization: claudeAuthorization,
});

const projectRunRef = z.strictObject({
	projectId: z.uuid(),
	requestId: z.uuid(),
	versionId: z.uuid(),
	taskId: z.uuid(),
});

export const claudeStart = z.strictObject({
	id: z.uuid(),
	workId: z.uuid(),
	generation: z.number().int().nonnegative(),
	instruction: z.string().min(1).max(8_000),
	priorExecutionId: z.uuid().nullable(),
	deadline: z.number().int().positive(),
	maxTurns: z.number().int().min(1).max(30),
	readOnly: z.boolean(),
	image: z
		.strictObject({
			path,
			digest: z.string().regex(/^[a-f0-9]{64}$/),
			format: z.enum(["png", "jpg", "webp"]),
		})
		.optional(),
	supervised: claudeDelegatedRun.optional(),
	projectRun: projectRunRef.optional(),
});
export const claudeQuestion = z.strictObject({
	id: z.uuid(),
	prompt: z.string().min(1).max(2_000),
	expiresAt: z.number().int(),
	inputSchema: z.record(z.string(), z.unknown()),
	presentation: z.enum(["waiting", "presented"]).optional(),
	kind: z.enum(["question", "permission"]).optional(),
	tool: z.string().max(80).optional(),
	options: z.array(z.string().max(200)).max(16).optional(),
	multiSelect: z.boolean().optional(),
});
export const claudeEventsResponse = z.strictObject({
	events: z.array(
		z.strictObject({
			seq: z.number().int().positive(),
			text: z.string().max(4_000),
		}),
	),
	next: z.number().int().nonnegative(),
});
/** Claude's own words of one execution, each placed after the tool event it followed (`afterSeq`). */
export const claudeNarrationResponse = z.strictObject({
	items: z.array(
		z.strictObject({
			n: z.number().int().positive(),
			afterSeq: z.number().int().nonnegative(),
			text: z.string().max(2_000),
		}),
	),
	next: z.number().int().nonnegative(),
});
export const claudeDaemonConfigSchema = z.strictObject({
	root: path,
	workspace: path,
	engine: z.enum(["claude", "codex"]).optional(),
	executable: path.optional(),
	protectedPaths: z.array(path).max(32).optional(),
	idleMs: z.number().int().positive().max(300_000).optional(),
});
export const claudeEvidence = z.strictObject({
	ref: z.string().max(160),
	kind: z.enum(["read", "edit", "check", "edit_conflict"]),
	executionId: z.uuid(),
	targetRevision: z.string().min(1).max(160),
	inputDigest: z.string().min(1).max(160).optional(),
	fileDigest: z
		.string()
		.regex(/^[a-f0-9]{64}$/)
		.optional(),
	text: z.string().max(1_024),
	path: path.optional(),
	passed: z.boolean().optional(),
	exitCode: z.number().int().min(0).max(255).optional(),
	stderr: z.string().max(1024).optional(),
	check: claudeCheck.optional(),
});
export const claudeSummaryLimit = 4_000;
export const claudeObservation = z.strictObject({
	executionId: z.uuid(),
	seq: z.number().int().nonnegative(),
	state: z.enum([
		"running",
		"waiting",
		"finished",
		"failed",
		"stopped",
		"unknown",
	]),
	question: claudeQuestion.optional(),
	answerReceipt: z
		.strictObject({ operationId: z.uuid(), questionId: z.uuid() })
		.optional(),
	summary: z.string().max(claudeSummaryLimit).optional(),
	resultSubtype: z.string().max(80).optional(),
	errorDetail: z.string().max(2_000).optional(),
	stderrExcerpt: z.string().max(2_048).optional(),
	lastTool: z.string().max(80).optional(),
	eventCount: z.number().int().nonnegative().optional(),
	evidence: z
		.array(
			z.strictObject({ ref: z.string().max(160), text: z.string().max(1_024) }),
		)
		.max(12)
		.optional(),
	turns: z.number().int().nonnegative().optional(),
	canResume: z.boolean().optional(),
	managedExecutionStopped: z.boolean(),
	supervised: claudeDelegatedRun.optional(),
	structuredEvidence: z.array(claudeEvidence).max(192).optional(),
	toolRequests: z
		.array(
			z.strictObject({
				id: z.uuid(),
				tool: z.enum([
					"Read",
					"Glob",
					"Grep",
					"Write",
					"Edit",
					"Bash",
					"AskUserQuestion",
				]),
			}),
		)
		.max(8)
		.optional(),
	blocked: z
		.enum([
			"verification_isolation_unavailable",
			"runner_quarantined",
			"runner_busy",
			"workspace_inputs_changed",
		])
		.optional(),
});
export const claudeRequest = z.discriminatedUnion("operation", [
	z.strictObject({ operation: z.literal("health") }),
	z.strictObject({ operation: z.literal("retire_idle"), instance: z.uuid() }),
	z.strictObject({ operation: z.literal("retire_stale"), instance: z.uuid() }),
	z.strictObject({ operation: z.literal("start"), spec: claudeStart }),
	z.strictObject({ operation: z.literal("inspect"), id: z.uuid() }),
	z.strictObject({
		operation: z.literal("approve_tool"),
		id: z.uuid(),
		requestId: z.uuid(),
		lease: claudeLease,
	}),
	z.strictObject({
		operation: z.literal("present"),
		id: z.uuid(),
		questionId: z.uuid(),
		expiresAt: z.number().int().positive(),
	}),
	z.strictObject({
		operation: z.literal("recover"),
		id: z.uuid(),
		lease: claudeLease,
		proof: z.enum(["process_exit", "host_reboot"]),
	}),
	z.strictObject({
		operation: z.literal("stop"),
		id: z.uuid(),
		operationId: z.uuid(),
		supervised: claudeDelegatedRun.optional(),
		projectRun: projectRunRef.optional(),
		projectLease: claudeLease.optional(),
	}),
	z.strictObject({
		operation: z.literal("reply"),
		id: z.uuid(),
		operationId: z.uuid(),
		questionId: z.uuid(),
		answer: z.string().min(1).max(2_000),
	}),
	z.strictObject({
		operation: z.literal("events"),
		id: z.uuid(),
		after: z.number().int().nonnegative().max(1_000_000),
	}),
	z.strictObject({
		operation: z.literal("narration"),
		id: z.uuid(),
		after: z.number().int().nonnegative().max(1_000_000),
	}),
]);
export type ClaudeStart = z.infer<typeof claudeStart>;
export type ClaudeObservation = z.infer<typeof claudeObservation>;
export type ClaudeRequest = z.infer<typeof claudeRequest>;
export type ClaudeRunAuthorization = z.infer<typeof claudeAuthorization>;
export type ClaudeCheck = z.infer<typeof claudeCheck>;
export type ClaudeEvidence = z.infer<typeof claudeEvidence>;
export type ClaudeLease = z.infer<typeof claudeLease>;
export type ClaudeQuestion = z.infer<typeof claudeQuestion>;
export type ClaudeEventsResponse = z.infer<typeof claudeEventsResponse>;
export type ClaudeNarrationResponse = z.infer<typeof claudeNarrationResponse>;
export type ClaudeDaemonConfig = z.infer<typeof claudeDaemonConfigSchema>;
