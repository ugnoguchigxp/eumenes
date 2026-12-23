/**
 * From AI-Lab-LowPoly.blend at the fixed standard lens in src/themes/ai-lab/layout.json, run in this package:
 *   blender -b /path/to/AI-Lab-LowPoly.blend --python-exit-code 1 -P scripts/bake-ai-lab.py -- verification-reports/images/ai-lab
 *   bun scripts/bake-ai-lab.ts [source-directory] [output-directory]
 */
import {
	Document,
	NodeIO,
	Primitive,
	type Accessor,
	type vec3,
} from "@gltf-transform/core";
import {
	EXTMeshoptCompression,
	KHRMeshQuantization,
} from "@gltf-transform/extensions";
import { weldPrimitive } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const source = process.argv[2] ?? "verification-reports/images/ai-lab";
const destination = process.argv[3] ?? "src/themes/ai-lab/assets";
type Layer = { position: number[]; color: number[]; radius: number[] };

// Each layer needs only a few exact colours. Meshopt vertex streams use
// four-byte strides, with the first two bytes carrying palette index and radius.
function appearance({ color, radius }: Layer) {
	const palette: vec3[] = [];
	const radiusStep = Math.fround(Math.max(0, ...radius)) / 255;
	const data = new Uint8Array((color.length / 3) * 4);
	for (let i = 0; i < color.length; i += 3) {
		const r = Math.fround(color[i]!);
		const g = Math.fround(color[i + 1]!);
		const b = Math.fround(color[i + 2]!);
		let index = palette.findIndex(([x, y, z]) => x === r && y === g && z === b);
		if (index < 0) {
			index = palette.length;
			if (index >= 256) throw new Error("AI lab layer exceeds 256 colours");
			palette.push([r, g, b]);
		}
		const vertex = i / 3;
		data[4 * vertex] = index;
		if (radiusStep)
			data[4 * vertex + 1] = Math.round(
				Math.fround(radius[vertex]!) / radiusStep,
			);
	}
	return { palette, radiusStep, data };
}

// Save the inverse mapping on the mesh node, leaving its animated parent in metres.
function quantizePosition(position: Accessor) {
	const min = position.getMin([]);
	const max = position.getMax([]);
	const offset: vec3 = [0, 0, 0];
	const scale: vec3 = [1, 1, 1];
	for (let axis = 0; axis < 3; axis++) {
		offset[axis] = (min[axis]! + max[axis]!) / 2;
		scale[axis] = (max[axis]! - min[axis]!) / 65534 || 1;
	}
	position.setArray(
		Int16Array.from(position.getArray()!, (x, i) =>
			Math.round((x - offset[i % 3]!) / scale[i % 3]!),
		),
	);
	return { offset, scale };
}

const {
	origin,
	turn,
	centre,
	base,
	tanHalfWidth,
	pitch,
	layers,
}: {
	origin: vec3;
	turn: number;
	centre: vec3;
	base: vec3;
	tanHalfWidth: number;
	pitch: number;
	layers: Record<string, Layer>;
} = await Bun.file(`${source}/model.json`).json();
if (!origin || !base || !layers.servo || !layers.cable)
	throw new Error("Re-export the lab from Blender with the movable arm");
const doc = new Document();
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true);
const buffer = doc.createBuffer();
const scene = doc
	.createScene()
	.setExtras({ tanHalfWidth, pitch: Math.asin(pitch) });
// Blender's clockwise 2D angle has the opposite sign to Three's Y rotation.
const frame: [number, number, number, number] = [
	0,
	-Math.sin(turn / 2),
	0,
	Math.cos(turn / 2),
];
const city = doc
	.createNode("skyline")
	.setTranslation(origin)
	.setRotation(frame);
scene.addChild(city);
const sphere = doc
	.createNode("sphere")
	.setTranslation(centre)
	.setRotation(frame);
scene.addChild(sphere);
const arm = doc.createNode("arm").setTranslation(base).setRotation(frame);
scene.addChild(arm);
for (const [name, layer] of Object.entries(layers)) {
	const { palette, radiusStep, data } = appearance(layer);
	const mode = Primitive.Mode;
	const primitive = doc
		.createPrimitive()
		.setMode(
			layer.radius.length
				? mode.POINTS!
				: name === "links" || name === "cable"
					? mode.LINES!
					: mode.TRIANGLES!,
		)
		.setAttribute(
			"POSITION",
			doc
				.createAccessor()
				.setBuffer(buffer)
				.setType("VEC3")
				.setArray(new Float32Array(layer.position)),
		)
		.setAttribute(
			"_DATA",
			doc.createAccessor().setBuffer(buffer).setType("VEC4").setArray(data),
		);
	// Weld exact matches before quantization. Points keep their individual radii.
	weldPrimitive(primitive);
	const mesh = doc.createMesh(name).addPrimitive(primitive);
	const node = doc
		.createNode(name)
		.setMesh(mesh)
		.setExtras({ palette, radiusStep });
	// The city shader hashes the original window coordinates to pick lit rooms.
	if (name !== "windows") {
		const { offset, scale } = quantizePosition(
			primitive.getAttribute("POSITION")!,
		);
		node.setScale(scale).setTranslation(offset);
	}
	const parent =
		name === "servo" || name === "cable"
			? arm
			: name === "city" || name === "windows" || name === "stars"
				? city
				: sphere;
	parent.addChild(node);
}

await MeshoptEncoder.ready;
const io = new NodeIO()
	.registerExtensions([KHRMeshQuantization, EXTMeshoptCompression])
	.registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const avif = { quality: 60, effort: 4, chromaSubsampling: "4:4:4" } as const;
// Both exposures share the night image's glass and edge coverage.
const room = sharp(`${source}/night.png`);
const [model, day, night] = await Promise.all([
	io.writeBinary(doc),
	sharp(`${source}/day.png`).removeAlpha().avif(avif).toBuffer(),
	room.clone().avif(avif).toBuffer(),
]);
const original = await room.extractChannel("alpha").raw().toBuffer();
const encoded = await sharp(night).extractChannel("alpha").raw().toBuffer();
// Match the opacity correction in roomFragment. A different bake must not
// expose the desk or window frames to the outdoor weather pass.
if (original.some((a, i) => a === 255 && encoded[i]! < 240))
	throw new Error("AVIF alpha would let weather through the opaque interior");
await mkdir(destination, { recursive: true });
await Promise.all([
	Bun.write(`${destination}/outlook.glb`, model),
	Bun.write(`${destination}/day.avif`, day),
	Bun.write(`${destination}/night.avif`, night),
]);
console.log(`AI lab: ${model.length + day.length + night.length} bytes`);
