import {
	BufferGeometry,
	Mesh,
	type InstancedBufferGeometry,
	type ShaderMaterial,
} from "three";
import { STRIDE } from "../megacity/kinds";
import { instanced, rowsOf, type Seen } from "../megacity/town";
import type { RingBlock } from "./planting";

/** One of the ring's own lists, of all the blocks there are, as one mesh: `unit` in the place of each row, in `look`. */
export function createGathered(
	list: "panes" | "airy" | "airyRounds" | "bubbles" | "ponds",
	unit: BufferGeometry,
	look: ShaderMaterial,
) {
	const mesh = new Mesh<BufferGeometry, ShaderMaterial>(
		new BufferGeometry(),
		look,
	);
	mesh.frustumCulled = false;
	/** Written anew as one walks. */
	let rows = rowsOf([]);
	return {
		mesh,
		put(blocks: readonly RingBlock[], { base }: Seen) {
			const from = blocks[0]?.origin ?? [0, 0];
			const total = blocks.reduce((sum, block) => sum + block[list].length, 0);
			mesh.visible = total > 0;
			if (!mesh.visible) return;
			if (total > rows.array.length) {
				mesh.geometry.dispose();
				rows = rowsOf(
					Array.from(
						{ length: Math.ceil((total / STRIDE) * 1.5) * STRIDE },
						() => 0,
					),
				);
				mesh.geometry = instanced(unit, rows);
			}
			let at = 0;
			for (const block of blocks) {
				rows.array.set(block[list], at);
				const end = at + block[list].length;
				for (; at < end; at += STRIDE)
					rows.array[at]! += block.origin[0] - from[0];
			}
			rows.needsUpdate = true;
			(mesh.geometry as InstancedBufferGeometry).instanceCount = total / STRIDE;
			mesh.position.set(from[0] - base[0], 0, from[1] - base[1]);
		},
		dispose() {
			mesh.geometry.dispose();
			look.dispose();
		},
	};
}
