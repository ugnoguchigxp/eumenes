import { z } from "zod";
export { projectPreparationProgress } from "./preparation-contracts";
import { preparedReference, projectAssignee } from "./preparation-contracts";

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
	preparation: preparedReference.optional(),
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
		.array(
			z.strictObject({
				id: key,
				text,
				verification: z.enum(["host", "external"]).optional(),
				mandatory: z.boolean().optional(),
			}),
		)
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
				assignee: projectAssignee,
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
export type DocumentKind = "plan" | "report" | "preparation";

export function projectDocumentTarget(kind: DocumentKind, id: string) {
	return `${kind}-${id}`;
}

type DocumentState = "current" | "superseded" | "withdrawn";
export type ProjectDocument =
	| {
			kind: "plan";
			state: DocumentState;
			plan: ProjectPlan;
			preparation?: import("./preparation").PreparationDocument;
	  }
	| {
			kind: "preparation";
			state: DocumentState;
			preparation: import("./preparation").PreparationDocument;
	  }
	| { kind: "report"; state: DocumentState; title: string; body: string };

/** Both ends must use the same visibility rules and order for an ordinal reference. */
export function projectLists(
	workspace:
		| {
				folders: z.infer<typeof projectFolder>[];
				folderLinks: z.infer<typeof projectFolderLink>[];
				active: ActiveTask[];
				projects: ProjectSummary[];
				requirementsPending: RequirementsPending[];
		  }
		| undefined,
	folderId: string | null,
	projectId: string | null,
) {
	const {
		folders = [],
		folderLinks = [],
		active = [],
		requirementsPending = [],
		projects = [],
	} = workspace ?? {};
	const folder = folders.find(({ id }) => id === folderId);
	const inFolder = (id: string) =>
		!folder ||
		folderLinks.some(
			(link) => link.folderId === folder.id && link.projectId === id,
		);
	return {
		folders,
		folder,
		projectLinks: folderLinks.filter((link) => link.projectId === projectId),
		visibleProjects: projects.filter(({ id }) => inFolder(id)),
		visibleRequirements: requirementsPending.filter(
			(requirement) =>
				(!projectId || requirement.projectId === projectId) &&
				inFolder(requirement.projectId) &&
				(!folder ||
					!requirement.folderId ||
					requirement.folderId === folder.id),
		),
		visibleTasks: active.filter(
			(task) =>
				(!projectId || task.projectId === projectId) &&
				inFolder(task.projectId) &&
				(!folder ||
					!task.workspaceRef?.startsWith("folder:") ||
					task.workspaceRef === `folder:${folder.id}`),
		),
	};
}

const taskReference = z.strictObject({
	projectId: z.uuid(),
	requestId: z.uuid(),
	taskId: z.union([key, z.uuid()]),
	executionId: z.uuid().nullable(),
});
export function taskReferenceOf({
	projectId,
	requestId,
	taskId,
	executionId,
}: ActiveTask) {
	return { projectId, requestId, taskId, executionId };
}
export const projectView = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("workspace"),
		folderId: z.uuid().nullable(),
		project: z
			.strictObject({
				id: z.uuid(),
				updatedAt: z.string().max(40),
				requestId: z.uuid().nullable(),
				versionId: z.uuid().nullable(),
				contactGeneration: z.number().int().nonnegative().nullable(),
			})
			.nullable(),
		query: z.string().trim().max(120),
		history: z.array(z.uuid()).nullable(),
		requirements: z.array(z.uuid()),
		tasks: z.array(taskReference),
	}),
	z.strictObject({
		kind: z.literal("execution"),
		status: z.string().max(120),
		task: taskReference.extend({ executionId: z.uuid() }),
	}),
	z.strictObject({
		kind: z.literal("document"),
		target: z.string().min(1).max(64),
		state: z.enum(["current", "superseded", "withdrawn"]),
	}),
]);
export type ProjectView = z.infer<typeof projectView>;
export const projectScreenInput = z.strictObject({
	conversationId,
	sessionId: z.uuid(),
	generation: z.number().int().positive(),
	view: projectView,
});
export type ProjectScreenInput = z.infer<typeof projectScreenInput>;
export const projectScreenReceipt = z.strictObject({
	focus: z.string().regex(/^[a-z0-9_]{1,64}$/),
	contentRevision: z.number().int().nonnegative(),
});
export type ProjectScreenReceipt = z.infer<typeof projectScreenReceipt>;
