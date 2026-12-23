import {
	BufferAttribute,
	BufferGeometry,
	Mesh,
	MeshBasicMaterial,
	SkinnedMesh,
	type Object3D,
} from "three";
import { pause } from "@eumenes/backdrops/parts/compile-ahead";
import { classifyAvatarMaterial, type AvatarPose } from "../avatar-shader-core";
import { isMouth, materialOf } from "./surfaces";

/** How large the triangles left for the lines are, in square metres: all of them would fill the figure. */
const size = 4e-4;
const skinSize = 1.2e-4;
/** Of the eyes and what lies about them, one over the other. */
const eyeSize = 7e-5;
/** How many pixels wide such a triangle has to be for its lines to show in full. */
const clear = 9;
/** The page gets its turn after this many milliseconds of thinning. */
const turn = 8;

const thinned = new WeakMap<BufferGeometry, BufferAttribute>();

/** Fewer triangles over the same corners: bones and expressions go on moving them. */
async function thin(geometry: BufferGeometry, size: number, scale: number) {
	const known = thinned.get(geometry);
	if (known) return known;
	const { MeshoptSimplifier } =
		await import("three/examples/jsm/libs/meshopt_simplifier.module.js");
	await MeshoptSimplifier.ready;
	const place = geometry.getAttribute("position");
	const places = new Float32Array(place.count * 3);
	for (let i = 0; i < place.count; i++) {
		places[3 * i] = place.getX(i);
		places[3 * i + 1] = place.getY(i);
		places[3 * i + 2] = place.getZ(i);
	}
	const all = geometry.index
		? Uint32Array.from(geometry.index.array)
		: Uint32Array.from({ length: place.count }, (_, i) => i);
	const count = Math.floor(all.length / 3);
	let area = 0;
	for (let i = 0; i < count; i++) {
		const [a, b, c] = [all[3 * i]!, all[3 * i + 1]!, all[3 * i + 2]!];
		const from = (to: number, axis: number) =>
			places[3 * to + axis]! - places[3 * a + axis]!;
		area +=
			Math.hypot(
				from(b, 1) * from(c, 2) - from(b, 2) * from(c, 1),
				from(b, 2) * from(c, 0) - from(b, 0) * from(c, 2),
				from(b, 0) * from(c, 1) - from(b, 1) * from(c, 0),
			) / 2;
	}
	const wanted = Math.min(
		count,
		Math.max(24, Math.floor((area * scale ** 2) / size)),
	);
	// Loose strands smaller than what is given up go altogether.
	const [left] = MeshoptSimplifier.simplify(all, places, 3, wanted * 3, 0.05, [
		"Prune",
	]);
	const index = new BufferAttribute(left, 1);
	thinned.set(geometry, index);
	return index;
}

/** The lines of a figure and what belongs to it, drawn as its own thinned triangles. */
export function createWires(roots: readonly Object3D[], pose: AvatarPose) {
	const lined = {
		// As vLineColour has it near by (@eumenes/backdrops/parts/vision/patterns).
		color: 0x9ccfde,
		wireframe: true,
		transparent: true,
		depthWrite: false,
		toneMapped: false,
	};
	const material = new MeshBasicMaterial(lined);
	/** Of the eyes: finer, they grow faint sooner; and on so round a thing they lie a millimetre before it. */
	const fine = new MeshBasicMaterial(lined);
	fine.onBeforeCompile = (shader) => {
		shader.vertexShader = shader.vertexShader.replace(
			"#include <project_vertex>",
			`#include <project_vertex>
			gl_Position = projectionMatrix * vec4(mvPosition.xyz - normalize(mvPosition.xyz) * 0.001, 1.0);`,
		);
	};
	const lines: Mesh[] = [];
	let making: Promise<void> | undefined;
	let disposed = false;

	async function make() {
		const meshes: Mesh[] = [];
		for (const root of roots)
			root.traverse((node) => {
				// Not what another shading has added to it.
				if (node instanceof Mesh && pose.has(node)) meshes.push(node);
			});
		let since = performance.now();
		for (const mesh of meshes) {
			if (performance.now() - since > turn) {
				await pause();
				since = performance.now();
			}
			if (disposed) return;
			const { name } = materialOf(mesh);
			// It is read by its light and shade (./shader.ts): lines would hide it.
			if (isMouth(name)) continue;
			const part = classifyAvatarMaterial(name);
			const eyes = part === "eye" || part === "skin-accent";
			const own = mesh.geometry as BufferGeometry;
			const geometry = new BufferGeometry();
			geometry.setIndex(
				await thin(
					own,
					eyes
						? eyeSize
						: part === "maid-skin" || part === "skin"
							? skinSize
							: size,
					mesh.matrixWorld.getMaxScaleOnAxis(),
				),
			);
			if (disposed) return;
			for (const [key, attribute] of Object.entries(own.attributes))
				if (/^(position|skinIndex|skinWeight)$/.test(key))
					geometry.setAttribute(key, attribute);
			const { position } = own.morphAttributes;
			if (position) geometry.morphAttributes = { position };
			geometry.morphTargetsRelative = own.morphTargetsRelative;
			let line: Mesh;
			if (mesh instanceof SkinnedMesh) {
				const skinned = new SkinnedMesh(geometry, eyes ? fine : material);
				skinned.bind(mesh.skeleton, mesh.bindMatrix);
				line = skinned;
			} else line = new Mesh(geometry, eyes ? fine : material);
			// The very same numbers: an expression moves the face and its lines together.
			line.morphTargetInfluences = mesh.morphTargetInfluences;
			line.frustumCulled = false;
			line.visible = false;
			mesh.add(line);
			lines.push(line);
		}
	}
	function remove() {
		for (const line of lines) {
			line.removeFromParent();
			line.geometry.dispose();
		}
		lines.length = 0;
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
		/** `metre`: how many of the page's pixels one is wide where they stand; small, the lines grow faint. */
		show(metre: number) {
			for (const [of, area] of [
				[material, size],
				[fine, eyeSize],
			] as const) {
				const wide = (metre * Math.sqrt(2 * area)) / clear;
				of.opacity = 0.72 * Math.min(1, Math.max(0.1, wide));
			}
			for (const line of lines) line.visible = true;
		},
		hide() {
			for (const line of lines) line.visible = false;
		},
		dispose() {
			disposed = true;
			remove();
			material.dispose();
			fine.dispose();
		},
	};
}
