export {
	createWebNote,
	INSPECT_SOURCE_ADAPTER,
	WEB_NOTE_RESOURCE,
	type WebNoteDeps,
	type WebNoteService,
} from "./service";
export { migrations } from "./repository";
export { ADAPTER as webNoteAdapterRef } from "./service/context";
export type {
	GoalWebNoteOwner,
	GoalWebNoteReceipt,
	InspectSource,
	/** @public */ WebNoteAttempt,
	/** @public */ WebNoteTurn,
} from "./contracts";
export { runProjectWebResearch } from "./service/project-research";
export { noteSources } from "./service/note";
