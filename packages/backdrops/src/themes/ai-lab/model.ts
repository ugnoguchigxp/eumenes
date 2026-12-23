import {
	Float32BufferAttribute,
	LineSegments,
	Mesh,
	Points,
	type BufferGeometry,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/** The room's own shape (bake-ai-lab-room.ts), in the same frame as the model's, in metres. */
export async function parseLabRoom(bytes: ArrayBuffer) {
	const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
	const { scene } = await loader.parseAsync(bytes, "");
	scene.updateMatrixWorld();
	let shape: BufferGeometry | undefined;
	scene.traverse((part) => {
		if (!(part instanceof Mesh)) return;
		shape = part.geometry as BufferGeometry;
		// Whole numbers cannot hold metres: the places are written out before they are moved.
		const packed = shape.getAttribute("position");
		const metres = new Float32BufferAttribute(packed.count * 3, 3);
		for (let i = 0; i < packed.count; i++)
			metres.setXYZ(i, packed.getX(i), packed.getY(i), packed.getZ(i));
		shape.setAttribute("position", metres.applyMatrix4(part.matrixWorld));
		part.material.dispose();
	});
	if (!shape) throw new Error("AI lab room unavailable");
	shape.computeBoundingSphere();
	return shape;
}

/** Undo the per-layer packing from bake-ai-lab.ts once. The arm pivot, projection
 * animation and fog all use metres in the parent coordinate system. */
export async function parseLabModel(bytes: ArrayBuffer) {
	const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
	const { scene } = await loader.parseAsync(bytes, "");
	scene.traverse((part) => {
		if (!(
			part instanceof Mesh ||
			part instanceof Points ||
			part instanceof LineSegments
		))
			return;
		const geometry = part.geometry;
		const packed = geometry.getAttribute("_data");
		const position = geometry.getAttribute("position");
		const { palette, radiusStep } = part.userData;
		const color = new Float32BufferAttribute(packed.count * 3, 3);
		const radius = radiusStep
			? new Float32BufferAttribute(packed.count, 1)
			: null;
		for (let i = 0; i < packed.count; i++) {
			color.set(palette[packed.getX(i)], 3 * i);
			radius?.setX(i, packed.getY(i) * radiusStep);
		}
		geometry.setAttribute("color", color);
		if (radius) geometry.setAttribute("_radius", radius);
		geometry.deleteAttribute("_data");

		// Window coordinates are already full precision. Applying a transform
		// there could change which lights turn on in the city shader.
		if (!(position.array instanceof Int16Array)) return;
		const metres = new Float32BufferAttribute(position.count * 3, 3);
		for (let i = 0; i < position.count; i++) {
			metres.setXYZ(
				i,
				position.getX(i) * part.scale.x + part.position.x,
				position.getY(i) * part.scale.y + part.position.y,
				position.getZ(i) * part.scale.z + part.position.z,
			);
		}
		geometry.setAttribute("position", metres);
		part.position.set(0, 0, 0);
		part.scale.set(1, 1, 1);
		part.updateMatrix();
		geometry.computeBoundingBox();
		geometry.computeBoundingSphere();
	});
	return scene;
}
