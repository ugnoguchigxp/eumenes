import type { ClaudeObservation, ClaudeStart } from "./claude-contracts";
import type { Receipt } from "./claude-service-input";
import { canonical, digest } from "./storage";

export type PrivateRunHost = {
	/** Bound by the owner to a verified executable, configuration, and output path. */
	allowed(spec: ClaudeStart): boolean;
	/** Volatile display events. The owner must retain only curated project evidence. */
	output(id: string, text: string): void;
};

export const authorityDigest = (supervised: ClaudeStart["supervised"]) =>
	digest(canonical(supervised ?? null));

/** Allowlist recovery metadata at the writer so future observation fields cannot leak. */
export function persistedReceipt(receipt: Receipt): Receipt {
	if (!receipt.spec.projectRun) return receipt;
	const { id, workId, projectRun, generation, readOnly, deadline } =
		receipt.spec;
	const { observation } = receipt;
	const {
		executionId,
		seq,
		state,
		managedExecutionStopped,
		eventCount,
		turns,
		answerReceipt,
	} = observation;
	const safe: ClaudeObservation = {
		executionId,
		seq,
		state,
		managedExecutionStopped,
		eventCount,
		turns,
		answerReceipt,
		canResume: false,
	};
	return {
		engine: receipt.engine,
		spec: { id, workId, projectRun, generation, readOnly, deadline },
		digest: receipt.digest,
		observation: safe,
		privateLease: receipt.privateLease,
		privateAuthorityDigest: receipt.privateAuthorityDigest,
		answers: receipt.answers,
		presentations: receipt.presentations,
		boot: receipt.boot,
		recovery: receipt.recovery,
		inputDigest: receipt.inputDigest,
		processId: receipt.processId,
	};
}
