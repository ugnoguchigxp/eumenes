import {
	Bone,
	BoxGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	OrthographicCamera,
	Scene,
	SkinnedMesh,
	Vector3,
	type Object3D,
	type WebGLRenderer,
} from "three";
import { expect, test, vi } from "bun:test";
import type { AvatarPose } from "../../avatar-shader-core";
import { createStatue } from "../statue";

const poseOf = (...roots: Object3D[]): AvatarPose => {
	const pose = new Map();
	for (const root of roots) {
		root.updateMatrixWorld();
		root.traverse((node) =>
			pose.set(node, {
				matrix: node.matrixWorld.clone(),
				shapes: [...((node as Mesh).morphTargetInfluences ?? [])],
			}),
		);
	}
	return pose;
};
/** An arm on a bone, and a light round it that one sees through. */
function figure() {
	const bone = new Bone();
	bone.position.set(0, 1, 0);
	const arm = new Mesh(
		new BoxGeometry(0.1, 0.4, 0.1),
		new MeshPhysicalMaterial({ name: "cloth" }),
	);
	const shine = new Mesh(
		new BoxGeometry(1, 1, 1),
		new MeshBasicMaterial({ transparent: true }),
	);
	bone.add(arm);
	const root = new Group().add(bone, shine);
	return { root, bone, arm, shine };
}
const statueIn = (root: Object3D) =>
	root.children.filter((node) => node instanceof SkinnedMesh);
const drawnBy = new OrthographicCamera().layers;
const args = (render: (...all: unknown[]) => void) => ({
	renderer: { render } as unknown as WebGLRenderer,
	scene: new Scene(),
	camera: new OrthographicCamera(),
	time: 0,
	pulse: 0,
	warmth: 0,
	zoom: 1,
});

test("the statue stands in for the figure while it is shown, and goes with its bones", async () => {
	const { root, bone, arm, shine } = figure();
	const pose = poseOf(root);
	const statue = createStatue([root], pose);
	// However the figure moves meanwhile, it is built as it stood.
	bone.rotation.z = 1;
	await statue.prepare();
	const [cubes, ...more] = statueIn(root) as SkinnedMesh[];
	expect(more).toEqual([]);
	expect(cubes!.visible).toBe(false);
	expect(arm.layers.test(drawnBy)).toBe(true);
	statue.show(true);
	expect(cubes!.visible).toBe(true);
	expect(arm.layers.test(drawnBy)).toBe(false);
	expect(shine.layers.test(drawnBy)).toBe(true);
	const render = vi.fn();
	statue.render(args(render));
	expect(render).toHaveBeenCalledTimes(1);

	const reach = () => {
		root.updateMatrixWorld();
		cubes!.skeleton.update();
		const at = new Vector3();
		const { position } = cubes!.geometry.attributes;
		let [low, high] = [Infinity, -Infinity];
		for (let i = 0; i < position!.count; i++) {
			cubes!.getVertexPosition(i, at);
			low = Math.min(low, at.y);
			high = Math.max(high, at.y);
		}
		return high - low;
	};
	bone.rotation.z = 0;
	expect(reach()).toBeCloseTo(0.4, 1);
	bone.rotation.z = Math.PI / 2;
	expect(reach()).toBeCloseTo(0.1, 1);

	statue.show(false);
	expect(cubes!.visible).toBe(false);
	expect(arm.layers.test(drawnBy)).toBe(true);
	statue.dispose();
	expect(statueIn(root)).toEqual([]);
});

test("given up while it is built, it leaves nothing behind", async () => {
	const { root } = figure();
	const statue = createStatue([root], poseOf(root));
	const made = statue.prepare();
	statue.dispose();
	await made;
	expect(statueIn(root)).toEqual([]);
});

test("given up while its cubes are made on the other thread, whoever waits for it goes on", async () => {
	const { root } = figure();
	const Own = globalThis.Worker;
	const begun = Promise.withResolvers<void>();
	const terminate = vi.fn();
	// One that never answers.
	globalThis.Worker = class {
		postMessage() {
			begun.resolve();
		}
		addEventListener() {}
		terminate = terminate;
	} as unknown as typeof Worker;
	try {
		const statue = createStatue([root], poseOf(root));
		const made = statue.prepare();
		await begun.promise;
		statue.dispose();
		await made;
		expect(terminate).toHaveBeenCalled();
		expect(statueIn(root)).toEqual([]);
	} finally {
		globalThis.Worker = Own;
	}
});

test("shown before it is built, the figure is seen as it is until then", async () => {
	const { root, arm } = figure();
	const statue = createStatue([root], poseOf(root));
	statue.show(true);
	expect(statue.built).toBe(false);
	expect(arm.layers.test(drawnBy)).toBe(true);
	await statue.prepare();
	expect(statue.built).toBe(true);
	expect(arm.layers.test(drawnBy)).toBe(false);
	expect(statueIn(root)[0]!.visible).toBe(true);
	statue.dispose();
});
