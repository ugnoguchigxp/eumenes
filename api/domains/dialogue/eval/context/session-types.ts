import type { SqliteStore } from "../../../../infrastructure/sqlite";
import type { ToolchainCard } from "../../../capabilities";
import type { ContinuityService } from "../../../continuity";
import type {
	ConversationService,
	UtteranceToolCall,
} from "../../../conversation";
import type { DialogueInference } from "../../../inference";
import type { MemoryService } from "../../../memory";
import type { GenerateInput } from "../../service/context";

export const CONVERSATION_ID = "main";
/** The user message every State item of a seed stands on (no run owns it, so no history shows it). */
export const SEED_SOURCE_MESSAGE = "seed-source";
/** The earliest time a seed uses when it names none. */
export const DEFAULT_START = "2026-10-13T00:00:00.000Z";

/** What the session needs from the host: real services on a temp store. */
export interface SeedWiring {
	snapshot: NonNullable<DialogueInference["snapshotInTransaction"]>;
	store: SqliteStore;
	conversation: ConversationService;
	continuity: ContinuityService;
	memory: MemoryService;
	/** Moves the clock of the services: items, notes and runs carry the time the seed says. */
	setNow(iso: string): void;
	now(): string;
	close(): Promise<void>;
}

/** A toolchain as the eval shows it where the product would read its registered card. */
export type EvalCard = Pick<ToolchainCard, "id" | "title" | "summary"> & {
	useWhen: string[];
};

export type Persona = {
	agentName: string;
	userName: string;
	persona: "butler" | "maid" | "strategist" | "sage";
};

/** The cut a generation's prepare placed: the recent conversation starts after `seq`. */
export type Cut = { seq: number; reason: string | null };

export type Generated = {
	runId: string;
	input: GenerateInput;
	/** The cut this generation's prepare moved, or null when it stayed. */
	cut: Cut | null;
};

/** What a generation left in the log once it was adopted (the settle step of the product, in outline). */
export type Reply = {
	/** Facts the generation's actions wrote before it spoke (`acted` events). */
	acted?: Array<{ fields: Record<string, unknown>; by?: "agent" | "host" }>;
	text?: string;
	origin?: "reply" | "report" | "announcement";
	about?: string[];
	heard?: "full" | "partial" | "none";
	deliveredText?: string;
	/** The searches and hand-overs of the turn, as the product keeps them with the agent's utterance (P1). */
	toolCalls?: UtteranceToolCall[];
};
