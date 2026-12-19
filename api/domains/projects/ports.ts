import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type {
	ActiveTask,
	ApprovalInput,
	ProjectMessage,
	ProjectRequest,
	ProjectSummary,
	ProjectVersion,
} from "./contracts";
import type { createProjectOutput } from "./output";
import type { ProjectFolderHost } from "./folders";
import type { ProjectReport } from "./repository/results";
export type ProjectStore = Pick<SqliteStore, "read" | "write" | "onCommit">;
export type PrivatePlanner = {
	verifiedInTransaction(
		db: Database,
		workspace?: { workspaceRef: string; root: string },
	): boolean;
	prepare(
		input: {
			project: ProjectSummary;
			messages: ProjectMessage[];
			previous: ProjectVersion | null;
			workspace?: { workspaceRef: string; root: string };
			previousOutcome: {
				requestId: string;
				answers: Array<{ id: string; prompt: string; answer: string }>;
				decision: ApprovalInput["decision"] | null;
				report: Pick<ProjectReport, "versionId" | "status" | "body"> | null;
			} | null;
		},
		signal: AbortSignal,
	): Promise<unknown>;
};
export type ExecutionPort = {
	verifiedInTransaction(db: Database, version: ProjectVersion): boolean;
	acceptInTransaction(
		db: Database,
		input: {
			request: ProjectRequest;
			version: ProjectVersion;
			approval: ApprovalInput;
		},
	): string;
	activeInTransaction(db: Database, projectId: string): ActiveTask[];
	workspaceBusyInTransaction?(db: Database, workspaceRef: string): boolean;
	executionsForRequestInTransaction?(
		db: Database,
		projectId: string,
		requestId: string,
	): string[];
	forgetInTransaction(db: Database, projectId: string): void;
	cancelInTransaction?(
		db: Database,
		projectId: string,
		requestId: string,
	): boolean;
};
export type Options = {
	store: ProjectStore;
	planner?: PrivatePlanner;
	execution?: ExecutionPort;
	output?: ReturnType<typeof createProjectOutput>;
	folderHost?: ProjectFolderHost;
	now?: () => number;
};
