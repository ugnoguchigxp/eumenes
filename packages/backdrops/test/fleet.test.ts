import {
	DirectionalLight,
	HemisphereLight,
	Mesh,
	MeshStandardMaterial,
	Scene,
	type WebGLRenderer,
} from "three";
import { expect, test } from "bun:test";
import { usualBridge, deckOutline } from "../src/themes/space/bridge";
import { AMBIENT, createFleet } from "../src/themes/space/fleet";
import { compose, eye } from "../src/themes/space/layout";
import { createSystem } from "../src/themes/space/systems";
import { traffic } from "../src/themes/space/traffic";
import { createVoyage, type SpaceFrame } from "../src/themes/space/voyage";

const still: SpaceFrame = { ...createVoyage(3, true).step(0, true) };

function visit(seed: number, index: number, aspect: number) {
	const system = createSystem(seed, index, true);
	const bridge = usualBridge(aspect);
	const layout = compose(seed, system, bridge.camera, deckOutline(bridge));
	return {
		system,
		layout,
		view: bridge.camera,
		plan: traffic(seed, system, layout, bridge.camera),
		frame: { ...still, system, jumps: index, age: 10 },
	};
}
/** A system whose facility stands near enough to throw shadows, with others round it. */
function busy() {
	for (let index = 0; index < 200; index++) {
		const seen = visit(3, index, 16 / 9);
		const { landmark, distance, others } = seen.plan;
		if (landmark === "Station" && distance < 1.1 && others.length > 4)
			return index;
	}
	throw new Error("no such system");
}
const index = busy();

function fleet() {
	const scene = new Scene();
	const shadowMap = { needsUpdate: false };
	const made = createFleet({ shadowMap } as unknown as WebGLRenderer, scene);
	return {
		scene,
		shadowMap,
		draw(aspect: number, change: Partial<SpaceFrame> = {}) {
			const { system, layout, plan, view, frame } = visit(3, index, aspect);
			const now = { ...frame, ...change };
			made.draw(
				now,
				system,
				layout,
				plan,
				view,
				eye(layout, now),
				[1, 1, 1],
				900,
				0,
			);
			const meshes: Mesh[] = [];
			scene.traverseVisible((node) => {
				if (node instanceof Mesh) meshes.push(node);
			});
			return meshes;
		},
	};
}

test("craft are solid, and lit by the star with next to nothing from all round", () => {
	const { draw, scene } = fleet();
	const meshes = draw(16 / 9);
	expect(meshes.length).toBeGreaterThan(5);
	for (const { material, receiveShadow } of meshes) {
		const { transparent, opacity } = material as MeshStandardMaterial;
		expect(transparent).toBe(false);
		expect(opacity).toBe(1);
		expect(receiveShadow).toBe(true);
	}
	const key = scene.children.find(
		(node) => node instanceof DirectionalLight && node.castShadow,
	) as DirectionalLight;
	const around = scene.children.find(
		(node) => node instanceof HemisphereLight,
	) as HemisphereLight;
	expect(AMBIENT).toBeLessThanOrEqual(0.08);
	expect(around.intensity).toBeCloseTo(key.intensity * AMBIENT);
});

test("a near facility throws shadows, and none stay behind when it is out of sight", () => {
	const { draw, scene, shadowMap } = fleet();
	const casting = (age: number) =>
		draw(16 / 9, { age }).filter((mesh) => mesh.castShadow).length;
	expect(casting(10)).toBeGreaterThan(0);
	// The renderer has made the shadow picture by now.
	for (const light of scene.children)
		if (light instanceof DirectionalLight && light.castShadow)
			light.shadow.map = {} as never;
	expect(casting(11)).toBeGreaterThan(0);
	expect(shadowMap.needsUpdate).toBe(true);
	// The viewer has passed it, and others are still in sight: the picture is emptied once.
	expect(draw(16 / 9, { age: 400 }).length).toBeGreaterThan(0);
	expect(casting(400)).toBe(0);
	shadowMap.needsUpdate = false;
	expect(casting(11)).toBeGreaterThan(0);
	expect(casting(400)).toBe(0);
	expect(shadowMap.needsUpdate).toBe(true);
	expect(casting(401)).toBe(0);
	expect(shadowMap.needsUpdate).toBe(false);
});

test("in another shape of the area the same craft stand elsewhere and are not built anew", () => {
	const { draw, scene } = fleet();
	draw(16 / 9);
	const models = () => scene.children[0]!.children;
	const before = [...models()];
	draw(1.7);
	const kept = models().filter((model) => before.includes(model));
	expect(kept.length).toBeGreaterThanOrEqual(before.length - 1);
	expect(before.length).toBeGreaterThan(4);
});
