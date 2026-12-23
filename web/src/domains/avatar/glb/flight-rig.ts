import {
	AnimationMixer,
	BufferGeometry,
	LoopOnce,
	SkinnedMesh,
	Sphere,
	Vector3,
	type AnimationAction,
	type AnimationClip,
	type Material,
	type Object3D,
} from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { FlightFrame } from "@eumenes/backdrops/themes/space";

/** Start from the unposed GLB, never the current gesture or shader outline.
 * Each instance has its own bones, morph influences and material programs. */
export function maidInstance(template: Object3D, pilot = false) {
	const root = clone(template);
	const materials = new Map<Material, Material>();
	function copy(m: Material) {
		if (!materials.has(m)) materials.set(m, m.clone());
		return materials.get(m)!;
	}
	root.traverse((node) => {
		if (!(node instanceof SkinnedMesh)) return;
		node.frustumCulled = false;
		// Only asked for its middle when drawn: measuring it would go over the bones of every vertex.
		if (pilot) node.boundingSphere = new Sphere(new Vector3(0, 1, 0), 1);
		node.material = Array.isArray(node.material)
			? node.material.map(copy)
			: copy(node.material);
		const jaw = !pilot && node.morphTargetDictionary?.Talk !== undefined;
		if (!pilot && !jaw) return;
		// Share the GLB's vertex, index and morph arrays. The mouth mask writes
		// only the speaker's position buffer. Shader layers use geometry-local
		// disposal hooks, so give the short-lived pilot its own geometry handles.
		const original = node.geometry;
		const geometry = new BufferGeometry();
		geometry.attributes = { ...original.attributes };
		if (jaw)
			geometry.setAttribute("position", original.attributes.position!.clone());
		geometry.index = original.index;
		geometry.groups = original.groups.slice();
		geometry.morphAttributes = original.morphAttributes;
		geometry.morphTargetsRelative = original.morphTargetsRelative;
		node.geometry = geometry;
	});
	return root;
}

/** A detached pilot must not dispose the speaker's vertex buffers or textures. */
export function releasePilot(root: Object3D) {
	const surfaces: SkinnedMesh[] = [];
	root.traverse((node) => {
		if (node instanceof SkinnedMesh) surfaces.push(node);
	});
	for (const node of surfaces) {
		node.skeleton.dispose();
		node.geometry.attributes = {};
		node.geometry.setIndex(null);
		node.geometry.dispose();
		for (const m of [node.material].flat()) m.dispose();
	}
	root.removeFromParent();
}

/** An absolute sample, even after a slow frame or a background-tab pause. */
function sampler(root: Object3D, clips: AnimationClip[]) {
	const mixer = new AnimationMixer(root);
	let current: AnimationAction | undefined;
	return {
		seek(name: string, time: number) {
			if (current?.getClip().name !== name) {
				const clip = clips.find((item) => item.name === name);
				if (!clip) throw new Error("Missing flight animation " + name);
				current?.stop();
				current = mixer.clipAction(clip).reset().setLoop(LoopOnce, 1).play();
				current.paused = true;
			}
			current.time = time;
			mixer.update(0);
		},
		dispose() {
			mixer.stopAllAction();
			mixer.uncacheRoot(root);
		},
	};
}

export type FlightAsset = { scene: Object3D; animations: AnimationClip[] };

export function flightRig(
	maid: FlightAsset,
	consoleAsset: FlightAsset,
	base: FlightAsset,
) {
	const pilot = maidInstance(maid.scene, true);
	const hands = sampler(pilot, maid.animations);
	const instruments = sampler(consoleAsset.scene, consoleAsset.animations);
	const projector = sampler(base.scene, base.animations);
	const loop = base.animations.find((c) => c.name === "motion_projector_loop")!;
	return {
		pilot,
		pose({ clip, time, clock }: FlightFrame) {
			hands.seek(clip, time);
			instruments.seek(clip, time);
			projector.seek(loop.name, clock % loop.duration);
		},
		dispose() {
			hands.dispose();
			instruments.dispose();
			projector.dispose();
			releasePilot(pilot);
		},
	};
}
