import { serve } from "../making";
import { lavaOf } from "./lava";

/** A volcano whose lava is asked for: its heights, and the number its wandering comes from. */
export type LavaOrder = { height: Float32Array; seed: number };

serve<LavaOrder, Uint8Array>(({ height, seed }) => {
	const made = lavaOf(height, seed);
	return { made, memory: [made.buffer] };
});
