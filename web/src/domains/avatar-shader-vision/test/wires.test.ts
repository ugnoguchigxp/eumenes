import {
	Bone,
	BoxGeometry,
	CylinderGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	MeshPhysicalMaterial,
	Skeleton,
	SkinnedMesh,
	SphereGeometry,
	Uint16BufferAttribute,
	Float32BufferAttribute,
	type BufferGeometry,
	type Object3D,
} from "three";
import { expect, test } from "bun:test";
import type { AvatarPose } from "../../avatar-shader-core";
import { createWires } from "../wires";

/** A head that speaks, on a bone, with an eye, a lip and a single hair before it. */
function figure() {
	const named = (name: string) => new MeshPhysicalMaterial({ name });
	const dense: BufferGeometry = new SphereGeometry(0.12, 80, 60);
	const { count } = dense.getAttribute("position");
	dense.setAttribute(
		"skinIndex",
		new Uint16BufferAttribute(new Uint16Array(count * 4), 4),
	);
	dense.setAttribute(
		"skinWeight",
		new Float32BufferAttribute(
			Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)),
			4,
		),
	);
	dense.morphAttributes.position = [dense.getAttribute("position").clone()];
	const bone = new Bone();
	const head = new SkinnedMesh(dense, named("Skin • painted"));
	head.add(bone);
	head.bind(new Skeleton([bone]));
	const ball = new SphereGeometry(0.03, 32, 24);
	const sclera = new Mesh(ball, named("Sclera • gradient"));
	const iris = new Mesh(
		ball.clone(),
		new MeshBasicMaterial({ name: "Iris • blue" }),
	);
	const lash = new Mesh(ball.clone(), named("Lashes • sepia"));
	const lip = new Mesh(ball.clone(), named("Lip • red"));
	const hair = new Mesh(
		new CylinderGeometry(0.001, 0.001, 0.2, 8, 40),
		named("Hair • contour"),
	);
	const plate = new Mesh(new BoxGeometry(1, 1, 1), named("plate"));
	const root = new Group().add(head, sclera, iris, lash, lip, hair, plate);
	root.updateMatrixWorld();
	const pose = new Map() as unknown as Map<Object3D, never> & AvatarPose;
	root.traverse((node) =>
		(pose as Map<Object3D, unknown>).set(node, {
			matrix: node.matrixWorld.clone(),
			shapes: [],
		}),
	);
	return { root, pose, head, sclera, iris, lash, lip, hair, plate };
}
const linesOf = (root: Object3D) => {
	const lines: Mesh[] = [];
	root.traverse((node) => {
		if (node instanceof Mesh && node.geometry.hasAttribute("aOn"))
			lines.push(node);
	});
	return lines;
};

test("each piece has its net, moved by the same bones and shapes; what is only drawn on a face is left out", async () => {
	const { root, pose, head, sclera, iris, lash, lip, hair, plate } = figure();
	// What came later, as other shadings' own do, has none.
	root.add(new Mesh(new BoxGeometry(), new MeshPhysicalMaterial()));
	const wires = createWires([root], pose);
	await wires.prepare();
	const lines = linesOf(root);
	expect(lines.map(({ parent }) => parent)).toEqual([head, sclera, plate]);
	const [face] = lines as [SkinnedMesh];
	expect(face.skeleton).toBe(head.skeleton);
	expect(face.morphTargetInfluences).toBe(head.morphTargetInfluences);
	// To put them in order three needs their bounds: left out, it moves every corner by its bones first.
	expect(face.boundingSphere).not.toBeNull();
	for (const { geometry } of lines)
		expect(geometry.boundingSphere).not.toBeNull();
	const { position, skinIndex, skinWeight } = face.geometry.attributes;
	const places = new Set<string>();
	const key = (of: typeof position, i: number) =>
		[of!.getX(i), of!.getY(i), of!.getZ(i)].join();
	const own = head.geometry.getAttribute("position");
	for (let i = 0; i < own.count; i++) places.add(key(own, i));
	for (let i = 0; i < position!.count; i++)
		expect(places.has(key(position, i))).toBe(true);
	expect(skinIndex!.count).toBe(position!.count);
	expect(skinWeight!.getX(position!.count - 1)).toBe(1);
	expect(face.geometry.morphAttributes.position![0]!.count).toBe(
		position!.count,
	);

	const seen = (mesh: Mesh) => mesh.layers.isEnabled(0);
	wires.show(true);
	expect(lines.every(({ visible }) => visible)).toBe(true);
	expect([head, sclera, lip, plate].every(seen)).toBe(true);
	expect([iris, lash, hair].some(seen)).toBe(false);
	wires.show(false);
	expect(lines.some(({ visible }) => visible)).toBe(false);
	expect([iris, lash, hair].every(seen)).toBe(true);
	// Another figure may be drawn with the same corners: only what was made here goes.
	const gone: BufferGeometry[] = [];
	for (const mesh of [head, sclera, plate, ...lines])
		mesh.geometry.addEventListener("dispose", ({ target }) =>
			gone.push(target),
		);
	wires.dispose();
	expect(gone).toEqual(lines.map(({ geometry }) => geometry));
	expect(lines.map(({ parent }) => parent)).toEqual([null, null, null]);
	expect(linesOf(root)).toEqual([]);
});

test("given up while they are made, there are none", async () => {
	const { root, pose } = figure();
	const wires = createWires([root], pose);
	const made = wires.prepare();
	wires.dispose();
	await made;
	expect(linesOf(root)).toEqual([]);
});
