/**
 * From the approved seated camera in AI-Lab-LowPoly.blend:
 *   blender -b /path/to/AI-Lab-LowPoly.blend --python-exit-code 1 -P scripts/bake-ai-lab.py -- verification-reports/images/ai-lab
 *   bun scripts/bake-ai-lab.ts
 * The GLB keeps the original sky line, window lights, neural network and satellites in metres.
 */
import { Document, NodeIO, Primitive } from "@gltf-transform/core";
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const source = "verification-reports/images/ai-lab";
const destination = "web/public/ai-lab";
await mkdir(destination, { recursive: true });
const {
	centre,
	base,
	tanHalfWidth,
	pitch,
	layers,
}: {
	centre: [number, number, number];
	base: [number, number, number];
	tanHalfWidth: number;
	pitch: number;
	layers: Record<
		string,
		{ position: number[]; color: number[]; radius: number[] }
	>;
} = await Bun.file(`${source}/model.json`).json();
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc
	.createScene()
	.setExtras({ tanHalfWidth, pitch: Math.asin(pitch) });
const sphere = doc.createNode("sphere").setTranslation(centre);
scene.addChild(sphere);
const arm = doc.createNode("arm").setTranslation(base);
scene.addChild(arm);
for (const [name, { position, color, radius }] of Object.entries(layers)) {
	const attribute = (values: number[], type: "VEC3" | "SCALAR") =>
		doc
			.createAccessor()
			.setBuffer(buffer)
			.setType(type)
			.setArray(new Float32Array(values));
	const mode = Primitive.Mode;
	const primitive = doc
		.createPrimitive()
		.setMode(
			radius.length
				? mode.POINTS!
				: name === "links" || name === "cable"
					? mode.LINES!
					: mode.TRIANGLES!,
		)
		.setAttribute("POSITION", attribute(position, "VEC3"))
		.setAttribute("COLOR_0", attribute(color, "VEC3"));
	if (radius.length)
		primitive.setAttribute("_RADIUS", attribute(radius, "SCALAR"));
	const mesh = doc.createMesh(name).addPrimitive(primitive);
	const parent =
		name === "servo" || name === "cable"
			? arm
			: name === "city" || name === "windows" || name === "stars"
				? scene
				: sphere;
	parent.addChild(doc.createNode(name).setMesh(mesh));
}
await new NodeIO().write(`${destination}/outlook.glb`, doc);
// The view never moves. The two exposures share the glazing and edge coverage.
await sharp(`${source}/night.png`)
	.webp({ quality: 92, alphaQuality: 80, effort: 6 })
	.toFile(`${destination}/night.webp`);
await sharp(`${source}/day.png`)
	.removeAlpha()
	.webp({ quality: 91, effort: 6 })
	.toFile(`${destination}/day.webp`);
