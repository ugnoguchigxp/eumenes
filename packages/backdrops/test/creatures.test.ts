import { readdirSync, statSync } from "node:fs";
import {
	AnimationClip,
	Bone,
	Group,
	QuaternionKeyframeTrack,
	Quaternion,
	Skeleton,
	SkinnedMesh,
	Vector3,
	VectorKeyframeTrack,
} from "three";
import { expect, test, vi } from "bun:test";
import { creatureIds, creatures } from "../src/parts/creatures/kinds";
import { readCreature } from "../src/parts/creatures/load";
import { bakePoses, ROWS, STEPS } from "../src/parts/creatures/poses";
import {
	bytesOf,
	cornersIn,
	creatureOf,
	folder,
	matrixIn,
	posesOf,
} from "./creature-files";

test("every creature's file is there, within its budget, and nothing lies beside them that nobody names", () => {
	expect(
		readdirSync(folder)
			.filter((name) => name.endsWith(".glb"))
			.sort(),
	).toEqual(creatureIds.map((id) => `${id}.glb`).sort());
	for (const id of creatureIds)
		expect(statSync(`${folder}/${id}.glb`).size, id).toBeLessThanOrEqual(
			creatures[id].kilobytes * 1.2 * 1024,
		);
});

test("every creature is as it has to be to be drawn, is one unit long, and stays whole all through its motions", async () => {
	for (const id of creatureIds) {
		const { near, far, rig } = await creatureOf(id);
		expect(Boolean(far), id).toBe(creatures[id].far > 0);
		if (!rig) continue;
		const poses = posesOf(id, rig);
		const across = (shape: typeof near, row: number) => {
			const [low, high] = [new Vector3(9, 9, 9), new Vector3(-9, -9, -9)];
			for (const corner of cornersIn(shape, poses, row)) {
				low.min(corner);
				high.max(corner);
			}
			return Math.max(...high.sub(low).toArray());
		};
		for (const shape of far ? [near, far] : [near]) {
			// (A manta is wider than it is long.)
			const first = across(shape, 0);
			expect(first, id).toBeGreaterThan(0.85);
			expect(first, id).toBeLessThan(1.45);
			for (let row = 11; row < poses.height; row += 11) {
				const now = across(shape, row) / first;
				expect(now, `${id} ${row}`).toBeGreaterThan(0.85);
				expect(now, `${id} ${row}`).toBeLessThan(1.3);
			}
		}
	}
}, 20_000);

test("the poses' picture shows what three.js's own bones do", async () => {
	for (const id of ["humpback", "squid", "starfish", "tuna"] as const) {
		const { near, rig } = await creatureOf(id);
		const { root, skeleton, clips } = rig!;
		const poses = posesOf(id, rig!);
		const clip = clips[creatures[id].clips[0]!]!;
		const mesh = root.getObjectByName(`${id}_near`) as SkinnedMesh;
		const { AnimationMixer } = await import("three");
		const mixer = new AnimationMixer(root);
		mixer.clipAction(clip).play();
		for (const step of [0, 9, 22]) {
			mixer.setTime((clip.duration * step) / STEPS);
			root.updateMatrixWorld(true);
			skeleton.update();
			const corners = cornersIn(near, poses, step);
			for (let i = 0; i < corners.length; i += 7) {
				const own = mesh.getVertexPosition(i, new Vector3());
				expect(own.distanceTo(corners[i]!), `${id} ${step} ${i}`).toBeLessThan(
					2e-3,
				);
			}
		}
	}
}, 20_000);

/** Three bones in a row along x, the second of which nods once in a motion. */
function chain() {
	const [root, one, two] = ["root", "one", "two"].map((name) =>
		Object.assign(new Bone(), { name }),
	) as [Bone, Bone, Bone];
	one.position.set(0.1, 0, 0);
	two.position.set(0.2, 0, 0);
	root.add(one.add(two));
	const group = new Group().add(root);
	group.updateMatrixWorld(true);
	const up = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1);
	const still = [0, 0, 0, 1];
	const swim = new AnimationClip("swim", 2, [
		new QuaternionKeyframeTrack(
			"one.quaternion",
			[0, 0.5, 2],
			[...still, ...up.toArray(), ...still],
		),
	]);
	const idle = new AnimationClip("idle", 4, [
		new VectorKeyframeTrack(
			"two.position",
			[0, 2, 4],
			[0.2, 0, 0, 0.3, 0, 0, 0.2, 0, 0],
		),
	]);
	return {
		root: group,
		skeleton: new Skeleton([root, one, two]),
		clips: { swim, idle },
	};
}
/** Where the end of the last bone, a tenth on from it, comes to. */
const end = (poses: ReturnType<typeof bakePoses>, row: number) =>
	new Vector3(0.4, 0, 0).applyMatrix4(matrixIn(poses, row, 2));

test("a block of the poses comes round, motions lie over builds, and each build is its own shape", () => {
	const poses = bakePoses(
		chain(),
		["swim", "idle"],
		[{}, { long: { one: 2 } }, { girth: 1.5 }, { all: { two: 3 } }],
	);
	expect([poses.width, poses.height]).toEqual([9, ROWS * 8]);
	const near = (row: number, x: number, y: number) => {
		const at = end(poses, row);
		expect([at.x, at.y, at.z]).toEqual(
			[x, y, 0].map((value) => expect.closeTo(value, 2)),
		);
	};
	for (let block = 0; block < 8; block++)
		expect(end(poses, block * ROWS).toArray()).toEqual(
			end(poses, block * ROWS + STEPS).toArray(),
		);
	// A quarter through, the second bone has nodded all the way.
	const nod = STEPS / 4;
	near(0, 0.4, 0);
	near(nod, 0.1 + 0.3 * Math.cos(1), 0.3 * Math.sin(1));
	// Twice as long from the second bone on: what hangs on it is carried out along it.
	near(ROWS, 0.7, 0);
	near(ROWS + nod, 0.1 + 0.6 * Math.cos(1), 0.6 * Math.sin(1));
	// Stouter: only up and across.
	near(ROWS * 2 + nod, 0.1 + 0.3 * Math.cos(1), 0.45 * Math.sin(1));
	near(ROWS * 3, 0.6, 0);
	// The other motion after all the builds of the first, and what the first moved at rest again.
	near(ROWS * 4 + STEPS / 2, 0.5, 0);
});

test("a file that is not as it has to be is refused, with what is wrong with it", async () => {
	const said = vi.spyOn(console, "error").mockImplementation(() => {});
	await expect(readCreature("squid", bytesOf("crab").buffer)).rejects.toThrow(
		"creature_unfit: squid: meshes",
	);
	await expect(
		readCreature("squid", bytesOf("squid").slice(0, 900).buffer),
	).rejects.toThrow();
	// Without its picture the skin would be black.
	await expect(creatureOf("squid", false)).rejects.toThrow(
		"creature_unfit: squid: squid_",
	);
	said.mockRestore();
});
