import type { Database } from "bun:sqlite";
import type { Graph } from "eumenes-curiosity/graph";
import type { Embed, SearchIndex } from "eumenes-curiosity/search";
import { curiosityStorage } from "../../domains/dialogue";
import type { Embed as Provider } from "../../domains/larm";
import { sha256Hex } from "../../infrastructure/digest";
import { embedInBatches } from "../../infrastructure/embedding";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { vectorSpaceKey } from "../../infrastructure/vector";
import { fingerprint } from "./curiosity-material";

export type DiscoveryEmbedding = {
	embed: Provider;
	route: string;
	store: Pick<SqliteStore, "readSnapshot" | "write">;
	current(db: Database): boolean;
};

export async function searchDiscovery(
	index: SearchIndex,
	graph: Graph,
	control: string,
	text: string,
	provider: DiscoveryEmbedding,
	turn: AbortSignal,
) {
	const { store, route } = provider;
	const signal = AbortSignal.any([turn, AbortSignal.timeout(8_000)]);
	const part = {
		...graph.scope,
		// This partition is the existing owner-wide, idle-only discovery view.
		conversationId: "agency:discovery",
		snapshot: fingerprint([control, route, graph.revision, graph.nodes]),
	};
	const stale = new Error("curiosity_search_invalidated");
	const guard = (db: Database) => {
		turn.throwIfAborted();
		if (!provider.current(db)) throw stale;
	};
	const check = () => store.readSnapshot(guard);
	const passages = new Map<string, number[]>();
	let space: string | undefined;
	let dimension = 0;
	const embed: Embed = async (texts, role) => {
		check();
		if (role === "query") {
			const batch = await provider.embed([...texts], role, signal);
			check();
			space = vectorSpaceKey(batch.space, "curiosity-discovery/v1");
			dimension = batch.space.dimension;
			return { vectors: batch.vectors, space, dimension };
		}
		if (!space) throw Error("embedding_unavailable");
		const expected = space;
		const stored = store.readSnapshot((db) => {
			guard(db);
			return curiosityStorage.vectors(db, part, expected);
		});
		const ids = texts.map((value) => sha256Hex(value));
		const missing = texts.flatMap((value, i) =>
			stored.has(ids[i]!) ? [] : [{ value, id: ids[i]! }],
		);
		await embedInBatches(
			missing,
			(batch) => {
				check();
				return provider.embed(
					batch.map((row) => row.value),
					role,
					signal,
				);
			},
			(batch, result, count) => {
				check();
				if (
					vectorSpaceKey(result.space, "curiosity-discovery/v1") !== expected ||
					result.space.dimension !== dimension
				)
					throw Error("embedding_space_changed");
				if (result.vectors.length !== count)
					throw Error("invalid_embedding_batch");
				batch.forEach(({ id }, i) => {
					const vector = result.vectors[i]!;
					if (vector.length !== dimension || !vector.every(Number.isFinite))
						throw Error("invalid_embedding_vector");
					passages.set(id, Array.from(new Float32Array(vector)));
				});
			},
			(value) => vectorSpaceKey(value, "curiosity-discovery/v1"),
		);
		return {
			space: expected,
			dimension,
			vectors: ids.map((id) => stored.get(id) ?? passages.get(id)!),
		};
	};
	try {
		const result = await index.search(
			{ mode: "hybrid", text, limit: 16 },
			embed,
		);
		signal.throwIfAborted();
		await store.write((db) => {
			guard(db);
			signal.throwIfAborted();
			curiosityStorage.sync(db, part, space, passages);
		});
		check();
		return result;
	} catch {
		// Provider errors preserve the existing local search. Cancellation and
		// loss of authority reject the entire in-flight decision.
		check();
		return null;
	}
}
