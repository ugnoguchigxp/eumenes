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
export type ProjectStore = Pick<SqliteStore, "read" | "write" | "onCommit">;
export type PrivatePlanner = {
	verifiedInTransaction(db: Database): boolean;
	prepare(
		input: {
			project: ProjectSummary;
			messages: ProjectMessage[];
			previous: ProjectVersion | null;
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
};
export type Options = {
	store: ProjectStore;
	planner?: PrivatePlanner;
	execution?: ExecutionPort;
	output?: ReturnType<typeof createProjectOutput>;
	now?: () => number;
};
