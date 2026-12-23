import {
	AnimationClip,
	Bone,
	Skeleton,
	SkinnedMesh,
	type Object3D,
} from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

type Model = {
	scene: Object3D;
	animations: AnimationClip[];
	userData: Record<string, unknown>;
};

/** The meshes of the figure that an outfit takes the place of (models/avatars/maid/outfits/rig.py). */
function replacedBy({ userData }: Model): readonly string[] {
	const { outfit } = userData;
	if (
		typeof outfit === "object" &&
		outfit !== null &&
		"replaces" in outfit &&
		Array.isArray(outfit.replaces) &&
		outfit.replaces.every((name) => typeof name === "string")
	)
		return outfit.replaces;
	throw new Error("Not an outfit");
}

/**
 * The figure dressed in an outfit: without what it replaces, with its meshes on the figure's own
 * bones by name, with the few bones that only the cloth has, and with what the outfit's clips say
 * added to the figure's clips of the same name. Both models stay as they are and lend it their
 * vertices and materials, so she can change again without either being fetched or read anew.
 */
export function dress(body: Model, outfit: Model) {
	const scene = clone(body.scene);
	const removed = replacedBy(outfit).map((name) => {
		const node = scene.getObjectByName(name);
		if (!node) throw new Error(`Outfit does not fit: ${name}`);
		return node;
	});
	const parent = removed[0]?.parent ?? scene;
	const gone = new Set(removed.map(({ name }) => name));
	for (const node of removed) node.removeFromParent();

	const meshes: SkinnedMesh[] = [];
	const extra: Bone[] = [];
	clone(outfit.scene).traverse((node) => {
		if (node instanceof SkinnedMesh) meshes.push(node);
		if (node instanceof Bone && !scene.getObjectByName(node.name))
			extra.push(node);
	});
	for (const bone of extra) {
		const above = scene.getObjectByName(bone.parent?.name ?? "");
		if (!above) throw new Error(`Outfit does not fit: ${bone.name}`);
		above.add(bone);
	}
	const skeletons = new Map<Skeleton, Skeleton>();
	for (const mesh of meshes) {
		let skeleton = skeletons.get(mesh.skeleton);
		if (!skeleton) {
			const bones = mesh.skeleton.bones.map((bone) => {
				const own = scene.getObjectByName(bone.name);
				if (own instanceof Bone) return own;
				throw new Error(`Outfit does not fit: ${bone.name}`);
			});
			skeleton = new Skeleton(bones, mesh.skeleton.boneInverses);
			skeletons.set(mesh.skeleton, skeleton);
		}
		parent.add(mesh);
		mesh.bind(skeleton, mesh.bindMatrix);
	}

	const said = new Map(outfit.animations.map((clip) => [clip.name, clip]));
	const animations = body.animations.map((clip) => {
		const tracks = said.get(clip.name)?.tracks ?? [];
		const names = new Set(tracks.map(({ name }) => name));
		return new AnimationClip(clip.name, clip.duration, [
			...clip.tracks.filter(
				({ name }) =>
					!names.has(name) && !gone.has(name.slice(0, name.lastIndexOf("."))),
			),
			...tracks,
		]);
	});
	return { scene, animations };
}
