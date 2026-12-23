/**
 * The shape of the AI lab's room, which the visions paint anew (src/parts/vision); the lab itself
 * shows only its picture (bake-ai-lab.ts). Run in this package:
 *   blender -b /path/to/AI-Lab-LowPoly.blend --python-exit-code 1 -P scripts/bake-ai-lab.py -- verification-reports/images/ai-lab room
 *   bun scripts/bake-ai-lab-room.ts [source-directory] [output-directory]
 */
import { Document, NodeIO } from "@gltf-transform/core";
import {
	EXTMeshoptCompression,
	KHRMeshQuantization,
} from "@gltf-transform/extensions";
import { MeshoptEncoder } from "meshoptimizer";

const source = process.argv[2] ?? "verification-reports/images/ai-lab";
const destination = process.argv[3] ?? "src/themes/ai-lab/assets";
const corners = new Float32Array(
	await Bun.file(`${source}/room.f32`).arrayBuffer(),
);
if (!corners.length || corners.length % 9)
	throw new Error("Export the room from Blender first");

const bounds = [0, 1, 2].map((axis) => {
	let low = Infinity;
	let high = -Infinity;
	for (let i = axis; i < corners.length; i += 3) {
		low = Math.min(low, corners[i]!);
		high = Math.max(high, corners[i]!);
	}
	return { middle: (low + high) / 2, step: (high - low) / 65534 };
});
// Corners that fall on the same quarter of a millimetre are one.
const known = new Map<string, number>();
const places: number[] = [];
const index = Uint32Array.from({ length: corners.length / 3 }, (_, i) => {
	const place = bounds.map(({ middle, step }, axis) =>
		Math.round((corners[3 * i + axis]! - middle) / step),
	);
	const key = place.join();
	let at = known.get(key);
	if (at === undefined) {
		at = known.size;
		known.set(key, at);
		places.push(...place);
	}
	return at;
});
await MeshoptEncoder.ready;
const [order, count] = MeshoptEncoder.reorderMesh(index, true, true);
const sorted = new Int16Array(count * 3);
order.forEach((to, from) => {
	if (to < count) sorted.set(places.slice(3 * from, 3 * from + 3), 3 * to);
});

const doc = new Document();
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true);
const buffer = doc.createBuffer();
const shape = doc
	.createPrimitive()
	.setAttribute(
		"POSITION",
		doc.createAccessor().setBuffer(buffer).setType("VEC3").setArray(sorted),
	)
	.setIndices(doc.createAccessor().setBuffer(buffer).setArray(index));
const [x, y, z] = bounds;
doc
	.createScene()
	.addChild(
		doc
			.createNode("room")
			.setMesh(doc.createMesh("room").addPrimitive(shape))
			.setTranslation([x!.middle, y!.middle, z!.middle])
			.setScale([x!.step, y!.step, z!.step]),
	);
const bytes = await new NodeIO()
	.registerExtensions([KHRMeshQuantization, EXTMeshoptCompression])
	.registerDependencies({ "meshopt.encoder": MeshoptEncoder })
	.writeBinary(doc);
await Bun.write(`${destination}/room.glb`, bytes);
console.log(
	`AI lab room: ${index.length / 3} triangles, ${count} places, ${bytes.length} bytes`,
);
