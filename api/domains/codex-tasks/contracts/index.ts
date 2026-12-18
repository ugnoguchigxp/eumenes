import type { SdkReceipt, SdkSpec, SdkState } from "../../coding";

/** Surviving read-only attempt type for archived codex-tasks records. */
export type CodexAttempt = {
	id: string;
	scope: string;
	cardId: string;
	runId: string;
	requestId: string;
	spec: SdkSpec;
	digest: string;
	workerRevision: string;
	settingsRevision: number;
	runnerId: string;
	executorRevision: number;
	workspaceRef: string;
	guardEpoch: string;
	state: SdkState;
	published: boolean;
	epoch: string | null;
	seq: number;
	receipt: SdkReceipt | null;
	adopted: boolean;
	stopRequested: boolean;
};
