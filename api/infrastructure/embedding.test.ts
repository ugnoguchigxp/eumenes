import { expect, test } from "bun:test";
import { embedInBatches } from "./embedding";

const space = {
	modelId: "fixture",
	revision: "1",
	artifactDigest: "digest",
	dimension: 1,
	embeddingSpace: { tokenizerDigest: "current", tokens: 10 },
};
const inputs = Array.from({ length: 65 }, (_, i) => i);

test("consumes each batch with its original inputs before requesting the next one", async () => {
	const equivalent = {
		...space,
		embeddingSpace: { tokens: 10, tokenizerDigest: "current" },
	};
	const steps: Array<[string, number, number]> = [];
	const pairs: Array<[number, number[]]> = [];
	const result = await embedInBatches(
		inputs,
		async (batch) => {
			steps.push(["embed", batch[0]!, batch.length]);
			return {
				space: batch[0] === 0 ? space : equivalent,
				vectors: batch.map((i) => [i]),
			};
		},
		(batch, { vectors }, expectedCount) => {
			steps.push(["consume", batch[0]!, expectedCount]);
			batch.forEach((item, index) => pairs.push([item, vectors[index]!]));
		},
	);
	expect(steps).toEqual([
		["embed", 0, 32],
		["consume", 0, 32],
		["embed", 32, 32],
		["consume", 32, 32],
		["embed", 64, 1],
		["consume", 64, 1],
	]);
	expect(pairs).toEqual(inputs.map((i) => [i, [i]]));
	expect(result).toBe(equivalent);
});

test("rejects a changed space before consuming that batch or requesting another", async () => {
	const other = {
		...space,
		embeddingSpace: { ...space.embeddingSpace, tokenizerDigest: "other" },
	};
	const requested: number[] = [];
	const consumed: number[] = [];
	await expect(
		embedInBatches(
			inputs,
			async (batch) => {
				requested.push(batch[0]!);
				return {
					space: batch[0] === 0 ? space : other,
					vectors: batch.map((i) => [i]),
				};
			},
			(batch) => consumed.push(...batch),
		),
	).rejects.toThrow("embedding_space_changed");
	expect(requested).toEqual([0, 32]);
	expect(consumed).toEqual(inputs.slice(0, 32));
});

test("returns no space for empty input or an unavailable batch", async () => {
	const requested: number[] = [];
	const consumed: number[] = [];
	const embed = async (batch: number[]) => {
		requested.push(batch[0]!);
		return batch[0] === 0 ? { space, vectors: batch.map((i) => [i]) } : null;
	};
	const consume = (batch: readonly number[]) => consumed.push(...batch);
	expect(await embedInBatches([], embed, consume)).toBeNull();
	expect(requested).toEqual([]);
	expect(consumed).toEqual([]);
	expect(await embedInBatches(inputs, embed, consume)).toBeNull();
	expect(requested).toEqual([0, 32]);
	expect(consumed).toEqual(inputs.slice(0, 32));
});
