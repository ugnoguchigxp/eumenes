import { agencyClient } from "./agency";
import { visualAnalysisClient } from "./visual-analysis";
import { markdownClient } from "./markdown";
import { doclingClient } from "./docling";
import { shellClient } from "./shell";
import { computeClient } from "./compute";
import { googleAccountsClient } from "./google-accounts";
import { ocrClient } from "./ocr";
import { objectRecognitionClient } from "./object-recognition";
import { excalidrawClient } from "./excalidraw";
import { imageClient } from "./image";
import { imageVectorizationClient } from "./image-vectorization";
import { videoClient } from "./video";
import { musicClient } from "./music";
import { dotsClient } from "./dots";
import { requirementsClient } from "./requirements";
import { agentRuntimeClient } from "./agent-runtime";
import { attitudeDatasetClient } from "./attitude-dataset";
import { conversationClient } from "./conversation";
import { scratchClient } from "./scratch";
import { dialogueClient } from "./dialogue";
import { eventsClient } from "./events";
import { larmClient } from "./larm";
import { memoryClient } from "./memory";
import { monitoringClient } from "./monitoring";
import { toolchainHistoryClient } from "./toolchain-history";
import { settingsClient } from "./settings";
import { serviceTestsClient } from "./service-tests";
import { createTransport, type TransportOptions } from "./transport";
import { tasksClient } from "./tasks";
import { timersClient } from "./timers";
import { terminalsClient } from "./terminals";
import { kanbanClient } from "./kanban";
import { toolchainActionsClient } from "./toolchain-actions";
import { voiceDialogueClient } from "./voice-dialogue";
import { liveVoiceClient } from "./live-voice";
import { webResearchClient } from "./web-research";
import { prototypeClient } from "./prototype";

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
		...doclingClient(transport),
		...markdownClient(transport),
		...computeClient(transport),
		...musicClient(transport),
		...videoClient(transport),
		...imageClient(transport),
		...imageVectorizationClient(transport),
		...objectRecognitionClient(transport),
		...ocrClient(transport),
		...visualAnalysisClient(transport),
		...excalidrawClient(transport),
		...requirementsClient(transport),
		...dotsClient(transport),
		...attitudeDatasetClient(transport),
		...eventsClient(transport),
		...conversationClient(transport),
		...scratchClient(transport),
		...dialogueClient(transport),
		...larmClient(transport),
		...googleAccountsClient(transport),
		...settingsClient(transport),
		...serviceTestsClient(transport),
		...memoryClient(transport),
		...monitoringClient(transport),
		...voiceDialogueClient(transport),
		...liveVoiceClient(transport),
		...webResearchClient(transport),
		...agentRuntimeClient(transport),
		...tasksClient(transport),
		...toolchainHistoryClient(transport),
		...timersClient(transport),
		...terminalsClient(transport),
		...shellClient(transport),
		...kanbanClient(transport),
		...toolchainActionsClient(transport),
		...prototypeClient(transport),
	};
}
export type EumenesClient = ReturnType<typeof createClient>;
