import type { Database } from "bun:sqlite";
import type { HostSourceState } from "eumenes-memory";
import { assertUserState, type StateItem } from "eumenes-memory/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { readSettings } from "../repository";
import type { CurationDeps } from "./curation-shared";
import { listAllState } from "./state-snapshot";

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

export type ObservedResultVisibility = (
	db: Database,
	source: string,
	resultId: string,
) => boolean;

export function observedResultAccess(
	observedSources: ObservedSources,
	scoped: CurationDeps["scoped"],
	resultVisible?: ObservedResultVisibility,
) {
	const visible = (db: Database, item: StateItem) =>
		!resultVisible ||
		item.evidence.every(
			(ref) =>
				ref.kind !== "result" ||
				!observedSources.has(ref.namespace) ||
				resultVisible(db, ref.namespace, ref.id),
		);
	return {
		visible,
		stateItems(
			db: Database,
			includeInactive: boolean,
			purpose = "memory.read",
			suppressed: "mark" | "omit" = "mark",
		) {
			const result = listAllState(db, {
				...scoped(db, purpose),
				includeInactive,
				suppressed,
			});
			if (result.status !== "ok") throw new Error("memory_blocked");
			return result.items.filter((item) => visible(db, item));
		},
		/** Revocation needs exact scoped identities even with learning off and after visibility was withdrawn. */
		observedResultItemsInTransaction(db: Database, source: string) {
			if (!observedSources.has(source)) return [];
			const result = listAllState(db, {
				...scoped(db, "memory.list"),
				includeInactive: true,
			});
			if (result.status !== "ok") throw new Error("memory_unavailable");
			return result.items.flatMap((item) =>
				item.evidence
					.filter((ref) => ref.namespace === source && ref.kind === "result")
					.map((ref) => ({ itemId: item.itemId, resultId: ref.id })),
			);
		},
	};
}

/** Keeps an observed result as a personal fact standing on the result itself; only a registered source is taken. */
export function createObservedResultMemory(
	deps: Pick<CurationDeps, "atMs" | "ready" | "scoped"> & {
		observedSources: ObservedSources;
	},
) {
	return (db: Database, input: ObservedResult) => {
		if (!deps.observedSources.has(input.source))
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
