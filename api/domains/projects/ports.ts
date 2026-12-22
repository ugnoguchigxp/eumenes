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
import type {
	Evaluation,
	EvaluationUpdate,
	PreparationDocument,
} from "./preparation";
import type { PlanningChoice, PreparationRole } from "./preparation-contracts";
import type { ProjectFolderHost } from "./folders";
import type { ProjectReport } from "./repository/results";
export type ProjectStore = Pick<SqliteStore, "read" | "write" | "onCommit">;
type PlannerWorkspace = {
	workspaceRef: string;
	root: string;
	directory?: true;
};
export type PreparationInput = {
	jobId: string;
	project: ProjectSummary;
	request: ProjectRequest;
	workspace: PlannerWorkspace;
	messages: ProjectMessage[];
	original?: ProjectMessage;
	previous: ProjectVersion | null;
	evaluation: Evaluation | null;
	choice: PlanningChoice;
	current(): boolean;
	steps: {
		run<T>(
			role: PreparationRole,
			basis: unknown,
			work: (id: string) => Promise<T>,
			evidence: (value: T) => unknown,
		): Promise<T>;
		skip(
			role: PreparationRole,
			status: "skipped" | "reused",
			reason: string,
		): Promise<void>;
	};
};
export type PreparedSession = {
	payload: unknown;
	assignee: NonNullable<PlanningChoice["assignee"]>;
	sessionId: string;
	turnId: string;
	expiresAt: number;
};
export type PrivatePlanner = {
	research?(
		input: PreparationInput,
		signal: AbortSignal,
	): Promise<{
		body: PreparationDocument;
		evaluation: EvaluationUpdate;
		ready: boolean;
	}>;
	select?(choice: PlanningChoice): PlanningChoice;
	failed?(reason: unknown): void;
	currentBasis?(workspace: PlannerWorkspace): string | undefined;
	planPrepared?(
		input: PreparationInput,
		body: PreparationDocument,
		signal: AbortSignal,
	): Promise<PreparedSession>;
	release?(ref: string): Promise<boolean>;
	availableSession?(ref: string): boolean;
	bindSession?(ref: string): void;
	verifiedInTransaction(db: Database, workspace?: PlannerWorkspace): boolean;
	prepare(
		input: {
			project: ProjectSummary;
			messages: ProjectMessage[];
			previous: ProjectVersion | null;
			workspace?: PlannerWorkspace;
			directoryDigest?: string;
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
	sessionAvailable?(ref: string): boolean;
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
	changesInTransaction?(
		db: Database,
		projectId: string,
		workspaceRef: string,
	): unknown[];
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
	goalCurrent?: (goal: import("./goal-links").ProjectGoalVersion) => boolean;
	transactions?: {
		writer(db: Database): Database;
		read<T>(db: Database, read: (project: Database) => T): T;
	};
	planner?: PrivatePlanner;
	execution?: ExecutionPort;
	output?: ReturnType<typeof createProjectOutput>;
	folderHost?: ProjectFolderHost;
	now?: () => number;
};
