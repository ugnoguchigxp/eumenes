import type { Database } from "bun:sqlite";
import type {
	CallSession,
	InferencePort,
	Messages,
	Receipt,
	Usage,
} from "../contracts";

/** A routed call can stream or answer directly. It cannot settle a receipt. */
export type AnswerInference = Pick<InferencePort, "answer" | "executeStream">;

/** Only the writer may adopt an answer after checking the run and the current job. */
export type AnswerAdoptionInference = Pick<
	InferencePort,
	| "bindAnswerAuthorityInTransaction"
	| "prepareAnswerAdoptionInTransaction"
	| "acceptInTransaction"
	| "validateReceiptInTransaction"
>;

export type SpecialistInference = AnswerAdoptionInference &
	Pick<
		InferencePort,
		"captureControlInTransaction" | "executeControl" | "requestFor"
	>;

export type DialogueInference = AnswerInference &
	SpecialistInference &
	Pick<
		InferencePort,
		| "captureInTransaction"
		| "snapshotInTransaction"
		| "snapshotFor"
		| "bindInTransaction"
		| "extendDeadlineInTransaction"
		| "setContextPolicyInTransaction"
		| "llmContextWindowInTransaction"
		| "llmUsesCodexInTransaction"
		| "savedLlmContextWindow"
		| "captureUserControlInTransaction"
		| "releaseTaskSession"
		| "cancelSubject"
		| "cancelRequestsInTransaction"
		| "revokeAgentAttemptsInTransaction"
		| "acceptHostAnswerInTransaction"
		| "noteAnswerEndInTransaction"
	> & {
		/** Auxiliary LLM calls only. ASR and clause synthesis have their own input types. */
		executeRequest?(
			id: string,
			input: Messages,
			signal: AbortSignal,
			preparation?: undefined,
			session?: CallSession,
		): Promise<Receipt>;
		usageOfInTransaction?(
			db: Database,
			receipt: Receipt,
		): Pick<Usage, "status" | "accepted" | "reason"> | null;
	};

/** Project once during host assembly. Streaming and its synchronous publication decision pass through unchanged. */
export function dialogueInference(
	source: Required<DialogueInference>,
): Required<DialogueInference> {
	return {
		snapshotInTransaction: source.snapshotInTransaction.bind(source),
		snapshotFor: source.snapshotFor.bind(source),
		captureInTransaction: source.captureInTransaction.bind(source),
		requestFor: source.requestFor.bind(source),
		bindInTransaction: source.bindInTransaction.bind(source),
		extendDeadlineInTransaction:
			source.extendDeadlineInTransaction.bind(source),
		setContextPolicyInTransaction:
			source.setContextPolicyInTransaction.bind(source),
		llmContextWindowInTransaction:
			source.llmContextWindowInTransaction.bind(source),
		llmUsesCodexInTransaction: source.llmUsesCodexInTransaction.bind(source),
		savedLlmContextWindow: source.savedLlmContextWindow.bind(source),
		answer: source.answer.bind(source),
		executeStream: source.executeStream.bind(source),
		executeRequest: source.executeRequest.bind(source),
		captureUserControlInTransaction:
			source.captureUserControlInTransaction.bind(source),
		captureControlInTransaction:
			source.captureControlInTransaction.bind(source),
		executeControl: source.executeControl.bind(source),
		bindAnswerAuthorityInTransaction:
			source.bindAnswerAuthorityInTransaction.bind(source),
		prepareAnswerAdoptionInTransaction:
			source.prepareAnswerAdoptionInTransaction.bind(source),
		validateReceiptInTransaction:
			source.validateReceiptInTransaction.bind(source),
		acceptInTransaction: source.acceptInTransaction.bind(source),
		acceptHostAnswerInTransaction:
			source.acceptHostAnswerInTransaction.bind(source),
		noteAnswerEndInTransaction: source.noteAnswerEndInTransaction.bind(source),
		cancelSubject: source.cancelSubject.bind(source),
		cancelRequestsInTransaction:
			source.cancelRequestsInTransaction.bind(source),
		revokeAgentAttemptsInTransaction:
			source.revokeAgentAttemptsInTransaction.bind(source),
		releaseTaskSession: source.releaseTaskSession.bind(source),
		usageOfInTransaction: source.usageOfInTransaction.bind(source),
	};
}
