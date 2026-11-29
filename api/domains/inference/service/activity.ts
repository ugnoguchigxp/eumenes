import type { ActivityObservation } from "../../larm";
import type { InferenceMemoryLedger } from "./memory-ledger";

export type AttemptGroup = "llm" | "asr" | "tts";

/** Running attempts now, and the newest success and failure since `since` (cancellations are not failures). */
export function createActivityReader(ledger: InferenceMemoryLedger): {
	attemptActivity: (since: number) => Record<AttemptGroup, ActivityObservation>;
} {
	return {
		attemptActivity: (since: number) => ledger.attemptActivity(since),
	};
}
