import type { Database } from "bun:sqlite";
import type { HostSourceState } from "eumenes-memory";
import { assertUserState } from "eumenes-memory/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { readSettings } from "../repository";
import type { CurationDeps } from "./curation-shared";

/** A finished result a screen observed (a game's end), written in the transaction that finished it. */
export type ObservedResult = {
	/** The registered source (its namespace in the evidence). */
	source: string;
	/** The result's id within the source (the saved revision). */
	id: string;
	ordinal: number;
	text: string;
};

/** The sources whose results memory keeps, with the label their evidence is shown under. */
export type ObservedSources = ReadonlyMap<string, string>;

export const isObservedSource = (sources: ObservedSources, namespace: string) =>
	sources.has(namespace);

/** Keeps an observed result as a personal fact standing on the result itself; only a registered source is taken. */
export function createObservedResultMemory(
	deps: Pick<CurationDeps, "atMs" | "ready" | "scoped">,
	sources: ObservedSources,
) {
	return (db: Database, input: ObservedResult) => {
		if (!sources.has(input.source))
			throw new Error("observed_source_unknown");
		if (!deps.ready() || !readSettings(db).enabled) return;
		const { text } = input;
		const digest = sha256Hex(text);
		const scope = deps.scoped(db, "memory.write");
		const ref = {
			namespace: input.source,
			kind: "result",
			id: input.id,
			representation: "text",
			revision: `sha256:${digest}`,
			digest,
		};
		const source: HostSourceState = {
			...ref,
			principal: scope.access.principal,
			scopeKey: scope.scopeKey,
			status: "available",
			content: text,
			ordinal: input.ordinal,
		};
		const result = assertUserState(db, {
			...scope,
			clock: { atMs: deps.atMs() },
			kind: "personal_fact",
			subject: "self",
			semanticKey: `${input.source}.result.${input.id}`,
			value: { text, polarity: "affirmed" },
			origin: "agent_inferred",
			sources: [source],
			evidence: [
				{
					source: {
						...ref,
						range: { startByte: 0, endByte: Buffer.byteLength(text) },
					},
					quote: text,
				},
			],
		});
		if (result.status !== "applied" && result.status !== "unchanged")
			throw new Error(`${input.source}_result_memory_failed`);
	};
}
