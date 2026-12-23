import {
	BufferAttribute,
	DataTexture,
	FloatType,
	Group,
	InstancedBufferGeometry,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	RGBAFormat,
	ShaderMaterial,
	Texture,
	type IUniform,
} from "three";
import { birdFragment, birdVertex } from "./glsl";
import { birdNames } from "./kinds";
import { birdStock, type BirdStock } from "./load";
import {
	createPassing,
	ROOM,
	type Haunt,
	type Passage,
	type Watcher,
} from "./passing";
import { BONES, ROW, writePoses } from "./poses";

/**
 * Birds about in a three.js scene, in the land's light. They come once their files are read; a scene
 * that cannot read them goes on without. Add `group` to the scene and leave it at its origin: they
 * are drawn from the camera on, wherever that is in the scene.
 */
export function createSceneBirds({
	uniforms,
	passage,
	seed,
}: {
	/** The land's light (../climate/three.ts), the sky's map and uShadowStrength. */
	uniforms: Record<string, IUniform>;
	passage: Passage;
	seed: number;
}) {
	const group = new Group();
	const passing = createPassing(passage, seed);
	const data = new Float32Array(ROOM * ROW);
	const poses = new DataTexture(data, BONES * 3, ROOM, RGBAFormat, FloatType);
	poses.needsUpdate = true;
	let drawn: ReturnType<typeof build> | undefined;
	let shapes: BirdStock["shapes"] | undefined;
	let disposed = false;

	function build({ shapes, pictures }: BirdStock) {
		return birdNames.map((name) => {
			const shape = shapes[name];
			const geometry = new InstancedBufferGeometry();
			geometry.setIndex(new BufferAttribute(shape.index, 1));
			for (const [attribute, values, size] of [
				["position", shape.position, 3],
				["normal", shape.normal, 3],
				["uv", shape.uv, 2],
				["aBone", shape.bone, 4],
				["aShare", shape.weight, 4],
			] as const)
				geometry.setAttribute(attribute, new BufferAttribute(values, size));
			geometry.instanceCount = 0;
			const picture = new Texture(pictures[name]);
			picture.flipY = false;
			picture.minFilter = LinearMipmapLinearFilter;
			picture.magFilter = LinearFilter;
			picture.anisotropy = 4;
			picture.needsUpdate = true;
			const from = { value: 0 };
			const mesh = new Mesh(
				geometry,
				new ShaderMaterial({
					uniforms: {
						...uniforms,
						uPoses: { value: poses },
						uPicture: { value: picture },
						uFrom: from,
					},
					vertexShader: birdVertex,
					fragmentShader: birdFragment,
				}),
			);
			mesh.frustumCulled = false;
			// (Drawn even with none about, so that the card has its program before the first comes.)
			group.add(mesh);
			return { name, mesh, geometry, picture, from };
		});
	}
	void birdStock()
		.then((stock) => {
			if (disposed) return;
			shapes = stock.shapes;
			drawn = build(stock);
		})
		.catch(() => {});

	return {
		group,
		/** For one picture, `dt` seconds after the last (0: they stay where they are). */
		update(watcher: Watcher, haunt: Haunt, dt: number) {
			if (!drawn || !shapes) return;
			passing.update(watcher, haunt, dt);
			const birds = passing.birds();
			const rows = writePoses(birds, shapes, watcher.eye, data);
			if (birds.length) poses.needsUpdate = true;
			for (const { name, geometry, from } of drawn) {
				const own = rows.find((row) => row.name === name);
				geometry.instanceCount = own?.count ?? 0;
				from.value = own?.from ?? 0;
			}
		},
		/** Metres to the nearest one in the picture, for tests. */
		get nearest() {
			return passing.nearest;
		},
		/** Lets those about go: the scene is of another country now. */
		clear: passing.clear,
		dispose() {
			disposed = true;
			poses.dispose();
			for (const { mesh, geometry, picture } of drawn ?? []) {
				geometry.dispose();
				mesh.material.dispose();
				picture.dispose();
			}
		},
	};
}
