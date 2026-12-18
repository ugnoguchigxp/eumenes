import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { WebNoteTurn } from "./index";

const handle = z.string().regex(/^[A-Za-z0-9._:@-]{1,128}$/);
export const discoveryHandles = z.strictObject({
	operationId: z.string().regex(/^investigate:[0-9a-f]{40}$/),
	propositionId: z.hash("sha256"),
	methodRef: z.hash("sha256"),
	version: handle,
	publicRef: handle,
});
export type DiscoveryHandles = z.infer<typeof discoveryHandles>;

// Only the catalog owner supplies outgoing text. The model can select a
// handle, never an arbitrary request, quoted memory, URL or conversation.
export const publicEntry = z.strictObject({
	publicRef: handle,
	version: handle,
	observation: handle,
	title: z.string().trim().min(1).max(200),
	request: z.string().trim().min(1).max(8000),
	cost: z.int().min(0),
	durationMs: z.int().positive().max(90000),
	validUntil: z.int().positive(),
	toolchainRevisionId: handle,
	bindingRevisionId: handle,
});
export type PublicEntry = z.infer<typeof publicEntry>;
export type PublicGrant = Omit<
	PublicEntry,
	"request" | "toolchainRevisionId" | "bindingRevisionId"
>;
export type DiscoverySource = {
	origin: "discovery";
	runId: string;
	handles: DiscoveryHandles;
	entryHash: string;
	maxCost: number;
	deadline: number;
};

/** Only a backend with an enforceable per-request cap may implement this.
 * The ordinary unbounded Codex turn is deliberately not a fallback. */
export type PublicResearchProvider = {
	entriesInTransaction(db: Database): readonly PublicEntry[];
	authorizeInTransaction(db: Database, input: DiscoveryHandles): boolean;
	turn(
		input: Parameters<WebNoteTurn>[0] & {
			maxCost: number;
			deadline: number;
			idempotencyKey: string;
		},
	): ReturnType<WebNoteTurn>;
};
