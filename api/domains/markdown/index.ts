export { createMarkdown, type MarkdownService } from "./service";
export { migrations } from "./repository";
export { registerMarkdown } from "./controller";
export {
	ArchiveFailure,
	type ArchivePort,
	type ArchiveEntry,
} from "./contracts";

export { createMarkdownResourceAdapter } from "./service/resource-adapter";
export {
	NOTE_ARCHIVE_TARGET,
	normalizeNoteQuery,
	type NoteArchiveVersion,
} from "./service/note-search";
export type { IndexedNote } from "./repository/note-search";

export type { GeneratedInput } from "./contracts/generated";

export { createMarkdownCompose } from "./service/compose";
export {
	MARKDOWN_COMPOSE_ADAPTER,
	type ComposeHost,
	type ComposeSources,
} from "./contracts/compose";
