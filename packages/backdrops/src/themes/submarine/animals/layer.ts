import {
	Color,
	DoubleSide,
	DynamicDrawUsage,
	FrontSide,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
	type BufferGeometry,
	type Scene,
} from "three";
import { pause } from "../../../parts/compile-ahead";
import { creatures } from "../../../parts/creatures/kinds";
import { tryCreature, type Creature } from "../../../parts/creatures/load";
import { createPoses } from "../../../parts/creatures/poses";
import { LIFE_STRIDE, type Herd } from "../herd";
import type { Lit } from "../scene-layers";
import { animalShaders } from "../shaders/animals";
import { depthOnly } from "../shaders/parts";
import { animalKinds, animals, type Animal } from "./kinds";

/** Narrower than this share of the picture's width, an animal is drawn from its plainer shape. */
export const PLAINER = 0.1;

/**
 * Sorts `herd` by how large each is in the picture: numbers of the near ones into `near`, of the
 * others into `far`. `wide`: how wide the picture is a metre from the eye. Returns how many of each.
 */
export function sortHerd(
	{ data, count }: Herd,
	eye: { x: number; y: number; z: number },
	wide: number,
	near: Float32Array,
	far: Float32Array,
) {
	const counts: [near: number, far: number] = [0, 0];
	for (let i = 0; i < count; i++) {
		const one = data.subarray(i * LIFE_STRIDE, (i + 1) * LIFE_STRIDE);
		const [x, y, z, size] = one as unknown as [number, number, number, number];
		const away = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
		const which = size < PLAINER * wide * away ? 1 : 0;
		(which ? far : near).set(one, counts[which]!++ * LIFE_STRIDE);
	}
	return counts;
}

/** Draws as many of one shape as there are numbers for. */
function drawnOf(
	shape: BufferGeometry,
	room: number,
	material: ShaderMaterial,
) {
	const geometry = new InstancedBufferGeometry();
	geometry.setIndex(shape.index);
	for (const [name, attribute] of Object.entries(shape.attributes))
		geometry.setAttribute(name, attribute);
	const numbers = new Float32Array(room * LIFE_STRIDE);
	const buffer = new InstancedInterleavedBuffer(numbers, LIFE_STRIDE);
	buffer.setUsage(DynamicDrawUsage);
	["aAt", "aWay", "aTint", "aPose"].forEach((name, i) =>
		geometry.setAttribute(
			name,
			new InterleavedBufferAttribute(buffer, 4, i * 4),
		),
	);
	geometry.instanceCount = 0;
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.visible = false;
	return {
		mesh,
		numbers,
		show(count: number) {
			mesh.visible = count > 0;
			geometry.instanceCount = count;
			if (!count) return;
			buffer.clearUpdateRanges();
			buffer.addUpdateRange(0, count * LIFE_STRIDE);
			buffer.needsUpdate = true;
		},
		dispose() {
			geometry.dispose();
			material.dispose();
		},
	};
}

/** One kind: near, far off, and as the shadows' maps see it. */
function layerOf(name: Animal, creature: Creature, shared: Lit) {
	const kind = animalKinds[name];
	const { near, far = near, colours, bumps, shine, thin, rig } = creature;
	const { clips } = creatures[name];
	const poses = createPoses(rig!, clips, kind.builds);
	const material = (plainer: boolean, fragmentShader: string) =>
		new ShaderMaterial({
			uniforms: {
				...shared,
				...poses.uniforms,
				uColours: { value: colours ?? null },
				uBumps: { value: bumps ?? null },
				uShine: { value: shine ?? null },
				uGlass: { value: new Color(...(kind.glass ?? [0, 0, 0])) },
			},
			defines: {
				INFLUENCES: plainer && far !== near ? 2 : 4,
				...(clips.length > 1 && { IDLES: "" }),
				...(kind.stands && { STANDS: "" }),
				...(kind.glass && { GLASS_CLEAR: "" }),
				...(name === "jelly" && { JELLY: "" }),
				...(!plainer && bumps && { BUMPS: "" }),
				...(shine && { SHINES: "" }),
			},
			vertexShader: animalShaders.vertex,
			fragmentShader,
			side: thin ? DoubleSide : FrontSide,
			transparent: !!kind.glass,
			depthWrite: !kind.glass,
		});
	const drawn = {
		near: drawnOf(near, kind.room, material(false, animalShaders.fragment)),
		far: drawnOf(far, kind.room, material(true, animalShaders.fragment)),
		// What is clear as glass throws no shadow.
		shadow: kind.glass
			? undefined
			: drawnOf(far, kind.room, material(true, depthOnly)),
	};
	if (kind.glass) drawn.near.mesh.renderOrder = drawn.far.mesh.renderOrder = 3;
	return {
		...drawn,
		dispose() {
			for (const each of [drawn.near, drawn.far, drawn.shadow]) each?.dispose();
			poses.dispose();
			creature.dispose();
		},
	};
}

/** The larger animals (../life.ts moves them), each kind as it was modelled (../../../parts/creatures). */
export function createAnimals(scene: Scene, casters: Scene, shared: Lit) {
	const layers: Partial<Record<Animal, ReturnType<typeof layerOf>>> = {};
	let gone = false;
	return {
		/** Reads their files, the page getting its turn after each: before the first picture. */
		async load() {
			await Promise.all(
				animals.map(async (name) => {
					const layer = await tryCreature(name, async (creature) => {
						await pause();
						return layerOf(name, creature, shared);
					});
					if (gone) layer?.dispose();
					if (gone || !layer) return;
					layers[name] = layer;
					scene.add(layer.near.mesh, layer.far.mesh);
					if (layer.shadow) casters.add(layer.shadow.mesh);
				}),
			);
		},
		/** Shows them as the eye sees them (`wide`: how wide the picture is a metre from it); none without `herds`. */
		show(
			herds: Readonly<Record<Animal, Herd>> | undefined,
			eye: { x: number; y: number; z: number },
			wide: number,
		) {
			for (const name of animals) {
				const layer = layers[name];
				if (!layer) continue;
				const { near, far, shadow } = layer;
				const herd = herds?.[name];
				const [close, off] = herd
					? sortHerd(herd, eye, wide, near.numbers, far.numbers)
					: [0, 0];
				near.show(close);
				far.show(off);
				if (herd?.count)
					shadow?.numbers.set(herd.data.subarray(0, herd.count * LIFE_STRIDE));
				shadow?.show(herd?.count ?? 0);
			}
		},
		dispose() {
			gone = true;
			for (const layer of Object.values(layers)) layer.dispose();
		},
	};
}
