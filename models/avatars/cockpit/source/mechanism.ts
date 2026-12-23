import { work } from "./compact";
import assert from "node:assert/strict";
import { join } from "node:path";
const bytes = Buffer.from(
	await Bun.file(join(work, "cockpit.glb")).arrayBuffer(),
);
const len = bytes.readUInt32LE(12);
const src = JSON.parse(bytes.subarray(20, 20 + len).toString());
const nodeName = (id: number) => src.nodes[id].name;
const get = (id: number) => {
	const a = src.accessors[id];
	assert(a.componentType === 5126);
	const offset =
		28 +
		len +
		(src.bufferViews[a.bufferView].byteOffset ?? 0) +
		(a.byteOffset ?? 0);
	const size = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
	return Array.from(
		new Float32Array(bytes.buffer, bytes.byteOffset + offset, a.count * size),
	);
};
const hues = new Map(
	src.materials.map((m) => [
		Number(m.name.slice(0, 2)),
		m.pbrMetallicRoughness.baseColorFactor.map((x) => Math.round(x * 255)),
	]),
);
for (const [k, v] of Object.entries({
	15: [1, 6, 11],
	16: [52, 245, 255],
	17: [5, 129, 157],
	18: [3, 39, 50],
	19: [255, 98, 3],
	20: [255, 231, 116],
}))
	hues.set(+k, [...v, 255]);
const fixed = ["Deck", "Console", "Seat", "Uprights", "Column"];
const tidy = (n: number[]) => n?.map((x) => Math.round(x * 1e8) / 1e8);
export { src, nodeName, get, hues, fixed, tidy };
