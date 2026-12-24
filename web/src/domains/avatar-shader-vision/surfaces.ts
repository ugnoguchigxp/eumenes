import {
	Color,
	Matrix4,
	MeshBasicMaterial,
	MeshStandardMaterial,
	SkinnedMesh,
	Vector3,
	type Bone,
	type BufferAttribute,
	type BufferGeometry,
	type Material,
	type Mesh,
	type Object3D,
} from "three";
import { classifyAvatarMaterial, type AvatarPose } from "../avatar-shader-core";
import type { Surface } from "./cubes";

export const materialOf = (mesh: Mesh) =>
	[mesh.material as Material | Material[]].flat()[0]!;
/** What one sees speak: unlike the eyes it is read by its light and shade, even among lines or signs. */
export const isMouth = (name: string) =>
	/(^|  )(Lip|Oral cavity|Tongue|Enamel|Upper tooth|Mouth seam)\b/.test(name);
/** A finger is thinner than a cube: the hand is one piece. */
const finger = /^(Index|Middle|Ring|Little|Pinky|Thumb)/;
function handOf(bone: Object3D): Object3D {
	return finger.test(bone.name) && bone.parent ? handOf(bone.parent) : bone;
}
/** The nearest bone it hangs on, or else itself. */
function holderOf(mesh: Mesh): Object3D {
	for (let node: Object3D | null = mesh; node; node = node.parent)
		if ((node as Bone).isBone) return node;
	return mesh;
}
/** The bone a face hangs on: that of its largest piece. */
export function headOf(facial: readonly Mesh[]) {
	const [largest] = [...facial].sort(
		(a, b) =>
			b.geometry.getAttribute("position").count -
			a.geometry.getAttribute("position").count,
	);
	if (!(largest instanceof SkinnedMesh)) return largest && holderOf(largest);
	const { skinIndex, skinWeight } = (largest.geometry as BufferGeometry)
		.attributes;
	const sums = new Map<number, number>();
	for (let i = 0; i < skinIndex!.count * 4; i++) {
		const bone = skinIndex!.getComponent(i >> 2, i & 3);
		sums.set(
			bone,
			(sums.get(bone) ?? 0) + skinWeight!.getComponent(i >> 2, i & 3),
		);
	}
	const [bone] = [...sums].sort((a, b) => b[1] - a[1])[0]!;
	return (largest as SkinnedMesh).skeleton.bones[bone];
}

/** A shape a mesh can take on, and how much of it it has at rest. */
export type Shape = { mesh: Mesh; index: number; rest: number };
const place = new Vector3();
const moved = new Vector3();
const delta = new Vector3();

/** A mesh as it stands in `pose`. Its shapes are listed by name in `shapes`, or let go without it. */
export async function surfaceOf(
	mesh: Mesh,
	pose: AvatarPose,
	numberOf: (bone: Object3D) => number,
	shapes: Map<string, Shape> | undefined,
	breathe: () => Promise<unknown> | undefined,
): Promise<Omit<Surface, "alive">> {
	const own = materialOf(mesh);
	const geometry = mesh.geometry as BufferGeometry;
	const { position, skinIndex, skinWeight, color } = geometry.attributes;
	const rest = pose.get(mesh)!;
	const skin = mesh instanceof SkinnedMesh ? mesh : undefined;
	const { count } = position!;
	const shifts = new Map<number, Float32Array>();
	const surface = {
		rare: !/hair|skin/.test(classifyAvatarMaterial(own.name) ?? ""),
		places: new Float32Array(count * 3),
		colours: new Float32Array(count * 3),
		bones: new Uint16Array(count * 4),
		weights: new Float32Array(count * 4),
		index: Uint32Array.from(
			geometry.index?.array ?? { length: count },
			(at, i) => at ?? i,
		),
		shifts,
	};
	// The fingers stay as they were modelled, whatever the hand holds at the moment.
	const matrices = skin
		? skin.skeleton.bones.map((finger, _, all) => {
				const bone = handOf(finger);
				const i = all.indexOf(bone as Bone);
				return new Matrix4()
					.multiplyMatrices(
						pose.get(bone)!.matrix,
						skin.skeleton.boneInverses[i]!,
					)
					.multiply(skin.bindMatrix);
			})
		: [rest.matrix];
	const holders = (skin ? skin.skeleton.bones : [holderOf(mesh)]).map((bone) =>
		numberOf(handOf(bone)),
	);
	const names = Object.keys(mesh.morphTargetDictionary ?? {});
	const morphs = (geometry.morphAttributes.position ?? []).map((of, index) => {
		const name = names[index] ?? `${index}`;
		const amount = rest.shapes[index] ?? 0;
		if (!shapes) return { of, amount };
		if (!shapes.has(name)) shapes.set(name, { mesh, index, rest: amount });
		const deltas = new Float32Array(count * 3);
		shifts.set([...shapes.keys()].indexOf(name), deltas);
		return { of, amount, deltas };
	});
	const tint = new Color(1, 1, 1);
	const glow = new Color(0, 0, 0);
	if (own instanceof MeshStandardMaterial || own instanceof MeshBasicMaterial)
		tint.copy(own.color);
	if (own instanceof MeshStandardMaterial)
		glow.copy(own.emissive).multiplyScalar(own.emissiveIntensity);
	const light = [tint.r, tint.g, tint.b, glow.r, glow.g, glow.b];
	for (let v = 0; v < count; v++) {
		if (v % 1024 === 0) await breathe();
		place.fromBufferAttribute(position!, v);
		for (const { of, amount } of morphs)
			if (amount)
				place.addScaledVector(
					delta.fromBufferAttribute(of as BufferAttribute, v),
					amount,
				);
		moved.set(0, 0, 0);
		for (let i = 0; i < (skin ? 4 : 1); i++) {
			const weight = skin ? skinWeight!.getComponent(v, i) : 1;
			if (!weight) continue;
			const bone = skin ? skinIndex!.getComponent(v, i) : 0;
			const matrix = matrices[bone]!;
			moved.addScaledVector(delta.copy(place).applyMatrix4(matrix), weight);
			surface.bones[4 * v + i] = holders[bone]!;
			surface.weights[4 * v + i] = weight;
			for (const { of, deltas } of morphs) {
				if (!deltas) break;
				delta.fromBufferAttribute(of as BufferAttribute, v);
				const e = matrix.elements;
				for (let k = 0; k < 3; k++)
					deltas[3 * v + k]! +=
						weight *
						(e[k]! * delta.x + e[4 + k]! * delta.y + e[8 + k]! * delta.z);
			}
		}
		moved.toArray(surface.places, 3 * v);
		for (let i = 0; i < 3; i++)
			surface.colours[3 * v + i] =
				light[i]! * (own.vertexColors && color ? color.getComponent(v, i) : 1) +
				light[3 + i]!;
	}
	return surface;
}
