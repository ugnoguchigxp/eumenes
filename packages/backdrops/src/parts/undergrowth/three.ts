import {
	BufferAttribute,
	BufferGeometry,
	DoubleSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	ShaderMaterial,
	Sphere,
	Vector2,
	Vector3,
	type IUniform,
} from "three";
import { plantPicture } from "./atlas";
import { plantFragment, plantVertex } from "./glsl";
import { plantAt, plantKinds, plantNames, type PlantName } from "./kinds";
import { plantFrom, plantShape } from "./shape";

/** Numbers for each plant: x, y, z, its size; its turn, a chance of its own (0 to 1), its shade, and how tall for its size. */
export const PLANT = 8;
/** Metres to a patch's side: a patch is drawn or left out as one. */
const PATCH = 14;
/**
 * Within this a plant opens into all its blades, up to where it has them all; further than its kind's `reach` there
 * is none, the ground shows them.
 */
const NEAR = [6, 10] as const;
/** What a plant's shape is made of. */
const SHAPE = ["position", "normal", "uv", "aFrom", "aFromNormal"] as const;

type Patch = { mesh: Mesh; x: number; z: number };
export type PlantGroup = { patches: Patch[] };

/**
 * Low plants (./kinds.ts) for a three.js scene, in patches. `light` as `plantFragment` wants it. The
 * plants of `place` are counted from an origin of the caller's, who moves the meshes.
 */
export function createSceneUndergrowth(options: {
	uniforms: Record<string, IUniform>;
	light: string;
}) {
	const picture = plantPicture();
	const fragmentShader = plantFragment(options.light);
	const kinds = new Map(
		plantNames.map((name) => {
			const grown = { value: new Vector3(0, 0, 1) };
			const shapes = [false, true].map((far) => {
				const shape = plantShape(name, far);
				const geometry = new BufferGeometry();
				const set = (key: string, values: number[], size: number) =>
					geometry.setAttribute(
						key,
						new BufferAttribute(new Float32Array(values), size),
					);
				set("position", shape.position, 3);
				set("normal", shape.normal, 3);
				set("uv", shape.uv, 2);
				const from = far ? shape : plantFrom(name);
				set("aFrom", from.position, 3);
				set("aFromNormal", from.normal, 3);
				geometry.setIndex(shape.index);
				return geometry;
			});
			const material = new ShaderMaterial({
				uniforms: {
					...options.uniforms,
					uPlants: { value: picture },
					uGrown: grown,
					uReach: { value: plantKinds[name].reach },
					uNear: { value: new Vector2(...NEAR) },
				},
				vertexShader: plantVertex,
				fragmentShader,
				side: DoubleSide,
				alphaToCoverage: true,
				defines: {
					SWAYS: name === "silver" || name === "reed" ? "0.9" : "0.0",
				},
			});
			return [name, { grown, shapes, material }] as const;
		}),
	);
	/**
	 * A patch's shape that has been drawn: three.js lets go of what is on the graphics card only with such a one, and
	 * the plants' own shapes, which all patches share, never are.
	 */
	let drawn: BufferGeometry | undefined;
	/** One plant's shape, at the places of a patch. */
	function dressed(from: BufferGeometry, places: readonly number[]) {
		const geometry = new InstancedBufferGeometry();
		for (const key of SHAPE) geometry.setAttribute(key, from.getAttribute(key));
		geometry.setIndex(from.getIndex());
		const count = places.length / PLANT;
		const at = new Float32Array(count * 4);
		const look = new Float32Array(count * 4);
		for (let i = 0; i < count; i++)
			for (let c = 0; c < 4; c++) {
				at[i * 4 + c] = places[i * PLANT + c]!;
				look[i * 4 + c] = places[i * PLANT + 4 + c]!;
			}
		geometry.setAttribute("aPlace", new InstancedBufferAttribute(at, 4));
		geometry.setAttribute("aLook", new InstancedBufferAttribute(look, 4));
		geometry.instanceCount = count;
		return geometry;
	}
	return {
		/** One patch for each square of ground that has any; `plants` are PLANT numbers each. */
		place(name: PlantName, plants: readonly number[]): PlantGroup {
			const { shapes, material } = kinds.get(name)!;
			const squares = new Map<string, number[]>();
			for (let i = 0; i < plants.length; i += PLANT) {
				const key = `${Math.floor(plants[i]! / PATCH)},${Math.floor(plants[i + 2]! / PATCH)}`;
				let list = squares.get(key);
				if (!list) squares.set(key, (list = []));
				for (let c = 0; c < PLANT; c++) list.push(plants[i + c]!);
			}
			const patches: Patch[] = [];
			for (const [key, list] of squares) {
				const [i, j] = key.split(",").map(Number) as [number, number];
				const [x, z] = [(i + 0.5) * PATCH, (j + 0.5) * PATCH];
				const geometry = dressed(shapes[0]!, list);
				let [low, high] = [Infinity, -Infinity];
				for (let k = 1; k < list.length; k += PLANT) {
					low = Math.min(low, list[k]!);
					high = Math.max(high, list[k]! + 2 * list[k + 2]!);
				}
				geometry.boundingSphere = new Sphere(
					new Vector3(x, (low + high) / 2, z),
					PATCH * 0.72 + (high - low) / 2 + 1,
				);
				const mesh = new Mesh(geometry, material);
				mesh.onAfterRender = () => void (drawn ??= geometry);
				patches.push({ mesh, x, z });
			}
			return { patches };
		},
		/** Before each picture: which patches show from the eye, `x` and `z` from the scene's origin, and how finely. */
		show(group: PlantGroup, name: PlantName, x: number, z: number) {
			const { grown, shapes } = kinds.get(name)!;
			for (const { mesh, x: px, z: pz } of group.patches) {
				const far = Math.hypot(
					px + mesh.position.x - x,
					pz + mesh.position.z - z,
				);
				// (To the patch's furthest corner.)
				mesh.visible =
					far < plantKinds[name].reach + PATCH * 0.71 && grown.value.z > 0;
				if (!mesh.visible) continue;
				const shape = shapes[far < NEAR[1] + PATCH * 0.71 ? 0 : 1]!;
				if (
					mesh.geometry.getAttribute("position") ===
					shape.getAttribute("position")
				)
					continue;
				for (const key of SHAPE)
					mesh.geometry.setAttribute(key, shape.getAttribute(key));
				mesh.geometry.setIndex(shape.getIndex());
			}
		},
		clear(group: PlantGroup) {
			for (const { mesh } of group.patches) {
				mesh.removeFromParent();
				// (The shape itself stays: three.js lets go of the attributes of a geometry it is told to dispose.)
				for (const key of SHAPE) mesh.geometry.deleteAttribute(key);
				mesh.geometry.setIndex(null);
				if (mesh.geometry !== drawn) mesh.geometry.dispose();
			}
			group.patches.length = 0;
		},
		season(season: number) {
			for (const [name, { grown }] of kinds) {
				const { withered, flowering, height } = plantAt(name, season);
				grown.value.set(withered, flowering, height);
			}
		},
		dispose() {
			for (const [name, { shapes, material }] of kinds) {
				for (const [i, shape] of shapes.entries()) {
					for (const key of SHAPE)
						drawn?.setAttribute(`${name}${i}${key}`, shape.getAttribute(key));
					drawn?.setAttribute(`${name}${i}`, shape.getIndex()!);
				}
				material.dispose();
			}
			drawn?.dispose();
			picture.dispose();
		},
	};
}
