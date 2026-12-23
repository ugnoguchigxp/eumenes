import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	DataUtils,
	Matrix4,
	Texture,
	TextureLoader,
	Vector3,
	type BufferGeometry,
} from "three";
import { vi } from "bun:test";
import { creatures, type CreatureId } from "../src/parts/creatures/kinds";
import { readCreature, type Rig } from "../src/parts/creatures/load";
import { bakePoses } from "../src/parts/creatures/poses";

export const folder = join(
	import.meta.dirname,
	"../src/parts/creatures/assets",
);
export const bytesOf = (id: CreatureId) =>
	new Uint8Array(readFileSync(`${folder}/${id}.glb`));

/** A creature read from its file as a theme reads it, but for its pictures: no image ever loads here, so empty ones stand in. */
export async function creatureOf(id: CreatureId, opens = true) {
	const pictures = vi
		.spyOn(TextureLoader.prototype, "load")
		.mockImplementation((_url, onLoad, _onProgress, onError) => {
			const picture = new Texture() as ReturnType<TextureLoader["load"]>;
			if (opens) onLoad?.(picture);
			else onError?.(new Error("no picture"));
			return picture;
		});
	try {
		return await readCreature(id, bytesOf(id).buffer);
	} finally {
		pictures.mockRestore();
	}
}

/** One bone's matrix in the poses' numbers. */
export function matrixIn(
	{ data, width }: ReturnType<typeof bakePoses>,
	row: number,
	bone: number,
) {
	const at = (row * width + bone * 3) * 4;
	const n = Array.from(data.subarray(at, at + 12), DataUtils.fromHalfFloat);
	return new Matrix4().set(
		...(n as [
			number,
			number,
			number,
			number,
			number,
			number,
			number,
			number,
			number,
			number,
			number,
			number,
		]),
		0,
		0,
		0,
		1,
	);
}

/** Where a shape's corners are in one row of the poses, as the shader (creatures/glsl.ts) puts them. */
export function cornersIn(
	shape: BufferGeometry,
	poses: ReturnType<typeof bakePoses>,
	row: number,
) {
	const [position, index, weight] = ["position", "skinIndex", "skinWeight"].map(
		(name) => shape.getAttribute(name),
	);
	const matrices = Array.from({ length: poses.width / 3 }, (_, bone) =>
		matrixIn(poses, row, bone),
	);
	return Array.from({ length: position!.count }, (_, i) => {
		const from = new Vector3().fromBufferAttribute(position!, i);
		const to = new Vector3();
		for (let k = 0; k < 4; k++) {
			const w = weight!.getComponent(i, k);
			if (w)
				to.addScaledVector(
					from.clone().applyMatrix4(matrices[index!.getComponent(i, k)]!),
					w,
				);
		}
		return to;
	});
}

export const posesOf = (id: CreatureId, rig: Rig) =>
	bakePoses(rig, creatures[id].clips);
