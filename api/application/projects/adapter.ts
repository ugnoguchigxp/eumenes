import { CONVERSATION_DEFAULT_PRINCIPAL as owner } from "../../domains/conversation/contracts";
import {
	PROJECT_DOCUMENT_ADAPTER,
	PROJECT_DOCUMENT_QUERY,
	projectDocumentInTransaction,
	projectOperations,
	consultationOperations,
	projectToolResult,
	type Projects,
} from "../../domains/projects";
import type { AdapterResult, DomainAdapter } from "../../domains/tool-runtime";
import { sha256Hex } from "../../infrastructure/digest";

export const PROJECTS_ADAPTER_REF = "adapter:projects@1";
export const PROJECTS_TOOLCHAIN_ID = "projects.manage";
const workspace = "query:projects.workspace@1";
const inputSchemaRef = "builtin:emptyInput";
export const projectDomainSchemas = {
	"domain:projects.operation@1": projectToolResult,
};
const operationNames = new Set<string>([
	"projects.consult",
	"projects.show",
	...Object.values(consultationOperations),
	"projects.lookup",
	...Object.values(projectOperations),
]);

export const describeProjectsAdapter = () => ({
	owner: "projects",
	operations: new Map(
		[...operationNames].map((name) => [
			name,
			{
				inputSchemaRef,
				effect: [
					"projects.lookup",
					"projects.status",
					"projects.consult",
					"projects.show",
				].includes(name)
					? ("read" as const)
					: ("write" as const),
			},
		]),
	),
	queries: new Set([workspace]),
	inputAdapters: new Map(),
	projections: new Set(["projection:projects.operation@1"]),
	availability: "availability:projects@1",
});

function receipt(
	operationId: string,
	result: unknown,
	replay: boolean,
): AdapterResult {
	const value = projectToolResult.parse(result);
	return {
		receipt: value,
		receiptRef: {
			owner: "projects",
			operationId,
			digest: sha256Hex(JSON.stringify(value)),
		},
		resultRefs: [],
		replay,
		answerContext: {
			kind: "projects",
			result: JSON.stringify(value),
			truncated: false,
		},
	};
}

export function createProjectsAdapter(
	projects: Projects,
	scoped?: (id: string, operation: string, conversation: string) => boolean,
): DomainAdapter {
	return {
		ref: PROJECTS_ADAPTER_REF,
		automaticCapture: false,
		describe: describeProjectsAdapter,
		availableInTransaction: () => true,
		snapshotInTransaction: () => ({ workspace: "プロジェクトの一覧と履歴" }),
		invokeInTransaction(db, { input, operationName, origin, requestId }) {
			if (
				!operationNames.has(operationName) ||
				!input ||
				Object.keys(input).length
			)
				throw new Error("project_operation_unavailable");
			if (operationName === "projects.lookup")
				return receipt("workspace", { state: "available" }, false);
			if (origin.kind !== "conversation" || origin.runId !== requestId)
				throw new Error("project_operation_unavailable");
			if (scoped?.(requestId, operationName, origin.conversationId))
				return receipt(requestId, { state: "available" }, false);
			const { result, replay } = projects.tools.invokeInTransaction(
				projects.transactions.writer(db),
				owner,
				{
					intakeId: origin.runId,
					messageId: origin.messageId,
					conversationId: origin.conversationId,
				},
				operationName,
			);
			return receipt(requestId, result, replay);
		},
		readInTransaction(db, operationId) {
			if (operationId === "workspace")
				return receipt(operationId, { state: "available" }, true);
			const stored = projects.transactions.read(db, tx=>projects.tools.readInTransaction(tx, owner, operationId));
			return stored ? receipt(operationId, stored, true) : null;
		},
		targetInput: () => ({}),
		sourceInTransaction(_db, query) {
			if (query !== workspace) return null;
			return { data: { kind: "projects-workspace" }, revision: 1 };
		},
	};
}

export const describeProjectDocumentsAdapter = () => ({
	owner: "projects",
	operations: new Map(),
	queries: new Set([PROJECT_DOCUMENT_QUERY]),
	inputAdapters: new Map(),
	projections: new Set<string>(),
	availability: "availability:projects@1",
});

export function createProjectDocumentsAdapter(projects?:Projects): DomainAdapter {
	return {
		ref: PROJECT_DOCUMENT_ADAPTER,
		automaticCapture: false,
		describe: describeProjectDocumentsAdapter,
		availableInTransaction: () => true,
		snapshotInTransaction: () => ({}),
		invokeInTransaction() {
			throw new Error("project_operation_unavailable");
		},
		readInTransaction: () => null,
		targetInput: () => ({}),
		sourceInTransaction(db, query, target) {
			if (query !== PROJECT_DOCUMENT_QUERY || !target) return null;
			const data = projects? projects.transactions.read(db,tx=>projectDocumentInTransaction(tx,owner,target)):projectDocumentInTransaction(db, owner, target);
			return data ? { data, revision: 1 } : null;
		},
	};
}
