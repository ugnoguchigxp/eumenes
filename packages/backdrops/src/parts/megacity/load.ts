import {
	Float32BufferAttribute,
	Mesh,
	Vector3,
	type BufferGeometry,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { propNames, type PropName } from "./kinds";

const files: Record<PropName, URL> = {
	cooler: new URL("./assets/cooler.glb?no-inline", import.meta.url),
	pod: new URL("./assets/pod.glb?no-inline", import.meta.url),
	lamp: new URL("./assets/lamp.glb?no-inline", import.meta.url),
	vending: new URL("./assets/vending.glb?no-inline", import.meta.url),
	stall: new URL("./assets/stall.glb?no-inline", import.meta.url),
	bin: new URL("./assets/bin.glb?no-inline", import.meta.url),
	pipes: new URL("./assets/pipes.glb?no-inline", import.meta.url),
	cables: new URL("./assets/cables.glb?no-inline", import.meta.url),
};

/**
 * One thing as it is drawn: near by, and plainer from afar. Besides `position` (metres) and
 * `normal`, each corner has `aPaint` (its colour as it is to be seen, and how much of the paint it
 * is given shows there) and `aLook` (how much it shines by itself, and how open it lies to light).
 */
export type PropShape = { near: BufferGeometry; far: BufferGeometry };
export type PropShapes = Record<PropName, PropShape>;

const seen = (linear: number) =>
	linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;

/** Plain numbers in metres, whatever way the file packs them. */
function unpacked(mesh: Mesh) {
	const from = mesh.geometry;
	const need = (name: string, size: number) => {
		const attribute = from.getAttribute(name);
		if (attribute?.itemSize !== size)
			throw new Error(`${mesh.name} has no ${name} of ${size}`);
		return attribute;
	};
	const [position, normal] = [need("position", 3), need("normal", 3)];
	const [colour, look] = [need("color", 4), need("uv", 2)];
	const out = from.clone();
	for (const name of Object.keys(out.attributes)) out.deleteAttribute(name);
	const at = new Vector3();
	const numbers = (size: number, of: (i: number) => number[]) =>
		new Float32BufferAttribute(
			Array.from({ length: position.count }, (_, i) => of(i)).flat(),
			size,
		);
	out.setAttribute(
		"position",
		numbers(3, (i) =>
			at
				.fromBufferAttribute(position, i)
				.applyMatrix4(mesh.matrixWorld)
				.toArray(),
		),
	);
	out.setAttribute(
		"normal",
		numbers(3, (i) => at.fromBufferAttribute(normal, i).normalize().toArray()),
	);
	out.setAttribute(
		"aPaint",
		numbers(4, (i) => [
			seen(colour.getX(i)),
			seen(colour.getY(i)),
			seen(colour.getZ(i)),
			colour.getW(i),
		]),
	);
	out.setAttribute(
		"aLook",
		numbers(2, (i) => [look.getX(i), look.getY(i)]),
	);
	from.dispose();
	return out;
}

/** Reads one thing's file. */
export async function readProp(
	name: PropName,
	bytes: ArrayBuffer,
): Promise<PropShape> {
	const { scene } = await new GLTFLoader()
		.setMeshoptDecoder(MeshoptDecoder)
		.parseAsync(bytes, "");
	scene.updateMatrixWorld(true);
	const shape = (distance: "near" | "far") => {
		const mesh = scene.getObjectByName(`${name}_${distance}`);
		if (!(mesh instanceof Mesh)) throw new Error(`${name} has no ${distance}`);
		return unpacked(mesh);
	};
	return { near: shape("near"), far: shape("far") };
}

/** Fetches them all. The caller disposes of the shapes. */
export async function loadProps(): Promise<PropShapes> {
	const read = async (name: PropName) => {
		const answer = await fetch(files[name]);
		if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
		return [name, await readProp(name, await answer.arrayBuffer())] as const;
	};
	return Object.fromEntries(
		await Promise.all(propNames.map(read)),
	) as PropShapes;
}
