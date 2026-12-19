import { agencyClient } from "./agency";
import { shellClient } from "./shell";
import { computeClient } from "./compute";
import { googleAccountsClient } from "./google-accounts";
import { objectRecognitionClient } from "./object-recognition";
import { excalidrawClient } from "./excalidraw";
import { imageClient } from "./image";
import { imageVectorizationClient } from "./image-vectorization";
import { videoClient } from "./video";
import { musicClient } from "./music";
import { dotsClient } from "./dots";
import { deferredClient } from "./deferred";
import { conversationClient } from "./conversation";
import { scratchClient } from "./scratch";
import { dialogueClient } from "./dialogue";
import { eventsClient } from "./events";
import { larmClient } from "./larm";
import { memoryClient } from "./memory";
import { toolchainHistoryClient } from "./toolchain-history";
import { settingsClient } from "./settings";
import { serviceTestsClient } from "./service-tests";
import { createTransport, type TransportOptions } from "./transport";
import { tasksClient } from "./tasks";
import { timersClient } from "./timers";
import { terminalsClient } from "./terminals";
import { toolchainActionsClient } from "./toolchain-actions";
import { voiceDialogueClient } from "./voice-dialogue";
import { liveVoiceClient } from "./live-voice";

export { ApiError, ApiConnectionError } from "./transport";
export { dialogueRunClient, type DialogueRunClient } from "./dialogue-run";
export { readSse } from "./sse";
export function createClient(
	baseUrl: string,
	token?: string,
	options?: TransportOptions,
) {
	const transport = createTransport(baseUrl, token, options);
	return {
		...agencyClient(transport),
		...deferredClient(
			() => import("./docling").then((m) => m.doclingClient(transport)),
			{ doclingStatus: true, doclingReady: true, doclingTicket: true },
		),
		...deferredClient(
			() => import("./markdown").then((m) => m.markdownClient(transport)),
			{
				markdownFiles: true,
				markdownOperations: true,
				markdownStageManagement: true,
				markdownManage: true,
				markdownCheck: true,
				markdownCapabilities: true,
				markdownStage: true,
				markdownReconcile: true,
				markdownCheckGenerated: true,
				markdownLibrary: true,
				markdownPreview: true,
				markdownNotePreview: true,
				markdownOpen: true,
				markdownResolve: true,
			},
		),
		...computeClient(transport),
		...musicClient(transport),
		...videoClient(transport),
		...imageClient(transport),
		...imageVectorizationClient(transport),
		...objectRecognitionClient(transport),
		...deferredClient(
			() => import("./ocr").then((m) => m.ocrClient(transport)),
			{
				ocrConnection: true,
				configureOcrConnection: true,
				ocrRecords: true,
				ocrUpload: true,
				ocrGet: true,
				ocrCancel: true,
				ocrRecheck: true,
				ocrRemove: true,
				ocrContent: true,
				ocrIncorporate: true,
				ocrQr: true,
				ocrQrCreate: true,
				ocrQrGet: true,
				ocrQrCancel: true,
				ocrQrIncorporate: true,
				ocrCorrectionCreate: true,
				ocrCorrections: true,
				ocrCorrectionGet: true,
				ocrCorrectionCancel: true,
				ocrCorrectionPrefer: true,
				ocrCorrectionIncorporate: true,
			},
		),
		...deferredClient(
			() =>
				import("./visual-analysis").then((m) =>
					m.visualAnalysisClient(transport),
				),
			{
				analysesList: true,
				analysisCreate: true,
				analysisGet: true,
				analysisCancel: true,
				analysisAsset: true,
			},
		),
		...excalidrawClient(transport),
		...deferredClient(
			() =>
				import("./requirements").then((m) => m.requirementsClient(transport)),
			{
				requirementProfiles: true,
				requirementProfile: true,
				putRequirementProfile: true,
				setRequirementProfileState: true,
			},
		),
		...dotsClient(transport),
		...deferredClient(
			() =>
				import("./attitude-dataset").then((m) =>
					m.attitudeDatasetClient(transport),
				),
			{
				attitudeStatus: true,
				attitudeStart: true,
				attitudeStop: true,
				attitudeSamples: true,
				attitudeSample: true,
				attitudeReview: true,
				attitudeReport: true,
				attitudeSplit: true,
				attitudeExport: true,
			},
		),
		...eventsClient(transport),
		...conversationClient(transport),
		...scratchClient(transport),
		...dialogueClient(transport),
		...larmClient(transport),
		...googleAccountsClient(transport),
		...settingsClient(transport),
		...serviceTestsClient(transport),
		...memoryClient(transport),
		...deferredClient(
			() => import("./monitoring").then((m) => m.monitoringClient(transport)),
			{ monitoringSnapshot: true },
		),
		...voiceDialogueClient(transport),
		...liveVoiceClient(transport),
		...deferredClient(
			() =>
				import("./web-research").then((m) => m.webResearchClient(transport)),
			{
				submitResearch: true,
				researchRun: true,
				cancelResearch: true,
				researchCacheStatus: true,
				clearResearchCache: true,
			},
		),
		...deferredClient(
			() =>
				import("./agent-runtime").then((m) => m.agentRuntimeClient(transport)),
			{
				capabilities: true,
				agentTasks: true,
				agentTask: true,
				agentReport: true,
				cancelAgentTask: true,
			},
		),
		...tasksClient(transport),
		...toolchainHistoryClient(transport),
		...timersClient(transport),
		...terminalsClient(transport),
		...shellClient(transport),
		...toolchainActionsClient(transport),
		...deferredClient(
			() => import("./prototype").then((m) => m.prototypeClient(transport)),
			{
				worksImages: true,
				worksImageGrant: true,
				worksImageAsset: true,
				worksImageGenerations: true,
				worksImageStart: true,
				worksImageStatus: true,
				worksImageCancel: true,
				worksImageContent: true,
				prototypes: true,
				prototypeTrial: true,
				prototypeTrialInventory: true,
				prototypeRegister: true,
				prototypeCreate: true,
				prototypeMove: true,
				prototypeRemove: true,
				prototypeOpen: true,
				prototypePreview: true,
				prototypeRetry: true,
				prototypeStalled: true,
				prototypeHide: true,
			},
		),
	};
}
export type EumenesClient = ReturnType<typeof createClient>;
