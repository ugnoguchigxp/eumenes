import { expect, test } from "bun:test";
import {
	type InstancedBufferGeometry,
	type Mesh,
	PerspectiveCamera,
	Scene,
	type ShaderMaterial,
	Vector3,
} from "three";
import { createRandom } from "../src/parts/backdrop-gl";
import {
	closeUniforms,
	createCloseSprigs,
	type SprigForms,
} from "../src/parts/trees/close";
import { close } from "../src/parts/trees/nearness";
import { Kind, species } from "../src/parts/trees/species";
import type { SprigForm } from "../src/parts/trees/sprig-forms";
import { growTree } from "../src/parts/trees/orders";

const form = (): SprigForm => ({
	position: new Float32Array(9),
	normal: new Int8Array(12),
	bit: new Uint8Array(12),
	index: Uint32Array.of(0, 1, 2),
});
const forms = (): SprigForms => ({
	fine: form(),
	plain: form(),
	coarse: form(),
});
const cherry = species.findIndex((s) => s.kind === Kind.roadsideCherry);
const none = [0, 0, -1, 0] as const;
/** The kinds' tiles: the cherry's three of leaves from 1 on, and three of flowers from 4 on. */
const layers = species.map((_, m) =>
	m === cherry ? ([1, 3, 4, 3] as const) : none,
);
const model = growTree(species[cherry]!);
/** Two rows, as beside the walk's road. */
const trees = Array.from({ length: 14 }, (_, n) => [
	cherry,
	n * 4 - 20,
	0.2,
	n % 2 ? -5.4 : 6.7,
	0.98,
	n * 1.7,
	n * 71,
	1,
]);

function setUp(bloom: number, bare: number) {
	const scene = new Scene();
	const uniforms = closeUniforms();
	const sprigs = createCloseSprigs(scene, uniforms, layers);
	sprigs.add(
		cherry,
		model,
		new Map([1, 2, 3, 4, 5, 6].map((tile) => [tile, forms()])),
	);
	sprigs.season(species.map(() => ({ bloom, bare, turned: 0, fresh: 0 })));
	sprigs.plant(trees.flat(), 0, 4.8, 2);
	const camera = new PerspectiveCamera(55, 16 / 9, 0.1, 1000);
	/** Which cards are listed for each form, looking from `at` along the road. */
	const look = (at: Vector3) => {
		camera.position.copy(at);
		camera.lookAt(at.x + 10, at.y + 2, at.z - 2);
		camera.updateMatrixWorld();
		sprigs.look(camera, camera.position);
		const listed = [new Set<string>(), new Set<string>(), new Set<string>()];
		for (const mesh of scene.children as Mesh[]) {
			const geometry = mesh.geometry as InstancedBufferGeometry;
			const level = (mesh.material as ShaderMaterial).defines!.LEVEL as number;
			const [tree, foot] = ["aTree", "aFoot"].map((name) =>
				geometry.getAttribute(name),
			);
			if (!mesh.visible) continue;
			expect(geometry.instanceCount).toBeLessThanOrEqual(tree!.count);
			for (let k = 0; k < geometry.instanceCount; k++)
				listed[level]!.add(`${tree!.getX(k)} ${foot!.getW(k)}`);
		}
		return listed;
	};
	return { scene, uniforms, sprigs, camera, look };
}

/** Where a card's branch is, as the shaders work it out. */
function branchOf(tree: number[], [px, py, pz]: readonly number[]) {
	const [, x, y, z, size, turn, seed] = tree as [
		number,
		number,
		number,
		number,
		number,
		number,
		number,
	];
	const fract = (v: number) => v - Math.floor(v);
	const own = (n: number) => {
		const p = fract(n * 0.1031);
		return fract(p * (p + 33.33));
	};
	const ax =
		px! * (0.9 + 0.2 * own(seed + 1.13)) + (own(seed + 4.07) - 0.5) * 0.1 * py!;
	const az =
		pz! * (0.9 + 0.2 * own(seed + 2.71)) + (own(seed + 5.93) - 0.5) * 0.1 * py!;
	return new Vector3(
		(ax * Math.cos(turn) - az * Math.sin(turn)) * size + x,
		py! * size + y,
		(ax * Math.sin(turn) + az * Math.cos(turn)) * size + z,
	);
}

test("no card gives way without its sprig, in whichever form each flower is seen", () => {
	const { uniforms, camera, look } = setUp(1, 1);
	look(new Vector3(0, 1.6, 4.8));
	const random = createRandom(5);
	let gone = 0;
	let shrunk = 0;
	for (let round = 0; round < 12; round++) {
		const eye = new Vector3(2 * random(), 1.4 + 2.5 * random(), 6 * random());
		const listed = look(eye);
		const reach = uniforms.uCloseReach.value;
		const [fine, plain] = uniforms.uCloseForms.value.toArray();
		if (reach < close.reach) shrunk++;
		for (const tree of trees)
			for (const card of model.cards) {
				const at = branchOf(tree, card.at);
				const far = at.distanceTo(eye);
				const seed = Math.fround(card.seed);
				const later = close.spread * ((seed * 53.3) % 1);
				const into = reach - later - far;
				if (into < 0.001) continue;
				// (What is out of the picture need not be listed.)
				const { x, y, z } = at.project(camera);
				if (Math.abs(x) > 1 || Math.abs(y) > 1 || z > 1) continue;
				gone++;
				const name = `${Math.fround(tree[1]!)} ${seed}`;
				for (const own of [0, 0.5, 1]) {
					const formed = far + close.swap * own;
					const level = formed < fine! ? 0 : formed < plain! ? 1 : 2;
					expect(listed[level]!.has(name)).toBe(true);
				}
			}
		for (const [level, { most }] of Object.values(close.forms).entries())
			expect(listed[level]!.size).toBeLessThanOrEqual(most);
	}
	expect(gone).toBeGreaterThan(300);
	expect(shrunk).toBeGreaterThan(0);
});

test("bare twigs take no sprig, nor a flower's place", () => {
	const at = new Vector3(0, 1.6, 4.8);
	const count = (bloom: number, bare: number) => {
		const { look } = setUp(bloom, bare);
		look(at);
		return new Set(look(at).flatMap((names) => [...names])).size;
	};
	expect(count(0, 1)).toBe(0);
	const all = count(1, 1);
	expect(all).toBeGreaterThan(60);
	// Few flowers are out, and none that is near is left a card for the sake of bare twigs.
	const { uniforms, look } = setUp(0.06, 1);
	expect(look(at).some((names) => names.size > 0)).toBe(true);
	expect(uniforms.uCloseReach.value).toBe(close.reach);
	expect(count(0.06, 1)).toBeLessThan(all * 0.6);
});

test("one of each shader is in the first picture, and all go with the kit", () => {
	const { scene, sprigs, look } = setUp(0, 1);
	const seen = () =>
		(scene.children as Mesh[]).filter(({ visible }) => visible);
	expect(seen().length).toBe(0);
	look(new Vector3(0, 1.6, 4.8));
	expect(seen().length).toBe(6);
	expect(new Set(seen().map(({ material }) => material)).size).toBe(6);
	look(new Vector3(0, 1.6, 4.8));
	expect(seen().length).toBe(0);
	const meshes = [...scene.children] as Mesh[];
	expect(meshes.length).toBe(18);
	let gone = 0;
	for (const { geometry } of meshes)
		geometry.addEventListener("dispose", () => gone++);
	sprigs.dispose();
	expect(gone).toBe(18);
	expect(scene.children.length).toBe(0);
});

test("a form that is not seen for a minute leaves the graphics card, once, and is there again when one comes back", () => {
	const { scene, look } = setUp(1, 1);
	const near = new Vector3(0, 1.6, 4.8);
	const away = new Vector3(0, 1000, 4.8);
	// (What was only there to have the shaders made goes first.)
	look(away);
	look(away);
	const gone = new Map<Mesh, number>();
	for (const mesh of scene.children as Mesh[])
		mesh.geometry.addEventListener("dispose", () =>
			gone.set(mesh, (gone.get(mesh) ?? 0) + 1),
		);
	look(near);
	const used = (scene.children as Mesh[]).filter(({ visible }) => visible);
	expect(used.length).toBeGreaterThan(5);
	for (let k = 0; k < 24 * 59; k++) look(away);
	expect(gone.size).toBe(0);
	for (let k = 0; k < 24 * 3; k++) look(away);
	// (What was never sent there need not go.)
	expect(new Set(gone.keys())).toEqual(new Set(used));
	expect([...gone.values()].every((times) => times === 1)).toBe(true);
	look(near);
	for (const { visible } of used.filter(({ geometry }) => {
		const { instanceCount } = geometry as InstancedBufferGeometry;
		return instanceCount > 0;
	}))
		expect(visible).toBe(true);
	expect(look(near).some((names) => names.size > 0)).toBe(true);
});
