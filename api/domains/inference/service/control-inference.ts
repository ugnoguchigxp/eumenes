import type { InferencePort, PlanningInference } from "../contracts";

/** User plans that can withdraw pending requests in the owner's transaction. */
export type CancellablePlanningInference = PlanningInference &
	Pick<InferencePort, "cancelRequestsInTransaction">;

type ChatInput = NonNullable<ReturnType<InferencePort["status"]>["chatInput"]>;
export type OcrInference = CancellablePlanningInference &
	Pick<InferencePort, "connect" | "flushCancelledRequests"> & {
		status(): {
			chatInput?: Pick<ChatInput, "maxRequestBytes"> & {
				images: Pick<
					ChatInput["images"],
					| "mimeTypes"
					| "maxBytes"
					| "maxWidth"
					| "maxHeight"
					| "maxPixels"
					| "maxAspectRatio"
				>;
			};
		};
	};

/** The host supplies all seven operations. Fixtures may omit optional capabilities. */
export function ocrInference(
	source: Required<OcrInference>,
): Required<OcrInference> {
	return {
		captureUserControlInTransaction:
			source.captureUserControlInTransaction.bind(source),
		executeControl: source.executeControl.bind(source),
		acceptInTransaction: source.acceptInTransaction.bind(source),
		cancelRequestsInTransaction:
			source.cancelRequestsInTransaction.bind(source),
		flushCancelledRequests: source.flushCancelledRequests.bind(source),
		connect: source.connect.bind(source),
		status: source.status.bind(source),
	};
}

/** Decisions made by a delegated step, with revocation after the writer commits. */
export type AgentControlInference = CancellablePlanningInference &
	Pick<
		InferencePort,
		| "captureControlInTransaction"
		| "rejectControlInTransaction"
		| "requestFor"
		| "releaseTaskSession"
		| "flushCancelledRequests"
	>;

/** A parent execution streams tool calls and owns a task session. */
export type ExecutionInference = Pick<
	InferencePort,
	| "captureUserControlInTransaction"
	| "executeStream"
	| "savedLlmContextWindow"
	| "acceptInTransaction"
	| "cancelRequestsInTransaction"
	| "releaseTaskSession"
>;

export type AgentInference = AgentControlInference & ExecutionInference;

export function agentInference(source: AgentInference): AgentInference {
	return {
		...cancellablePlanningInference(source),
		captureControlInTransaction:
			source.captureControlInTransaction?.bind(source),
		rejectControlInTransaction: source.rejectControlInTransaction?.bind(source),
		requestFor: source.requestFor?.bind(source),
		flushCancelledRequests: source.flushCancelledRequests?.bind(source),
		releaseTaskSession: source.releaseTaskSession?.bind(source),
		executeStream: source.executeStream?.bind(source),
		savedLlmContextWindow: source.savedLlmContextWindow?.bind(source),
	};
}

/** Bounded decisions can measure their prompt; the caller owns persistence. */
export type DecisionInference = PlanningInference &
	Pick<InferencePort, "countControlTokens">;
export type ReviewInference = CancellablePlanningInference &
	DecisionInference &
	Pick<InferencePort, "savedLlmContextWindow">;

/** Design proposals are checked for validity before hand-off, not adopted here. */
export type ControlVerificationInference = Pick<
	InferencePort,
	| "captureUserControlInTransaction"
	| "executeControl"
	| "validateReceiptInTransaction"
>;

export type BackgroundControlInference = Required<
	Pick<
		InferencePort,
		| "captureBackgroundControlInTransaction"
		| "executeControl"
		| "acceptInTransaction"
	>
> &
	Pick<InferencePort, "rejectControlInTransaction">;

export type BackgroundInference = Omit<
	BackgroundControlInference,
	"rejectControlInTransaction"
> &
	Required<Pick<InferencePort, "cancelSubject">>;

export type SessionDecisionInference = DecisionInference &
	Pick<
		InferencePort,
		"captureBackgroundControlInTransaction" | "releaseTaskSession"
	>;

export function planningInference(
	source: PlanningInference,
): PlanningInference {
	return {
		captureUserControlInTransaction:
			source.captureUserControlInTransaction?.bind(source),
		executeControl: source.executeControl?.bind(source),
		acceptInTransaction: source.acceptInTransaction?.bind(source),
	};
}

export function decisionInference(
	source: DecisionInference,
): DecisionInference {
	return {
		...planningInference(source),
		countControlTokens: source.countControlTokens?.bind(source),
	};
}

export function cancellablePlanningInference(
	source: CancellablePlanningInference,
): CancellablePlanningInference {
	return {
		...planningInference(source),
		cancelRequestsInTransaction:
			source.cancelRequestsInTransaction?.bind(source),
	};
}

export function backgroundInference(
	source: BackgroundInference,
): BackgroundInference {
	return {
		captureBackgroundControlInTransaction:
			source.captureBackgroundControlInTransaction.bind(source),
		executeControl: source.executeControl.bind(source),
		acceptInTransaction: source.acceptInTransaction.bind(source),
		cancelSubject: source.cancelSubject.bind(source),
	};
}
