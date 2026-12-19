import type { DomainAdapter } from "../../domains/tool-runtime";

export const PROJECTS_ADAPTER_REF = "adapter:projects@1";
const workspace = "query:projects.workspace@1";

export const describeProjectsAdapter = () => ({
	owner: "projects",
	operations: new Map(),
	queries: new Set([workspace]),
	inputAdapters: new Map(),
	projections: new Set<string>(),
	availability: "availability:projects@1",
});

export function createProjectsAdapter(): DomainAdapter {
	return {
		ref: PROJECTS_ADAPTER_REF,
		describe: describeProjectsAdapter,
		availableInTransaction: () => true,
		snapshotInTransaction: () => ({}),
		invokeInTransaction() {
			throw new Error("project_operation_unavailable");
		},
		readInTransaction: () => null,
		targetInput: () => ({}),
		sourceInTransaction(_db, query) {
			if (query !== workspace) return null;
			return { data: { kind: "projects-workspace" }, revision: 1 };
		},
	};
}
