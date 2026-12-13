import { expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	createCapabilities,
	migrations,
	type VectorSpace,
} from "../../domains/capabilities";
import { openStore } from "../../infrastructure/sqlite";
import { offlineBundleHost } from "./toolchain-adapters";
import { createVectorRefresh } from "./toolchain-vectors";

test("publishes a complete toolchain index without reusing legacy or other-space vectors", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-embedding-index-"));
	const store = openStore(join(dir, "db"), migrations);
	try {
		const caps = createCapabilities(store, new Set(["image", "music"]), {
			bundleHost: offlineBundleHost,
		});
		await caps.seed();
		const unknown: VectorSpace = {
			modelId: "same-model",
			revision: "same-revision",
			artifactDigest: "same-artifact",
			dimension: 512,
		};
		const space = { ...unknown, embeddingSpace: { tokenizerDigest: "one" } };
		const other = { ...space, embeddingSpace: { tokenizerDigest: "two" } };
		const unit = (dimension: number) => [1, ...Array(dimension - 1).fill(0)];
		const legacy = { ...unknown, dimension: 384 };
		for (const old of [legacy, unknown, other]) {
			await store.write((db) => {
				const pending = caps.pendingToolchainVectorsInTransaction(db, old);
				caps.saveToolchainVectorsInTransaction(
					db,
					old,
					pending.map((row) => ({
						...row,
						vector: unit(old.dimension),
					})),
				);
			});
		}
		const missing = () =>
			store.read((db) => caps.pendingToolchainVectorsInTransaction(db, space))
				.length;
		const initial = missing();
		expect(initial).toBeGreaterThan(32);
		let calls = 0;
		let changeSpace = true;
		const refresh = createVectorRefresh(store, caps, async (texts) => ({
			space: changeSpace && ++calls === 3 ? other : space,
			vectors: texts.map(() => unit(space.dimension)),
		}));
		const search = () =>
			store.read((db) =>
				caps.toolchainCandidatesInTransaction(db, {
					text: "日本語の依頼",
					vector: { space, values: unit(space.dimension) },
					available: () => true,
					strict: true,
				}),
			);
		expect(search()).toEqual([]);
		expect(await refresh.refresh()).toBeUndefined();
		expect(missing()).toBe(initial);
		expect(search()).toEqual([]);
		changeSpace = false;
		expect(await refresh.refresh()).toEqual(space);
		expect(missing()).toBe(0);
		expect(search().length).toBeGreaterThan(0);
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("draft embedding keeps input order and checks space before vector count", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-embedding-draft-"));
	const store = openStore(join(dir, "db"), []);
	const timeout = spyOn(AbortSignal, "timeout");
	try {
		const caps = createCapabilities(store);
		const space: VectorSpace = {
			modelId: "test-embed",
			revision: "1",
			artifactDigest: "digest",
			dimension: 1,
		};
		const other = { ...space, revision: "2" };
		const texts = Array.from({ length: 33 }, (_, index) => String(index));
		const vectors = texts.map((text) => [Number(text)]);
		const calls: string[][] = [];
		const queries: Array<{ texts: string[]; signal: AbortSignal }> = [];
		const controller = new AbortController();
		const cancelled = new Error("cancelled");
		let tail = { space, vectors: [[32]] };
		const refresh = createVectorRefresh(
			store,
			caps,
			async (batch, type, signal) => {
				if (type === "query") {
					queries.push({ texts: batch, signal });
					throw new Error("provider_error");
				}
				calls.push(batch);
				return batch.length === 32
					? { space, vectors: batch.map((text) => [Number(text)]) }
					: tail;
			},
		);
		const disabled = createVectorRefresh(store, caps);
		expect(await disabled.embedPassages(texts)).toBeUndefined();
		expect(
			await disabled.embedQuery("query", controller.signal),
		).toBeUndefined();
		expect(await refresh.embedPassages([])).toBeUndefined();
		expect(await refresh.embedQuery(" \t", controller.signal)).toBeUndefined();
		expect(calls).toEqual([]);
		expect(await refresh.embedPassages(texts)).toEqual({ space, vectors });
		expect(calls).toEqual([texts.slice(0, 32), ["32"]]);
		expect(timeout.mock.calls).toEqual([[30_000], [30_000]]);
		tail = { space: other, vectors: [] };
		await expect(refresh.embedPassages(texts)).rejects.toThrow(
			"embedding_space_changed",
		);
		tail = { space, vectors: [] };
		await expect(refresh.embedPassages(texts)).rejects.toThrow(
			"invalid_embedding_result",
		);
		controller.abort(cancelled);
		await expect(refresh.embedQuery("query", controller.signal)).rejects.toBe(
			cancelled,
		);
		expect(queries.map(({ texts }) => texts)).toEqual([["query"]]);
		expect(queries[0]?.signal).not.toBe(controller.signal);
		expect(queries[0]?.signal.reason).toBe(cancelled);
		expect(timeout.mock.calls.at(-1)).toEqual([2500]);
	} finally {
		timeout.mockRestore();
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
