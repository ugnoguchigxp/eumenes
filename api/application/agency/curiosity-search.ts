import type { Database } from "bun:sqlite";
import type { Graph } from "eumenes-curiosity/graph";
import type {
	Embed,
	SearchIndex,
	SearchQuery,
	SearchResult,
} from "eumenes-curiosity/search";
import type { Embed as Provider } from "../../domains/larm";
import { curiosityStorage } from "../../domains/dialogue";
import { sha256Hex } from "../../infrastructure/digest";
import { embedInBatches } from "../../infrastructure/embedding";
import {
	vectorSpaceKey,
	type VectorSpaceShape,
} from "../../infrastructure/vector";
import type { GraphPorts } from "./curiosity-graph";

export type SearchPorts = {
	/** Grant for the entire captured slice. An entity focus grants no search access. */
	authorize(
		db: Database,
		conversationId: string,
		scope: Graph["scope"],
	): {
		version: string;
		allowEmbedding: boolean;
		/** Current, authorized display text keyed by proposition ID. */
		labels?: ReadonlyMap<string, string>;
	} | null;
	/** The role-aware embedding provider on the saved connection. */
	embed?: Provider;
};
export type GraphSearch = (
	conversationId: string,
	query: SearchQuery,
	signal?: AbortSignal,
) => Promise<SearchResult | null>;

function spaceKey(space: VectorSpaceShape) {
	return sha256Hex(vectorSpaceKey(space, "curiosity-proposition/v1"));
}

// Keep provider calls outside SQLite transactions. Only validated passage
// vectors may be committed, and only after the final authorization check.
function retrieval(
	provider: Provider,
	signal: AbortSignal,
	check: () => void,
	load: (space: string) => Map<string, number[]>,
) {
	let space: string | undefined;
	let dimension = 0;
	const pending = new Map<string, number[]>();
	const embed: Embed = async (texts, role) => {
		check();
		if (role === "query") {
			const result = await provider([...texts], role, signal);
			check();
			space = spaceKey(result.space);
			dimension = result.space.dimension;
			return { vectors: result.vectors, space, dimension };
		}
		if (!space) throw new Error("embedding_unavailable");
		const stored = load(space);
		const ids = texts.map((text) => sha256Hex(text));
		const missing = texts.flatMap((text, i) =>
			stored.has(ids[i]!) ? [] : [{ text, id: ids[i]! }],
		);
		await embedInBatches(
			missing,
			(batch) => {
				check();
				return provider(
					batch.map((row) => row.text),
					role,
					signal,
				);
			},
			(batch, result, count) => {
				check();
				if (
					spaceKey(result.space) !== space ||
					result.space.dimension !== dimension
				)
					throw new Error("embedding_space_changed");
				if (result.vectors.length !== count)
					throw new Error("invalid_embedding_batch");
				batch.forEach(({ id }, i) => {
					const vector = result.vectors[i]!;
					if (
						!Array.isArray(vector) ||
						vector.length !== dimension ||
						!vector.every(Number.isFinite)
					)
						throw new Error("invalid_embedding_vector");
					// Match the existing Eumenes float32 storage representation on both paths.
					pending.set(id, Array.from(new Float32Array(vector)));
				});
			},
			spaceKey,
		);
		return {
			space,
			dimension,
			vectors: ids.map((id) => stored.get(id) ?? pending.get(id)!),
		};
	};
	return {
		embed,
		pending,
		get space() {
			return space;
		},
	};
}

export async function createCuriositySearch(
	ports: GraphPorts,
	access: SearchPorts,
	capture: (
		db: Database,
	) => { current: { graph: Graph }; limits: { maxNodes: number } } | null,
) {
	const { createSearchIndex } = await import("eumenes-curiosity/search");
	let cached:
		{ key: string; conversationId: string; index: SearchIndex } | undefined;
	let lifetime = new AbortController();

	function snapshot(db: Database, conversationId: string, embedding: boolean) {
		if (ports.mode !== "active" || !conversationId.trim()) return null;
		const state = ports.availability(db);
		if (state?.enabled !== true || state.stopped !== false) return null;
		const view = capture(db);
		if (!view || view.current.graph.coverage !== "complete") return null;
		const { graph } = view.current;
		const grant = access.authorize(db, conversationId, graph.scope);
		if (!grant?.version.trim() || (embedding && !grant.allowEmbedding))
			return null;
		// Expiry can change answers without a different owner revision.
		const labels = new Map<string, string>();
		const contents = graph.nodes.map(({ id, status, answers }) => {
			const label = grant.labels?.get(id);
			if (label) labels.set(id, label);
			return [id, status, answers, label];
		});
		const key = sha256Hex(
			JSON.stringify([
				conversationId,
				grant.version,
				grant.allowEmbedding,
				graph.scope,
				graph.revision,
				view.limits.maxNodes,
				contents,
			]),
		);
		return { key, graph, labels };
	}

	const search: GraphSearch = async (conversationId, query, signal) => {
		if (signal?.aborted) return null;
		const embedding = query.mode !== "fulltext";
		const read = (db: Database) => snapshot(db, conversationId, embedding);
		const current = ports.store.readSnapshot(read);
		if (!current) {
			if (cached?.conversationId === conversationId) cached = undefined;
			// After restart there need not be an in-memory index for this grant.
			// Do not infer revocation from a paused or unavailable host.
			await ports.store.write((db) => {
				if (ports.mode !== "active" || !conversationId.trim()) return;
				const state = ports.availability(db);
				if (state?.enabled !== true || state.stopped !== false) return;
				const scope = ports.input(db)?.input.world.scope;
				if (!scope) return;
				const grant = access.authorize(db, conversationId, scope);
				if (!grant?.version.trim() || !grant.allowEmbedding)
					curiosityStorage.revoke(db, scope, conversationId);
			});
			return null;
		}
		const { key, graph, labels } = current;
		const part = { ...graph.scope, conversationId, snapshot: key };
		if (cached?.key !== key) {
			cached = {
				key,
				conversationId,
				index: createSearchIndex(graph, ({ id }) => labels.get(id)),
			};
		}
		const signals = [lifetime.signal, AbortSignal.timeout(ports.maxDurationMs)];
		if (signal) signals.push(signal);
		const turn = AbortSignal.any(signals);
		const stale = new Error("curiosity_search_invalidated");
		function guard(db: Database) {
			if (turn.aborted || read(db)?.key !== key) throw stale;
		}
		const check = () => ports.store.readSnapshot(guard);
		try {
			const provider =
				embedding && access.embed
					? retrieval(access.embed, turn, check, (space) =>
							ports.store.readSnapshot((db) => {
								guard(db);
								return curiosityStorage.vectors(db, part, space);
							}),
						)
					: undefined;
			const result = await cached.index.search(query, provider?.embed);
			await ports.store.write((db) => {
				guard(db);
				curiosityStorage.sync(
					db,
					part,
					provider?.space,
					provider?.pending ?? new Map(),
				);
			});
			check();
			return result;
		} catch (error) {
			if (cached?.key === key) cached = undefined;
			if (error === stale || turn.aborted) {
				await ports.store.write((db) =>
					curiosityStorage.invalidate(db, conversationId, key),
				);
				return null;
			}
			throw error;
		}
	};
	return {
		search,
		interrupt() {
			cached = undefined;
			lifetime.abort();
			lifetime = new AbortController();
		},
	};
}
