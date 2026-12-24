import {
	BufferAttribute,
	BufferGeometry,
	Mesh,
	MeshBasicMaterial,
	SkinnedMesh,
	Sphere,
	type InterleavedBufferAttribute,
	type Object3D,
} from "three";
import { pause } from "@eumenes/backdrops/parts/compile-ahead";
import { makeAll } from "@eumenes/backdrops/parts/making";
import { classifyAvatarMaterial, type AvatarPose } from "../avatar-shader-core";
import { isMouth, materialOf } from "./surfaces";
import type { Cloth, Woven } from "./weave";

/** The side of a square, in metres: of cloth, of hair, and of skin, which is read more closely. */
const sizes = { cloth: 0.02, hair: 0.016, skin: 0.012 };
/** What is drawn on a face and is no part of its shape. */
const drawnOn =
	/(^|  )(Lashes|Lower lash|Brows?|brow|lashes_|Waterline|Nares|Warm (skin crease|fold)|Orbital|rimskin|Inner corner)\b/;
/** The page gets its turn after this many milliseconds. */
const turn = 8;

type Attribute = BufferAttribute | InterleavedBufferAttribute;
/** The corners `from` of what a surface is given with. */
function taken(of: Attribute, from: Uint32Array) {
	const { itemSize, normalized } = of;
	const Values = of.array.constructor as new (count: number) => Float32Array;
	const to = new BufferAttribute(
		new Values(from.length * itemSize),
		itemSize,
		normalized,
	);
	for (let i = 0; i < from.length; i++)
		for (let k = 0; k < itemSize; k++)
			to.array[i * itemSize + k] =
				"data" in of
					? of.data.array[from[i]! * of.data.stride + of.offset + k]!
					: of.array[from[i]! * itemSize + k]!;
	return to;
}

/** The lines of a figure and what belongs to it: a net that runs with the shape of each piece (./weave.ts). */
export function createWires(roots: readonly Object3D[], pose: AvatarPose) {
	const lined = {
		// As vLineColour has it near by (@eumenes/backdrops/parts/vision/patterns).
		color: 0x9ccfde,
		transparent: true,
		depthWrite: false,
		toneMapped: false,
		polygonOffset: true,
		polygonOffsetFactor: -1,
		polygonOffsetUnits: -2,
	};
	const material = new MeshBasicMaterial(lined);
	/** Fainter on the face: it is read by its mouth and its light and shade. */
	const faint = new MeshBasicMaterial({ ...lined, opacity: 0.42 });
	const compile: MeshBasicMaterial["onBeforeCompile"] = (shader) => {
		shader.vertexShader =
			"attribute vec3 aOn;\nvarying vec3 vOn;\n" +
			shader.vertexShader.replace(
				"#include <begin_vertex>",
				"#include <begin_vertex>\n\tvOn = aOn;",
			);
		shader.fragmentShader =
			"varying vec3 vOn;\n" +
			shader.fragmentShader.replace(
				"#include <alphatest_fragment>",
				`vec3 foot = max(fwidth(vOn), vec3(1e-6));
	vec3 off = abs(fract(vOn - 0.5) - 0.5) / foot;
	vec3 line = 1.0 - smoothstep(vec3(0.35), vec3(1.25), off);
	// Where they would run together they grow faint.
	line *= smoothstep(vec3(2.0), vec3(12.0), 1.0 / foot);
	diffuseColor.a *= max(line.x, max(line.y, line.z));
	if (diffuseColor.a < 0.004) discard;`,
			);
	};
	material.onBeforeCompile = faint.onBeforeCompile = compile;
	const lines: Mesh[] = [];
	/** What is not drawn at all. */
	const hidden: Mesh[] = [];
	let making: Promise<void> | undefined;
	let stop: (() => void) | undefined;
	let disposed = false;

	/** Off the page's thread; none, if it is given up. */
	const weaveAll = (cloths: Cloth[]) =>
		new Promise<Woven[]>((resolve, reject) => {
			const all: Woven[] = [];
			let left = cloths.length;
			const cancel = makeAll<Cloth, Woven>(
				() =>
					new Worker(new URL("./weave-worker.ts", import.meta.url), {
						type: "module",
					}),
				cloths,
				(index, woven) => {
					all[index] = woven;
					if (--left === 0) resolve(all);
				},
				() => reject(new Error("The lines could not be made")),
				({ places, index }) => [places.buffer, index.buffer],
			);
			stop = () => {
				cancel();
				resolve([]);
			};
		});

	async function make() {
		let since = performance.now();
		const breathe = async () => {
			if (performance.now() - since < turn) return;
			await pause();
			since = performance.now();
		};
		const meshes: Mesh[] = [];
		for (const root of roots)
			root.traverse((node) => {
				// Not what another shading has added to it.
				if (!(node instanceof Mesh) || !pose.has(node)) return;
				const { name } = materialOf(node);
				const part = classifyAvatarMaterial(name);
				// The mouth is read by its light and shade (./shader.ts): lines would hide it.
				if (isMouth(name)) return;
				// Lined, eyes stare: the net runs on over them, as over the skin, and they are left out.
				if (part === "eye" ? !/Sclera/.test(name) : drawnOn.test(name))
					hidden.push(node);
				else meshes.push(node);
			});
		const cloths: Cloth[] = [];
		for (const mesh of meshes) {
			await breathe();
			if (disposed) return;
			const part = classifyAvatarMaterial(materialOf(mesh).name);
			const { index, attributes } = mesh.geometry as BufferGeometry;
			const place = attributes.position!;
			const scale = mesh.matrixWorld.getMaxScaleOnAxis();
			const places = new Float32Array(place.count * 3);
			for (let i = 0; i < places.length; i++)
				places[i] = place.getComponent(Math.floor(i / 3), i % 3) * scale;
			cloths.push({
				places,
				index: Uint32Array.from(
					index?.array ?? { length: place.count },
					(at, i) => at ?? i,
				),
				size:
					part === "skin" || part === "maid-skin" || part === "eye"
						? sizes.skin
						: part === "hair"
							? sizes.hair
							: sizes.cloth,
			});
		}
		const all = cloths.length ? await weaveAll(cloths) : [];
		for (const [i, { from, on, index }] of all.entries()) {
			await breathe();
			if (disposed) return;
			const mesh = meshes[i]!;
			if (!index.length) {
				// Single hairs are only drawn on the locks, whose own lines they would cross out.
				if (classifyAvatarMaterial(materialOf(mesh).name) === "hair")
					hidden.push(mesh);
				continue;
			}
			const own = mesh.geometry as BufferGeometry;
			const geometry = new BufferGeometry();
			geometry.setIndex(new BufferAttribute(index, 1));
			geometry.setAttribute("aOn", new BufferAttribute(on, 3));
			for (const [key, attribute] of Object.entries(own.attributes))
				if (/^(position|skinIndex|skinWeight)$/.test(key))
					geometry.setAttribute(key, taken(attribute, from));
			const { position } = own.morphAttributes;
			if (position) {
				const shapes: BufferAttribute[] = [];
				for (const of of position) {
					shapes.push(taken(of, from));
					await breathe();
					if (disposed) return;
				}
				geometry.morphAttributes.position = shapes;
			}
			geometry.morphTargetsRelative = own.morphTargetsRelative;
			// Only told apart by it when drawn: three would go through every corner for one of its own.
			geometry.boundingSphere = own.boundingSphere ?? new Sphere();
			const face = position && classifyAvatarMaterial(materialOf(mesh).name);
			const drawn =
				face === "skin" || face === "maid-skin" || face === "eye"
					? faint
					: material;
			let line: Mesh;
			if (mesh instanceof SkinnedMesh) {
				const skinned = new SkinnedMesh(geometry, drawn);
				skinned.bind(mesh.skeleton, mesh.bindMatrix);
				skinned.boundingSphere = mesh.boundingSphere ?? new Sphere();
				line = skinned;
			} else line = new Mesh(geometry, drawn);
			// The very same numbers: an expression moves the face and its lines together.
			line.morphTargetInfluences = mesh.morphTargetInfluences;
			line.frustumCulled = false;
			line.visible = false;
			mesh.add(line);
			lines.push(line);
		}
	}
	function remove() {
		stop?.();
		for (const line of lines) {
			line.removeFromParent();
			line.geometry.dispose();
		}
		lines.length = hidden.length = 0;
	}
	return {
		/** Makes them, a little at a time. */
		prepare: () =>
			(making ??= make().catch((error) => {
				// Asked for again, they are made from the start.
				making = undefined;
				remove();
				throw error;
			})),
		show(on: boolean) {
			for (const line of lines) line.visible = on;
			for (const { layers } of hidden) {
				if (on) layers.disable(0);
				else layers.enable(0);
			}
		},
		dispose() {
			disposed = true;
			remove();
			material.dispose();
			faint.dispose();
		},
	};
}
