import {
	BufferAttribute,
	BufferGeometry,
	DoubleSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	ShaderMaterial,
	Sphere,
	Vector3,
	type IUniform,
} from "three";
import { plantPicture } from "./atlas";
import { plantFragment, plantVertex } from "./glsl";
import { plantAt, plantNames, type PlantName } from "./kinds";
import { plantShape } from "./shape";

/** Numbers for each plant: x, y, z, its size; its turn, a chance of its own (0 to 1), its shade, and how tall for its size. */
export const PLANT = 8;
/** Metres to a patch's side: a patch is drawn or left out as one. */
const PATCH = 14;
/** Nearer than this every blade of a plant is drawn; further than `REACH` none, the ground shows them. */
const NEAR = 21;
const REACH = 60;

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
				geometry.setIndex(shape.index);
				return geometry;
			});
			const material = new ShaderMaterial({
				uniforms: {
					...options.uniforms,
					uPlants: { value: picture },
					uGrown: grown,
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
	/** One plant's shape, at the places of a patch. */
	function dressed(from: BufferGeometry, places: readonly number[]) {
		const geometry = new InstancedBufferGeometry();
		for (const key of ["position", "normal", "uv"])
			geometry.setAttribute(key, from.getAttribute(key));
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
				patches.push({ mesh: new Mesh(geometry, material), x, z });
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
				mesh.visible = far < REACH + PATCH / 2 && grown.value.z > 0;
				if (!mesh.visible) continue;
				const shape = shapes[far < NEAR + PATCH / 2 ? 0 : 1]!;
				if (
					mesh.geometry.getAttribute("position") ===
					shape.getAttribute("position")
				)
					continue;
				for (const key of ["position", "normal", "uv"])
					mesh.geometry.setAttribute(key, shape.getAttribute(key));
				mesh.geometry.setIndex(shape.getIndex());
			}
		},
		clear(group: PlantGroup) {
			for (const { mesh } of group.patches) {
				mesh.removeFromParent();
				// (The shape itself stays: three.js lets go of the attributes of a geometry it is told to dispose.)
				for (const key of ["position", "normal", "uv"])
					mesh.geometry.deleteAttribute(key);
				mesh.geometry.setIndex(null);
				mesh.geometry.dispose();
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
			for (const { shapes, material } of kinds.values()) {
				for (const shape of shapes) shape.dispose();
				material.dispose();
			}
			picture.dispose();
		},
	};
}
