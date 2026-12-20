export { normalizeImage } from "./service/normalize-image";
export { imageReferenceText } from "./service/image-context";
export type { ImageAnswerTrace } from "./contracts/history";
export { registerConversation } from "./controller";
export {
	/** @public */ migration,
	/** @public */ avatarMotionMigration,
	/** @public */ answerDeliveryMigration,
	/** @public */ outboxMigration,
	/** @public */ retractionMigration,
} from "./repository";
export type {
	ConversationCut,
	ConversationState,
	ConversationStateBody,
	ConversationSummary,
	ConversationSummaryKind,
	ConversationSummaryState,
	OutboxEvent,
	Utterance,
	UtteranceScreenScope,
	UtteranceToolCall,
} from "./contracts";
export {
	CONVERSATION_DEFAULT_PRINCIPAL,
	CONVERSATION_DEFAULT_SCOPE,
	CONVERSATION_SOURCE_KIND,
	CONVERSATION_SOURCE_NAMESPACE,
	CONVERSATION_SOURCE_REPRESENTATION,
} from "./contracts";
export type { ConversationService } from "./service";
export type {
	AttachmentStored,
	CaptureRegistration,
} from "./service/attachments";
export { createConversationService } from "./service";
export { migrations } from "./repository";

export type { HistoryOwner } from "./contracts/history";
export { topicResult, type TopicResult } from "./contracts/topics";
