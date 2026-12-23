import { readFileSync } from "node:fs";
import {
	AnimationMixer,
	Bone,
	Group,
	SkinnedMesh,
	Vector3,
	type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, test } from "bun:test";
import { avatarOutfits } from "..";
import { dress } from "../glb/outfit";

async function load(file: string) {
	const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
	const bytes = readFileSync(`web/public${file}`);
	return loader.parseAsync(new Uint8Array(bytes).buffer, "");
}
const skinned = (scene: Object3D) => {
	const meshes: SkinnedMesh[] = [];
	scene.traverse((node) => {
		if (node instanceof SkinnedMesh) meshes.push(node);
	});
	return meshes;
};

for (const worn of avatarOutfits) {
	if (!("file" in worn)) continue;
	test(`${worn.id} hangs on the figure's own bones and speaks in her clips`, async () => {
		const [body, outfit] = await Promise.all([
			load("/avatars/maid.glb"),
			load(worn.file),
		]);
		const before = skinned(body.scene).map(({ name }) => name);
		const clothes = skinned(outfit.scene).map(({ name }) => name);
		const clips = body.animations.map(({ name }) => name);
		const tracks = body.animations.map(({ tracks }) => tracks.length);
		const removed = outfit.userData.outfit.replaces as string[];
		const figure = dress(body, outfit);

		// Both stay as they were, for the next change, and lend her their vertices.
		expect(skinned(body.scene).map(({ name }) => name)).toEqual(before);
		expect(skinned(outfit.scene).map(({ name }) => name)).toEqual(clothes);
		expect(body.animations.map(({ tracks }) => tracks.length)).toEqual(tracks);
		const lent = new Set(
			[...skinned(body.scene), ...skinned(outfit.scene)].map(
				({ geometry }) => geometry,
			),
		);
		for (const mesh of skinned(figure.scene))
			expect(lent.has(mesh.geometry), mesh.name).toBe(true);

		// What it replaces is gone, the face, the hair and the hands stay, the clothes are on.
		const names = skinned(figure.scene).map(({ name }) => name);
		expect(removed.length).toBeGreaterThan(20);
		for (const name of removed) expect(names).not.toContain(name);
		expect(names).toEqual(expect.arrayContaining(clothes));
		expect(names.length).toBe(
			before.filter((name) => !removed.includes(name)).length + clothes.length,
		);
		expect(names.some((name) => name.startsWith("Face"))).toBe(true);

		// Every bone a mesh follows is one of the scene's, so one mixer moves them all.
		const bones = new Set<Object3D>();
		figure.scene.traverse((node) => {
			if (node instanceof Bone) bones.add(node);
		});
		for (const mesh of skinned(figure.scene))
			for (const bone of mesh.skeleton.bones)
				expect(bones.has(bone), `${mesh.name} ${bone.name}`).toBe(true);

		// The clips are hers, each track once and with something to move.
		expect(figure.animations.map(({ name }) => name)).toEqual(clips);
		for (const clip of figure.animations) {
			const tracks = clip.tracks.map(({ name }) => name);
			expect(new Set(tracks).size, clip.name).toBe(tracks.length);
			for (const track of tracks)
				expect(
					figure.scene.getObjectByName(track.slice(0, track.lastIndexOf("."))),
					`${clip.name} ${track}`,
				).toBeTruthy();
		}

		// Running swings the hem; the pilot's seat has its own shape of the cloth.
		const cloth = skinned(figure.scene).find(({ name }) =>
			/^(Skirt_tartan|Coat_camel)/.test(name),
		)!;
		const mixer = new AnimationMixer(figure.scene);
		const seat = cloth.morphTargetDictionary!.Seated!;
		const at = (name: string, time: number) => {
			mixer.stopAllAction();
			mixer
				.clipAction(figure.animations.find((clip) => clip.name === name)!)
				.play();
			mixer.setTime(time);
			figure.scene.updateMatrixWorld(true);
			const bone = cloth.skeleton.bones.find(({ name }) =>
				name.startsWith("Cloth3_"),
			)!;
			return {
				hem: bone.getWorldPosition(new Vector3()),
				seated: cloth.morphTargetInfluences![seat],
			};
		};
		const [early, late] = [at("motion_run", 0.1), at("motion_run", 0.35)];
		expect(early.hem.distanceTo(late.hem)).toBeGreaterThan(0.01);
		expect(late.seated).toBe(0);
		expect(at("motion_cockpit_idle", 0.5).seated).toBe(1);
		expect(at("motion_walk", 0.2).seated).toBe(0);
	});
}

test("something that is no outfit, or one made for another figure, is refused", () => {
	const figure = () => ({
		scene: new Group(),
		animations: [],
		userData: {},
	});
	expect(() => dress(figure(), figure())).toThrow("Not an outfit");
	expect(() =>
		dress(figure(), {
			...figure(),
			userData: { outfit: { replaces: ["Apron"] } },
		}),
	).toThrow("Outfit does not fit: Apron");
});
