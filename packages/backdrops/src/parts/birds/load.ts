import { AnimationMixer, Matrix4, SkinnedMesh, Texture } from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { birdNames, type BirdName } from "./kinds";
import { BONES, type BirdShape, type Motion } from "./poses";

/** Poses kept of each motion; what lies between two is mixed. */
const frames = { fly: 24, glide: 32 };

const files: Record<BirdName, URL> = {
	kite: new URL("./assets/kite.glb?no-inline", import.meta.url),
	crow: new URL("./assets/crow.glb?no-inline", import.meta.url),
	sparrow: new URL("./assets/sparrow.glb?no-inline", import.meta.url),
	gull: new URL("./assets/gull.glb?no-inline", import.meta.url),
	blacktail: new URL("./assets/blacktail.glb?no-inline", import.meta.url),
};

/**
 * Reads one bird from its file: the shape with its wings spread, the poses of its wingbeat and its
 * glide, and its picture as it is stored. (The files hold it perched as well, which nothing uses yet.)
 */
export async function readBird(name: BirdName, bytes: ArrayBuffer) {
	const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
	// Its picture is taken as it is stored, for not every theme draws with three.js: this stands in for
	// the loader's own reader of such pictures.
	loader.register(() => ({
		name: "EXT_texture_webp",
		loadTexture: async () => new Texture(),
	}));
	const { scene, animations, parser } = await loader.parseAsync(bytes, "");
	const mesh = scene.getObjectByName(`${name}_fly`);
	if (!(mesh instanceof SkinnedMesh)) throw new Error(`${name} has no wings`);
	const { geometry, skeleton } = mesh;
	const read = (attribute: string, size: number) => {
		const from = geometry.getAttribute(attribute);
		return Float32Array.from({ length: from.count * size }, (_, i) =>
			from.getComponent(Math.floor(i / size), i % size),
		);
	};
	const weight = read("skinWeight", 4);
	const joints = read("skinIndex", 4);
	/** Only the bones this shape hangs on; the others are the perched one's. */
	const used = [...new Set(joints.filter((_, i) => weight[i]! > 0))].sort(
		(a, b) => a - b,
	);
	if (used.length > BONES) throw new Error(`${name} has too many bones`);
	const bone = Uint8Array.from(joints, (joint) =>
		Math.max(0, used.indexOf(joint)),
	);
	const motion = (clipName: keyof typeof frames): Motion => {
		const clip = animations.find((a) => a.name === clipName);
		if (!clip) throw new Error(`${name} does not ${clipName}`);
		const many = frames[clipName];
		const poses = new Float32Array(many * used.length * 12);
		const mixer = new AnimationMixer(scene);
		mixer.clipAction(clip).play();
		const matrix = new Matrix4();
		for (let frame = 0; frame < many; frame++) {
			mixer.setTime((clip.duration * frame) / many);
			scene.updateMatrixWorld(true);
			used.forEach((joint, i) => {
				matrix
					.multiplyMatrices(
						skeleton.bones[joint]!.matrixWorld,
						skeleton.boneInverses[joint]!,
					)
					.multiply(mesh.bindMatrix);
				// (It keeps its numbers by columns; the last row is always 0, 0, 0, 1.)
				const rows = matrix.transpose().elements.slice(0, 12);
				poses.set(rows, (frame * used.length + i) * 12);
			});
		}
		mixer.stopAllAction();
		return { frames: many, poses };
	};
	const position = read("position", 3);
	const shape: BirdShape = {
		corners: position.length / 3,
		position,
		normal: read("normal", 3),
		uv: read("uv", 2),
		bone,
		weight,
		index: Uint16Array.from(geometry.index!.array),
		bones: used.length,
		fly: motion("fly"),
		glide: motion("glide"),
	};
	geometry.dispose();
	const [image] = parser.json.images as {
		bufferView: number;
		mimeType: string;
	}[];
	const stored = (await parser.getDependency(
		"bufferView",
		image!.bufferView,
	)) as ArrayBuffer;
	return { shape, picture: new Blob([stored], { type: image!.mimeType }) };
}

/** Everything the birds are drawn from, made once per page and reused across scenes. */
export type BirdStock = {
	shapes: Record<BirdName, BirdShape>;
	pictures: Record<BirdName, ImageBitmap>;
};
async function make(): Promise<BirdStock> {
	const all = await Promise.all(
		birdNames.map(async (name) => {
			const answer = await fetch(files[name]);
			if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
			const { shape, picture } = await readBird(
				name,
				await answer.arrayBuffer(),
			);
			const shown = await createImageBitmap(picture, {
				premultiplyAlpha: "none",
				colorSpaceConversion: "none",
			});
			return { name, shape, shown };
		}),
	);
	const each = <T>(of: (bird: (typeof all)[number]) => T) =>
		Object.fromEntries(all.map((bird) => [bird.name, of(bird)])) as Record<
			BirdName,
			T
		>;
	return {
		shapes: each(({ shape }) => shape),
		pictures: each(({ shown }) => shown),
	};
}
let stock: Promise<BirdStock> | undefined;
export function birdStock() {
	stock ??= make().catch((error: unknown) => {
		stock = undefined;
		throw error;
	});
	return stock;
}
