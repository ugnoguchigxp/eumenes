import type { InferencePort } from "../contracts";
import type { InferenceService } from "./index";

/** Only the host can recover or end the shared ledger, providers and screen tracking. */
export type InferenceLifecycle = Pick<InferenceService, "recover" | "close">;
export type InferenceConnection = Pick<InferenceService, "status" | "connect">;
export type InferenceMonitoring = Pick<
	InferenceService,
	"status" | "attemptActivity"
>;
export type ResourceTestInference = Pick<InferenceService, "testResource">;
export type ScreenInference = Pick<
	InferenceService,
	"screenPresence" | "isPlaybackScreen"
>;
export type InferenceQueries = ScreenInference &
	Pick<
		InferenceService,
		"imageInput" | "inspect" | "larmProfiles" | "voices" | "lastAccepted"
	>;

/** No job execution, access to the ledger or shutdown from the HTTP controllers. */
export function inferenceQueries(source: InferenceQueries): InferenceQueries {
	return {
		screenPresence: source.screenPresence.bind(source),
		isPlaybackScreen: source.isPlaybackScreen.bind(source),
		imageInput: source.imageInput.bind(source),
		inspect: source.inspect.bind(source),
		larmProfiles: source.larmProfiles.bind(source),
		voices: source.voices.bind(source),
		lastAccepted: source.lastAccepted.bind(source),
	};
}

/** External workers report usage without gaining access to request execution. */
export type ExternalUsageInference = Pick<
	InferencePort,
	"recordExternalCodexAttempt"
>;

export type PrewarmInference = Pick<
	InferenceService,
	| "captureMaintenanceControlInTransaction"
	| "executeControl"
	| "rejectControlInTransaction"
	| "screenPresent"
	| "onScreenShown"
	| "onActivity"
>;
