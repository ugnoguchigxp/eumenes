import { z } from "zod";

export const conversationId = z.string().min(1).max(120);
export const intakeInput = z.strictObject({
	requestId: z.uuid(),
	conversationId,
	text: z.string().trim().min(1).max(4000),
	projectId: z.uuid().optional(),
	folderId: z.uuid().optional(),
	replyTo: z
		.strictObject({
			requestId: z.uuid(),
			contactGeneration: z.number().int().nonnegative(),
		})
		.optional(),
});
export const folderRegistration = z.strictObject({
	root: z.string().trim().min(1).max(4096),
	name: z.string().trim().min(1).max(120).optional(),
});
export const projectFolder = z.object({
	id: z.uuid(),
	name: z.string(),
	root: z.string(),
	available: z.boolean(),
});
export const projectFolderLink = z.object({
	projectId: z.uuid(),
	folderId: z.uuid(),
	isDefault: z.boolean(),
});
export type IntakeInput = z.infer<typeof intakeInput>;
export type Route = "pending" | "general" | "project";
export type ProjectMessage = {
	id: string;
	projectId: string;
	requestId: string;
	conversationId: string;
	role: "user" | "assistant";
	text: string;
	createdAt: string;
};
export type ProjectSummary = {
	id: string;
	title: string;
	purpose: string;
	updatedAt: string;
};
export type ProjectRequest = {
	id: string;
	projectId: string;
	inputId: string;
	conversationId: string;
	contactGeneration: number;
	presentationId: string | null;
	versionId: string | null;
	previousId: string | null;
};

const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/);
const text = z.string().trim().min(1).max(4000);
const paths = z.array(z.string().trim().min(1).max(300)).max(100);
export const projectPlan = z.strictObject({
	sourceCommit: z
		.string()
		.regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
		.optional(),
	sourceDirectory: z
		.string()
		.regex(/^[a-f0-9]{64}$/)
		.optional(),
	design: text,
	plan: text,
	conditions: z
		.array(z.strictObject({ id: key, text }))
		.min(1)
		.max(50),
	questionAnswers: z
		.array(
			z.strictObject({
				taskId: key,
				conditionId: key,
				prompt: z.string().min(1).max(2000),
				options: z.array(z.string().min(1).max(200)).min(1).max(16),
				value: z.string().min(1).max(200),
			}),
		)
		.max(30)
		.optional(),
	tasks: z
		.array(
			z.strictObject({
				id: key,
				label: z.string().trim().min(1).max(200),
				assignee: z.enum(["claude-code", "codex-cli"]),
				workspaceRef: z.string().trim().min(1).max(120),
				mode: z.enum(["read", "edit", "verify"]),
				after: z.array(key).max(50),
				conditions: z.array(key).min(1).max(50),
				readablePaths: paths,
				writablePaths: paths,
				checks: z
					.array(z.array(z.string().min(1).max(300)).min(1).max(16))
					.max(8)
					.optional(),
			}),
		)
		.min(1)
		.max(50),
	delegations: z
		.array(
			z.strictObject({
				id: key,
				description: text,
				tasks: z.array(key).min(1).max(50),
				verificationTasks: z.array(key).max(50).optional(),
				conditions: z.array(key).max(50).optional(),
				maxAttempts: z.number().int().min(1).max(3),
				expiresAt: z.number().int().positive().max(8_640_000_000_000_000),
			}),
		)
		.max(20),
});

export type DirectoryBaseline = Array<[path: string, digest: string]>;
export type ProjectPlan = z.infer<typeof projectPlan>;
export type ProjectVersion = {
	id: string;
	projectId: string;
	requestId: string;
	previousId: string | null;
	hash: string;
	payload: ProjectPlan;
};

export const approvalInput = z.strictObject({
	operationId: z.uuid(),
	projectId: z.uuid(),
	requestId: z.uuid(),
	presentationId: z.uuid(),
	versionHash: z.string().regex(/^[a-f0-9]{64}$/),
	conversationId,
	contactGeneration: z.number().int().nonnegative(),
	replyId: z.uuid(),
	decision: z.enum(["approve", "revise", "decline", "hold"]),
	delegations: z.array(key).max(20),
});
export type ApprovalInput = z.infer<typeof approvalInput>;

export const requirementsPending = z.object({
	projectId: z.uuid(),
	requestId: z.uuid(),
	title: z.string(),
	folderId: z.uuid().nullable(),
});
export type RequirementsPending = z.infer<typeof requirementsPending>;

export type ActiveTask = {
	workspaceRef?: string;
	projectId: string;
	requestId: string;
	taskId: string;
	executionId: string | null;
	label: string;
	projectTitle: string;
	assignee: "claude-code" | "codex-cli";
	status: string;
	observedAt: string;
};

export const PROJECT_DOCUMENT_KIND = "project.document";
export const PROJECT_DOCUMENT_ADAPTER = "adapter:project-documents@1";
export const PROJECT_DOCUMENT_QUERY = "query:projects.document@1";
export type DocumentKind = "plan" | "report";

export function projectDocumentTarget(kind: DocumentKind, id: string) {
	return `${kind}-${id}`;
}

type DocumentState = "current" | "superseded" | "withdrawn";
export type ProjectDocument =
	| { kind: "plan"; state: DocumentState; plan: ProjectPlan }
	| { kind: "report"; state: DocumentState; title: string; body: string };
