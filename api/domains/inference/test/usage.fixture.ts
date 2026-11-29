import type { Settings } from "../../settings/contracts";
import type { InferenceMemoryLedger } from "../service/memory-ledger";

/** Isolated fixtures only; seeds completed attempts into the in-memory ledger. */
export function seedUsageFixture(ledger: InferenceMemoryLedger, count = 125) {
	const at = Date.now();
	const ids: Array<{ requestId: string; attemptId: string }> = [];
	for (let i = 0; i < count; i++) {
		const key = String(i).padStart(3, "0");
		const requestId = ledger.captureRequest(null, {
			subject: `fixture-${key}`,
			purpose: "llm",
			deadline: at + 60_000,
			snapshot: {} as Settings,
		});
		const attemptId = `usage-${key}`;
		ledger.startAttempt({
			id: attemptId,
			requestId,
			source: "larm",
			connectionId: null,
			connectionName: null,
			connectionKind: null,
			resourceId: null,
			model: `fixture-model-${key}`,
			reason: null,
			started: at - count * 1000 + i * 1000,
			sessionRole: null,
			taskId: null,
			billingPath: "larm",
			refs: null,
		});
		ledger.updateAttemptUsage(attemptId, {
			inputTokens: 120,
			outputTokens: 48,
			cacheReadTokens: null,
			cacheCreationTokens: null,
			reasoningTokens: null,
			costUsd: null,
			billingPath: "larm",
		});
		ledger.finishAttemptSucceeded(attemptId, at, null);
		ledger.acceptAttempt(null, requestId, attemptId);
		ids.push({ requestId, attemptId });
	}
	return ids;
}
