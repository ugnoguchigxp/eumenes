import { z } from "zod";
import {
	createDocumentSummarySchema,
	createLibraryListingSchemas,
	libraryCommand,
	type LibraryCommand,
	type LibraryEntry,
	type LibraryPage,
} from "../../../infrastructure/document-library";

export {
	documentUpdatedAt as libraryUpdatedAt,
	folder,
	folderId,
	libraryPath,
	libraryItem,
	libraryCommand,
	type LibraryCommand,
	type LibraryEntry,
	type LibraryPage,
} from "../../../infrastructure/document-library";

const documentSummary = createDocumentSummarySchema({
	path: z.string(),
	title: z.string(),
	digest: z.string(),
});
export const { libraryEntry, libraryPage } =
	createLibraryListingSchemas(documentSummary);

export const libraryFeaturesSchema = z.object({
	library: z.boolean(),
	updatedDesc: z.boolean().optional(),
	folders: z.boolean(),
	folderCopy: z.boolean().optional(),
	patch: z.boolean(),
	copy: z.boolean(),
	delete: z.boolean(),
	createFolder: z.boolean(),
	recursiveDelete: z.boolean(),
	batch: z.boolean(),
	maxBatchItems: z.number(),
	maxAffectedItems: z.number(),
	maxCopyBytes: z.number(),
});
export type LibraryFeatures = z.infer<typeof libraryFeaturesSchema>;
export const libraryFilesQuery = z.object({
	namespace: z.string().min(1),
	path: z.string().default(""),
	cursor: z.string().optional(),
	sort: z.literal("updated-desc").optional(),
});
export type LibraryFilesQuery = z.infer<typeof libraryFilesQuery>;
export type ManagementPort = {
	listLibrary(
		input: LibraryFilesQuery,
		signal: AbortSignal,
	): Promise<LibraryPage>;
	getEntry(
		kind: "document" | "folder",
		id: string,
		signal: AbortSignal,
	): Promise<LibraryEntry>;
	manage(
		input: LibraryCommand,
		signal: AbortSignal,
		binding: string,
	): Promise<unknown>;
};
export const manageInput = z.object({
	requestId: z.uuid(),
	command: libraryCommand,
});
export const operationView = z.object({
	id: z.uuid(),
	state: z.enum(["unknown", "applied", "confirmed", "conflict", "failed"]),
	code: z.string().nullable(),
	command: libraryCommand,
	removedWorkspaceIds: z.array(z.string()),
});
export type OperationView = z.infer<typeof operationView>;
