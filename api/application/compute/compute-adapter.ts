import { computeListInTransaction } from "../../domains/compute";
import { CONVERSATION_DEFAULT_PRINCIPAL } from "../../domains/conversation/contracts";
import type { DomainAdapter } from "../../domains/tool-runtime";

export const COMPUTE_ADAPTER_REF = "adapter:compute@1";
const HISTORY_QUERY = "query:compute.workspace@1";

export const describeComputeAdapter = () => ({
	owner: "compute",
	operations: new Map(),
	queries: new Set([HISTORY_QUERY]),
	inputAdapters: new Map(),
	projections: new Set<string>(),
	availability: "availability:compute@1",
});

export function createComputeAdapter(): DomainAdapter {
	return {
		ref: COMPUTE_ADAPTER_REF,
		describe: describeComputeAdapter,
		availableInTransaction: () => true,
		snapshotInTransaction: () => ({}),
		invokeInTransaction: () => {
			throw new Error("unsupported_operation");
		},
		readInTransaction: () => null,
		sourceInTransaction(db, query, target) {
			if (query !== HISTORY_QUERY || target !== undefined) return null;
			const jobs = computeListInTransaction(db, CONVERSATION_DEFAULT_PRINCIPAL);
			return {
				revision: jobs.reduce((n, job) => n + job.revision, 0),
				data: { jobs },
			};
		},
		targetInput: () => ({}),
	};
}
