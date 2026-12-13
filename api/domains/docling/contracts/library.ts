import { createLibraryListingSchemas } from "../../../infrastructure/document-library";
import { documentSummary, type DocumentCapabilities } from "./documents";

export {
	folder,
	folderId,
	libraryPath,
	libraryItem,
	libraryCommand,
	type LibraryCommand,
	type LibraryEntry,
	type LibraryPage,
} from "../../../infrastructure/document-library";

export const { libraryEntry, libraryPage } =
	createLibraryListingSchemas(documentSummary);

export function libraryFeatures(c: DocumentCapabilities) {
	const ops = Array.isArray(c.libraryOperations) ? c.libraryOperations : [],
		method = (m: string) => c.methods.includes(m),
		positive = (v: unknown) =>
			typeof v === "number" && Number.isSafeInteger(v) && v > 0;
	const library = c.libraryPath === "/v1/docling/library",
		folders = library && c.foldersPath === "/v1/docling/folders";
	return {
		library,
		updatedDesc:
			library &&
			c.updatedAt === true &&
			Array.isArray(c.librarySort) &&
			c.librarySort.includes("updated-desc"),
		folders,
		patch: method("PATCH") && ops.includes("rename") && ops.includes("move"),
		copy: method("POST") && ops.includes("copy"),
		delete: method("DELETE") && typeof c.delete === "string",
		createFolder: folders && method("PUT"),
		recursiveDelete:
			folders && method("DELETE") && ops.includes("recursive-delete"),
		folderCopy:
			folders &&
			method("POST") &&
			ops.includes("copy") &&
			typeof c.folderCopyIds === "string" &&
			positive(c.maxAffectedItems) &&
			positive(c.maxCopyBytes),
		batch:
			library &&
			["move", "copy", "delete"].every((op) => ops.includes(op)) &&
			c.operationsPath === "/v1/docling/operations" &&
			method("POST") &&
			positive(c.maxBatchItems) &&
			positive(c.maxAffectedItems) &&
			positive(c.maxCopyBytes),
		maxBatchItems: positive(c.maxBatchItems)
			? Math.min(c.maxBatchItems as number, 100)
			: 0,
		maxAffectedItems: positive(c.maxAffectedItems)
			? Math.min(c.maxAffectedItems as number, 500)
			: 0,
		maxCopyBytes: positive(c.maxCopyBytes) ? (c.maxCopyBytes as number) : 0,
	};
}
