import type { Database } from "bun:sqlite";
import type { HostSourceState } from "eumenes-memory";
import { assertUserState, type StateItem } from "eumenes-memory/sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { readSettings, inheritMarks } from "../repository";
import type { CurationDeps } from "./curation-shared";
import { listAllState } from "./state-snapshot";

/** A finished result a screen observed (a game's end), written in the transaction that finished it. */
export type ObservedResult = {
	/** The registered source (its namespace in the evidence). */
	source: string;
	/** The result's id within the source (the saved revision). */
	id: string;
	ordinal: number;
	/** The source owns a series of results for the same work. */
	replacePrevious?: boolean;
	text: string;
};

/** The sources whose results memory keeps, with the label their evidence is shown under. */
export type ObservedSources = ReadonlyMap<string, string>;

export function isRetiredResult(
	item: StateItem,
	observed: (namespace: string) => boolean,
) {
	return (
		item.origin === "agent_inferred" &&
		item.evidence.some(
			(ref) => ref.kind === "result" && observed(ref.namespace),
		)
	);
}

type Listing = ReturnType<typeof listAllState>;
type ListInput = Parameters<typeof listAllState>[1];

/**
 * The listing as last read, for as long as nothing has been written. One reading of the notes asks for it
 * once a note, and each time it is the whole of the state. Only where `data_version` tells of every write:
 * on a connection that never writes itself (a rollback there would go unnoticed).
 */
function createListings() {
	const kept = new WeakMap<
		Database,
		{ version: number; listings: Map<string, Listing> }
	>();
	return (db: Database, input: ListInput): Listing => {
		const { version, written } = db
			.query<{ version: number; written: number }, []>(
				"SELECT data_version AS version, total_changes() AS written FROM pragma_data_version",
			)
			.get()!;
		if (written || !db.inTransaction) return listAllState(db, input);
		let now = kept.get(db);
		if (now?.version !== version) {
			now = { version, listings: new Map() };
			kept.set(db, now);
		}
		const key = JSON.stringify(input);
		const listing = now.listings.get(key) ?? listAllState(db, input);
		now.listings.set(key, listing);
		return listing;
	};
}

export function observedResultAccess(
	observedSources: ObservedSources,
	scoped: CurationDeps["scoped"],
) {
	const listing = createListings();
	return {
		stateItems(
			db: Database,
			includeInactive: boolean,
			purpose = "memory.read",
			suppressed: "mark" | "omit" = "mark",
		) {
			const result = listing(db, {
				...scoped(db, purpose),
				includeInactive,
				suppressed,
			});
			if (result.status !== "ok") throw new Error("memory_blocked");
			return purpose === "memory.maintenance"
				? [...result.items]
				: result.items.filter(
						(item) =>
							!isRetiredResult(item, (namespace) =>
								observedSources.has(namespace),
							),
					);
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
		const semanticKey = `${input.source}.result.${input.id}`;
		let previous: StateItem | undefined;
		if (input.replacePrevious) {
			const listed = listAllState(db, { ...scope, includeInactive: false });
			if (listed.status !== "ok") throw Error("memory_blocked");
			previous = listed.items.find(
				(item) =>
					item.subject === "self" &&
					item.kind === "personal_fact" &&
					item.semanticKey === semanticKey &&
					item.status === "active",
			);
			// A manually confirmed or edited fact no longer belongs to the app.
			if (
				previous &&
				(previous.origin !== "agent_inferred" ||
					!previous.evidence.length ||
					previous.evidence.some(
						(e) =>
							e.kind !== "result" ||
							e.namespace !== input.source ||
							e.id !== input.id,
					) ||
					previous.value.text === text)
			)
				return;
		}
		const result = assertUserState(db, {
			...scope,
			clock: { atMs: deps.atMs() },
			kind: "personal_fact",
			subject: "self",
			semanticKey,
			...(previous
				? { replaces: { itemId: previous.itemId, revision: previous.revision } }
				: {}),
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
		if (result.status === "applied" && previous)
			inheritMarks(db, [previous.itemId], result.item.itemId);
		if (result.status !== "applied" && result.status !== "unchanged")
			throw new Error(`${input.source}_result_memory_failed`);
	};
}
