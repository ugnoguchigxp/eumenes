import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { GeneratedInput, GeneratedReceipt } from "./generated";

export const MARKDOWN_COMPOSE_ADAPTER = "adapter:markdown-compose@1";
export const MARKDOWN_COMPOSE_OWNER = "markdown-compose";
export const composeAnswer = z.string().trim().min(1).max(8000);

export type ComposeSource = {
	conversationId: string;
	runId: string;
	messageId: string;
	request: string;
	digest: string;
};

export type ComposeReference = {
	id: string;
	kind: "message" | "note";
	revision: string;
	digest: string;
};

export type ComposeResponse = {
	messageId: string;
	digest: string;
	text: string;
};

export type ComposeMaterial = ComposeReference & {
	label: string;
	at?: string;
	text: string;
	truncated?: boolean;
};

export type ComposeDraft = {
	title: string;
	summary: string;
	sources: string[];
	missing: string[];
	/** Every material read, including material omitted from the draft. */
	references: ComposeReference[];
};

export type ComposeSources = {
	validInTransaction(db: Database, source: ComposeSource): boolean;
	search(
		db: Database,
		source: ComposeSource,
		taskId: string,
		query: { text: string; from?: string; until?: string },
	): { id: string; at: string; role: string; excerpt: string }[];
	range(
		db: Database,
		source: ComposeSource,
		first: string,
		after?: string,
	): { items: ComposeMaterial[]; next: string | null };
	notes(
		db: Database,
		source: ComposeSource,
		limit: number,
	): { id: string; title: string; at: number; excerpt: string }[];
	note(db: Database, source: ComposeSource, id: string): ComposeMaterial | null;
	response(
		db: Database,
		source: ComposeSource,
		messageId: string,
	): ComposeResponse | null;
	validReferenceInTransaction(
		db: Database,
		source: ComposeSource,
		ref: ComposeReference,
	): boolean;
};

export type ComposeHost<Receipt> = {
	sources: ComposeSources;
	complete(
		input: {
			phase: "select" | "write";
			subject: string;
			deadline: number;
			attemptMs: number;
			profile: string;
			skills: readonly string[];
			data: unknown;
			schema: Record<string, unknown>;
			assertCurrent(db: Database): void;
		},
		signal: AbortSignal,
	): Promise<{ value: unknown; receipt: Receipt }>;
	acceptInTransaction(db: Database, receipt: Receipt): boolean;
	writeLocal(input: GeneratedInput, signal: AbortSignal): Promise<string>;
	hasLocal(id: string): boolean;
	forgetLocal(id: string): void;
	onArchiveFailureInTransaction?(
		db: Database,
		source: ComposeSource,
		archive: GeneratedReceipt["archive"],
	): void;
};

export type ComposeRequest = {
	source: ComposeSource;
	request: string;
	toolchainRevisionId: string;
	bindingRevisionId: string;
	profile: string;
	skills: readonly string[];
	deadline: number;
	attemptMs: number;
	modelCalls: number;
	searches: number;
	materials: { notes: number; historyPages: number; bytes: number };
};
