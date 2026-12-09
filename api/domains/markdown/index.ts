export { createMarkdown, type MarkdownService } from "./service";
export { migrations } from "./repository";
export { encodeArchive, decodeArchive } from "./service/archive-format";
export { registerMarkdown } from "./controller";
export {
	ArchiveFailure,
	type ArchivePort,
	type ArchiveEntry,
	type EditorDocument,
} from "./contracts";

export { createMarkdownResourceAdapter } from "./service/resource-adapter";
export {
	NOTE_ARCHIVE_TARGET,
	normalizeNoteQuery,
	type NoteArchiveVersion,
} from "./service/note-search";
export type { IndexedNote, NoteProvenance } from "./repository/note-search";

export type {
	GeneratedHost,
	GeneratedInput,
	GeneratedReceipt,
} from "./contracts/generated";

export { createMarkdownCompose } from "./service/compose";
export {
	MARKDOWN_COMPOSE_ADAPTER,
	type ComposeHost,
	type ComposeSources,
} from "./contracts/compose";
