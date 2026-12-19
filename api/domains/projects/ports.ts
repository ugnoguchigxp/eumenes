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
			handoff?: {
				body: string;
				sources: Array<{ kind: string; id: string }>;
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
