import type { Database } from "bun:sqlite";
import type { InferenceMemoryLedger } from "./memory-ledger";

export function bindControlPolicy(
	db: Database,
	ledger: InferenceMemoryLedger,
	id: string,
	policyId: string,
) {
	const row = ledger.getRequest(db, id);
	if (
		!row ||
		(row.mode === "control" && row.controlPolicyRequestId !== policyId)
	)
		throw new Error("control_policy_conflict");
	ledger.updateRequest(
		db,
		id,
		{ controlPolicyRequestId: policyId },
		(r) => r.status === "pending" && r.controlPolicyRequestId === null,
	);
}
