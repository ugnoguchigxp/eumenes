export type { ChatMessage, ChatImage, ChatInput } from "./contracts/chat-input";
export type {
	LarmPort,
	AsrStream,
	LarmExchange,
	LarmCallOptions,
	LarmStatus,
} from "./contracts";
export { registerLarmStatus } from "./controller";
export { createLarm } from "./service";
export type { Embed } from "./service/embedding-contract";
export { createAgentLarm } from "./service/agent-connections";
export { createGenerationLanes } from "./service/generation-lanes";
export { createActivityRecorder } from "./service/activity";
export {
	createMonitoringClient,
	MONITORING_BODY_LIMIT,
	type MonitoringRead,
} from "./service/monitoring";
export type {
	ActivityObservation,
	ActivityRecorder,
} from "./contracts/activity";
export {
	createLarmPlayground,
	type LarmImageGateway,
	type LarmMusicGateway,
	type LarmPlayground,
} from "./service/playground";
export type {
	LarmTestTarget,
	TestKind,
	TestOutput,
	TestHealth,
	TestProgress,
	TestArtifact,
} from "./contracts/playground";
export { findServiceTarget } from "./service/playground-select";
export { discoverImageService } from "./service/image-service-discovery";
export {
	capacityRetryMs,
	LARM_CAPACITY_BUSY,
	LARM_CAPACITY_RETRY_MS,
	LARM_CAPACITY_TIMEOUT,
	LARM_CAPACITY_WAITING,
	type CapacityWait,
} from "./contracts/capacity";
export {
	checkRefusal,
	isOnDemandBusy,
	isCapacityBusy,
	LarmCapacityBusy,
	sendAgainIfLost,
} from "./service/resend";
export { LARM_ON_DEMAND_BUSY } from "./contracts/on-demand";
export { settleCapacityWait } from "./service/capacity-wait";
export { silentWav, code as playgroundError } from "./service/playground-http";

export { trackQuery, type TrackQuery } from "./contracts/music-library";
export { MusicLibraryError } from "./service/music-library";
export { ImageImportError } from "./service/image-import";
export { createLocalServices } from "./service/local-services";
export type {
	LocalServiceLease,
	LocalServicesPort,
} from "./contracts/local-services";

export {
	createImageVectorizationClient,
	type ImageVectorizationClient,
} from "./service/image-vectorization";

export { createVisualPerception } from "./service/visual-perception";
export type {
	PerceptionPort,
	/** @public */ PerceptionResult,
	/** @public */ PerceptionOptions,
	AnalysisRecord,
	AnalysisCreate,
} from "./contracts/visual-perception";

export { analysisCreate } from "./contracts/visual-perception";

export {
	createVideoClient,
	VideoHttpError,
	type VideoClient,
} from "./service/video";
