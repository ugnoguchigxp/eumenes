import { vectorSpaceKey, type VectorSpaceShape } from "./vector";

const BATCH_SIZE = 32;

type EmbeddingBatch = { vectors: number[][]; space: VectorSpaceShape };
type SpaceKey = (space: VectorSpaceShape) => string;

export function assertSameEmbeddingSpace(
	space: VectorSpaceShape,
	other: VectorSpaceShape,
	spaceKey: SpaceKey = vectorSpaceKey,
): void {
	if (spaceKey(space) !== spaceKey(other))
		throw new Error("embedding_space_changed");
}

/**
 * Run batches in input order and consume each one after its space check.
 * Returns null for empty input or when a batch cannot be embedded.
 */
export async function embedInBatches<T>(
	items: readonly T[],
	embedBatch: (batch: T[]) => Promise<EmbeddingBatch | null>,
	consumeBatch: (
		batch: readonly T[],
		result: EmbeddingBatch,
		expectedCount: number,
	) => void,
	spaceKey: SpaceKey = vectorSpaceKey,
): Promise<VectorSpaceShape | null> {
	let space: VectorSpaceShape | null = null;
	for (let start = 0; start < items.length; start += BATCH_SIZE) {
		const batch = items.slice(start, start + BATCH_SIZE);
		const result = await embedBatch(batch);
		if (result === null) return null;
		if (space) assertSameEmbeddingSpace(space, result.space, spaceKey);
		consumeBatch(batch, result, Math.min(BATCH_SIZE, items.length - start));
		space = result.space;
	}
	return space;
}
