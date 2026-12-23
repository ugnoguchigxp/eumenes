import { readFileSync } from "node:fs";
import {
	AnimationClip,
	AnimationMixer,
	Mesh,
	Object3D,
	Quaternion,
	Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { afterEach, expect, test, vi } from "bun:test";
import type { AvatarMotion } from "../../../../../api/domains/delivery/contracts";
import type { AvatarGait } from "../glb/gait";
import { createGlbMotion } from "../glb/motion";
import { GLB_CHEST_UP_ZOOM } from "../framing";
import {
	createRoad,
	countryWay,
	createWalker,
	createWorld,
} from "@eumenes/backdrops/testing";
import { gaits } from "@eumenes/backdrops/themes/walk";

const WALK = {
	speed: gaits.walk.speed,
	roadYaw: -Math.PI / 6,
	phase: 0,
	bob: 0,
	sway: 0,
};
const BIKE = { ...WALK, speed: 7.5, roadYaw: 0 };
const STRAIGHT = { ...WALK, roadYaw: 0 };

async function load(name: "maid" | "batler") {
	const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
	const bytes = readFileSync(`web/public/avatars/${name}.glb`);
	return loader.parseAsync(new Uint8Array(bytes).buffer, "");
}

async function figure(name: "maid" | "batler") {
	const { scene, animations } = await load(name);
	const player = createGlbMotion(scene, animations);
	let time = 0;
	/** Frames at 24 a second for `seconds`, walking at `pace` (none: standing). */
	const go = (
		seconds: number,
		pace?: AvatarGait,
		motion: AvatarMotion = "neutral",
		x = 0,
		zoom = 1,
	) => {
		const view = { yaw: 0, x, zoom };
		for (let i = 0; i < Math.round(seconds * 24); i++) {
			time += 1 / 24;
			player.update(time, motion, 0, 1, null, undefined, view, pace);
		}
		scene.updateMatrixWorld(true);
	};
	const at = (joint: string) =>
		scene.getObjectByName(joint)!.getWorldPosition(new Vector3());
	const turn = (joint: string) =>
		scene.getObjectByName(joint)!.getWorldQuaternion(new Quaternion());
	go(1);
	const facing = new Map(
		["Head_JNT", "Chest_JNT"].map((joint) => [joint, turn(joint)]),
	);
	/** Which way a joint faces about the upright, in degrees from the viewer (0). */
	const angleOf = (joint: string) => {
		const v = new Vector3(0, 0, 1).applyQuaternion(
			turn(joint).multiply(facing.get(joint)!.clone().invert()),
		);
		return (Math.atan2(v.x, v.z) * 180) / Math.PI;
	};
	const headAngle = () => angleOf("Head_JNT");
	const chestAngle = () => angleOf("Chest_JNT");
	return { scene, player, go, headAngle, chestAngle, at };
}

afterEach(() => {
	vi.restoreAllMocks();
});

test.each(["maid", "batler"] as const)(
	"%s follows the pavement through straight ahead, independent of framing",
	async (name) => {
		const f = await figure(name);
		const forward = () =>
			new Vector3(0, 0, 1).applyQuaternion(f.scene.quaternion);
		const right = { ...WALK, roadYaw: 0.24 };
		f.go(3, right, "neutral", 0.2);
		expect(forward().x).toBeCloseTo(Math.sin(right.roadYaw), 3);
		f.go(1, right, "neutral", -0.2);
		expect(forward().x).toBeCloseTo(Math.sin(right.roadYaw), 3);
		f.go(1, { ...WALK, roadYaw: Math.PI / 180 });
		for (let i = 0; i < 24; i++) {
			f.go(1 / 24, { ...WALK, roadYaw: -Math.PI / 180 });
			expect(forward().z).toBeLessThan(-0.999);
		}
		expect(forward().x).toBeCloseTo(-Math.sin(Math.PI / 180), 3);
		f.go(1, WALK);
		expect(forward().x).toBeCloseTo(Math.sin(WALK.roadYaw), 3);
		f.go(1, STRAIGHT);
		f.go(1, STRAIGHT, "speaking");
		expect(Math.abs(f.headAngle())).toBeLessThan(45);
		f.player.dispose();
	},
);

test.each(["maid", "batler"] as const)(
	"%s holds one shoulder across a bend and chooses the other on the next look",
	async (name) => {
		const f = await figure(name);
		const right = { ...WALK, roadYaw: 0.24 };
		const left = { ...WALK, roadYaw: -0.24 };
		const look = () => {
			const delta = (f.headAngle() * Math.PI) / 180 - f.scene.rotation.y;
			return Math.atan2(Math.sin(delta), Math.cos(delta));
		};
		f.go(3, right);
		f.go(1, right, "thinking");
		expect(look()).toBeLessThan(-2);
		for (let i = 0; i < 24; i++) {
			f.go(1 / 24, left, "speaking");
			expect(look()).toBeLessThan(-2);
		}
		expect(Math.sin(f.scene.rotation.y)).toBeCloseTo(Math.sin(left.roadYaw), 3);
		f.go(5, left);
		expect(Math.abs(look())).toBeLessThan(0.2);
		f.go(1, left, "speaking");
		expect(look()).toBeGreaterThan(2);
		expect(Math.abs(f.headAngle())).toBeLessThan(45);
		f.player.dispose();
	},
);

test("batler keeps the authored limbs and skirt and shares the walker's chest-up sway", async () => {
	const f = await figure("batler");
	const plain = await figure("batler");
	const road = createRoad(createWorld(3), 3);
	const walker = createWalker(countryWay(road), 100);
	const comparePose = (chestUp: boolean) => {
		const differences: string[] = [];
		f.scene.traverse((bone) => {
			if (!bone.name.endsWith("_JNT")) return;
			const other = plain.scene.getObjectByName(bone.name)!;
			if (
				!bone.quaternion.equals(other.quaternion) ||
				!bone.position.equals(other.position)
			)
				differences.push(bone.name);
		});
		if (!chestUp) expect(differences).toEqual([]);
		else {
			expect(differences).toContain("Chest_JNT");
			expect(
				differences.every((joint) =>
					/^(Spine|Chest|Thorax|Neck|Head)_JNT$/.test(joint),
				),
			).toBe(true);
		}
	};
	f.go(3, WALK);
	plain.go(3);
	for (const pace of ["walk", "jog"] as const) {
		walker.pace = pace;
		walker.settle();
		let lowest = 0;
		for (let i = 0; i < 32; i++) {
			walker.step(1 / 24);
			const pose = walker.pose(1 / 24, false);
			f.go(1 / 24, pose, "neutral", 0, GLB_CHEST_UP_ZOOM);
			plain.go(1 / 24);
			expect(f.scene.position.x).toBeCloseTo(-pose.sway * 0.6, 6);
			expect(f.scene.position.y).toBeCloseTo(-pose.bob * 0.5, 6);
			lowest = Math.min(lowest, f.scene.position.y);
			comparePose(true);
		}
		expect(lowest).toBeCloseTo(-gaits[pace].bob * 0.5, 3);
		f.go(1 / 24, walker.pose(0, false));
		plain.go(1 / 24);
		expect(f.scene.position.length()).toBe(0);
		comparePose(false);
	}
	f.player.dispose();
	plain.player.dispose();
});

test.each(["maid", "batler"] as const)(
	"%s faces the road ahead and turns back to the viewer while the conversation goes on",
	async (name) => {
		const f = await figure(name);
		expect(Math.abs(f.headAngle())).toBeLessThan(10);
		f.go(2, WALK);
		// Three-quarters away.
		expect(Math.abs(f.headAngle())).toBeGreaterThan(115);
		// The microphone open and waiting is no reason to turn.
		f.go(3, WALK, "listening");
		expect(Math.abs(f.headAngle())).toBeGreaterThan(115);
		// Spoken to (the answer being thought of), it turns back, and stays so while it speaks; a
		// while after, it faces the road again.
		f.go(1, WALK, "thinking");
		expect(Math.abs(f.headAngle())).toBeLessThan(45);
		f.go(2, WALK, "speaking");
		expect(Math.abs(f.headAngle())).toBeLessThan(45);
		f.go(2, WALK);
		expect(Math.abs(f.headAngle())).toBeLessThan(45);
		f.go(3, WALK);
		expect(Math.abs(f.headAngle())).toBeGreaterThan(115);
		f.player.dispose();
	},
);

test.each(["maid", "batler"] as const)(
	"%s jogging keeps the body running ahead and only glances back over the shoulder",
	async (name) => {
		const f = await figure(name);
		const JOG = { ...WALK, speed: gaits.jog.speed };
		f.go(2, JOG);
		const ahead = { head: f.headAngle(), chest: f.chestAngle() };
		expect(Math.abs(ahead.head)).toBeGreaterThan(115);
		f.go(1.5, JOG, "thinking");
		// The face turns part of the way; the chest stays with the run.
		const turned = Math.abs(f.headAngle() - ahead.head);
		expect(turned).toBeGreaterThan(30);
		expect(turned).toBeLessThan(65);
		expect(Math.abs(f.headAngle())).toBeGreaterThan(60);
		// Only the thinking gesture's own sway moves the chest, not the turn.
		expect(Math.abs(f.chestAngle() - ahead.chest)).toBeLessThan(12);
		expect(Math.abs(f.chestAngle())).toBeGreaterThan(115);
		// At a walk the whole upper body turns back, as before.
		f.go(2, WALK, "thinking");
		expect(Math.abs(f.headAngle())).toBeLessThan(45);
		f.player.dispose();
	},
	20000,
);

test("a figure that takes another's place on the walk is on its way from the first moment", async () => {
	const walker = await figure("maid");
	walker.go(3, WALK);
	expect(walker.player.walking).toBe(1);
	const next = await figure("maid");
	next.player.update(0, "neutral", 0);
	next.player.walkOn(walker.player.walking);
	next.go(1 / 24, WALK);
	expect(next.player.walking).toBe(1);
	expect(next.scene.quaternion.angleTo(walker.scene.quaternion)).toBeLessThan(
		1e-3,
	);
	// With no walk behind, it stands.
	const still = await figure("maid");
	still.player.walkOn(1);
	still.go(1 / 24);
	expect(still.player.walking).toBe(0);
	for (const { player } of [walker, next, still]) player.dispose();
});

test("now and then the figure glances back by itself, part of the way, and looks ahead again", async () => {
	vi.spyOn(Math, "random").mockReturnValue(0);
	const f = await figure("maid");
	// The first glance comes 20 s in and lasts 1.5 s.
	f.go(19, WALK);
	expect(Math.abs(f.headAngle())).toBeGreaterThan(115);
	f.go(1.3, WALK);
	const glance = Math.abs(f.headAngle());
	expect(glance).toBeLessThan(90);
	expect(glance).toBeGreaterThan(45);
	f.go(2, WALK);
	expect(Math.abs(f.headAngle())).toBeGreaterThan(115);
	f.player.dispose();
});

test("on the bike, without a walk and in a still picture the figure stands as before", async () => {
	const plain = await figure("maid");
	const pose = (f: Awaited<ReturnType<typeof figure>>) =>
		["Thigh_L_JNT", "Shin_R_JNT", "Head_JNT", "Spine_JNT"].map((joint) =>
			f.at(joint).toArray(),
		);
	plain.go(2);
	const riding = await figure("maid");
	riding.go(2, BIKE);
	const near = (a: number[][], b: number[][]) =>
		a.every((p, i) => p.every((v, k) => Math.abs(v - b[i]![k]!) < 1e-3));
	expect(near(pose(riding), pose(plain))).toBe(true);
	expect(riding.scene.rotation.y).toBeCloseTo(0, 3);
	// Walking, then a still frame: standing at once.
	const still = await figure("maid");
	const moving = { ...WALK, bob: 0.02, sway: 0.01 };
	const thigh = still.scene.getObjectByName("Thigh_L_JNT")!;
	const rest = thigh.quaternion.clone();
	still.go(3, moving, "neutral", 0, GLB_CHEST_UP_ZOOM);
	expect(thigh.quaternion.angleTo(rest)).toBeGreaterThan(0.1);
	still.player.update(0, "neutral", 0, 1, null, undefined, { yaw: 0 }, WALK);
	plain.player.update(0, "neutral", 0);
	expect(near(pose(still), pose(plain))).toBe(true);
	expect(still.scene.rotation.y).toBe(0);
	expect(still.scene.position.length()).toBe(0);
	// Off the walk, the figure eases back to standing.
	const off = await figure("maid");
	off.go(1.5, WALK);
	off.go(2.5);
	// At the same moment of the standing motion.
	plain.go(5);
	expect(near(pose(off), pose(plain))).toBe(true);
	for (const f of [plain, riding, still, off]) f.player.dispose();
}, 20000);

test("a figure without a spine can still face the road", () => {
	const root = new Object3D();
	const player = createGlbMotion(root, [
		new AnimationClip("motion_neutral", 1, []),
	]);
	for (let i = 1; i < 30; i++)
		expect(() =>
			player.update(
				i / 24,
				"thinking",
				0,
				1,
				null,
				undefined,
				{ yaw: 0 },
				WALK,
			),
		).not.toThrow();
	expect(Math.abs(root.rotation.y)).toBeGreaterThan(1);
	expect(Number.isFinite(root.position.y)).toBe(true);
	player.dispose();
});

test("the maid matches the two-step GLB, including the dress and ribbon, at the road's actual phase", async () => {
	const f = await figure("maid");
	const { scene, animations, parser } = await load("maid");
	const reference = new AnimationMixer(scene);
	const walker = createWalker(countryWay(createRoad(createWorld(3), 3)), 100);
	f.go(3, WALK);
	for (const pace of ["walk", "jog"] as const) {
		const name = pace === "walk" ? "motion_walk" : "motion_run";
		const clip = animations.find((a) => a.name === name)!;
		const { stepMm, stepsPerSecond } = parser.json.animations.find(
			(a: { name: string }) => a.name === name,
		).extras.gait;
		expect(gaits[pace].stride).toBe(stepMm / 1000);
		expect(gaits[pace].speed).toBeCloseTo((stepMm / 1000) * stepsPerSecond, 6);
		expect(clip.duration * stepsPerSecond).toBeCloseTo(2, 5);
		const action = reference.clipAction(clip).play();
		walker.pace = pace;
		walker.settle();
		const start = walker.pose(0, false);
		for (let i = 0; i < 36; i++) {
			// Include both a dropped background frame and a repeated one.
			const dt = i === 4 ? 0.25 : i === 6 ? 0 : 1 / 24;
			walker.step(dt);
			const pose = walker.pose(dt, false);
			const steps = (pose.walked - start.walked) / gaits[pace].stride;
			expect(pose.phase).toBeCloseTo(start.phase + steps * Math.PI, 8);
			f.go(1 / 24, pose, "neutral", 0, i % 2 ? 1 : GLB_CHEST_UP_ZOOM);
			expect(f.scene.position.length()).toBe(0);
			reference.setTime(((pose.phase / (2 * Math.PI)) % 1) * clip.duration);
			const different: string[] = [];
			scene.traverse((node) => {
				if (node.name.endsWith("_JNT")) {
					const bone = f.scene.getObjectByName(node.name)!;
					if (
						!bone.position.equals(node.position) ||
						!bone.quaternion.equals(node.quaternion)
					)
						different.push(node.name);
				}
				if (
					node instanceof Mesh &&
					node.morphTargetInfluences &&
					!node.name.startsWith("Face")
				) {
					const garment = f.scene.getObjectByName(node.name) as Mesh;
					expect(garment.morphTargetInfluences, node.name).toEqual(
						node.morphTargetInfluences,
					);
				}
			});
			expect(different, name).toEqual([]);
		}
		action.stop();
	}
	f.player.dispose();
});

test("the maid blends at the same step; running, the run keeps the upper body under a greeting and a vowel", async () => {
	const f = await figure("maid");
	const jog = { ...WALK, speed: gaits.jog.speed, phase: 1.5 * Math.PI };
	const walk = { ...WALK, phase: jog.phase };
	const bone = (name: string) =>
		f.scene.getObjectByName(name)!.quaternion.clone();
	f.go(3, walk);
	const from = bone("Thigh_L_JNT");
	f.go(1 / 24, jog);
	const to = bone("Thigh_L_JNT");
	expect(from.angleTo(to)).toBeGreaterThan(0.1);
	f.go(1 / 24, { ...walk, speed: (jog.speed + walk.speed) / 2 });
	expect(bone("Thigh_L_JNT").angleTo(from.slerp(to, 0.5))).toBeLessThan(0.001);
	f.go(1 / 24, jog);
	const arm = bone("Forearm_R_JNT");
	const hem = bone("Hem_L_JNT");
	const bow = bone("Ties_JNT");
	const chest = bone("Chest_JNT");
	f.go(1, jog, "greeting");
	// The gesture shows only in the face while she runs.
	expect(bone("Forearm_R_JNT").angleTo(arm)).toBeLessThan(1e-4);
	const runningChest = bone("Chest_JNT");
	// The Float32 track can have length slightly below one. angleTo expects unit inputs.
	expect(runningChest).toEqual(chest);
	expect(runningChest.normalize().angleTo(chest.normalize())).toBeLessThan(
		1e-4,
	);
	expect(bone("Thigh_L_JNT")).toEqual(to);
	expect(bone("Hem_L_JNT")).toEqual(hem);
	expect(bone("Ties_JNT")).toEqual(bow);
	f.player.update(5.2, "speaking", 0.7, 1, null, [1, 0, 0, 0, 0], undefined, {
		...jog,
		phase: jog.phase + Math.PI,
	});
	const face = f.scene.getObjectByName("Face") as Mesh;
	expect(face.morphTargetInfluences![face.morphTargetDictionary!.A!]).toBe(1);
	expect(bone("Thigh_L_JNT").angleTo(to)).toBeGreaterThan(0.3);
	f.player.dispose();
});

test("walking, the maid's gestures still take over her upper body over the steps", async () => {
	const f = await figure("maid");
	const walk = { ...WALK, phase: 1.5 * Math.PI };
	const bone = (name: string) =>
		f.scene.getObjectByName(name)!.quaternion.clone();
	f.go(3, walk);
	const arm = bone("Forearm_R_JNT");
	const thigh = bone("Thigh_L_JNT");
	f.go(1, walk, "greeting");
	expect(bone("Forearm_R_JNT").angleTo(arm)).toBeGreaterThan(0.2);
	expect(bone("Thigh_L_JNT")).toEqual(thigh);
	f.player.dispose();
});

test("the maid's curl bends through each movement and returns to the first pose at the loop", async () => {
	const { animations } = await load("maid");
	const body = animations.filter((clip) => !clip.name.startsWith("face_"));
	expect(body).toHaveLength(26);
	// Single cockpit actions such as closing the hood end in a new pose.
	const actions = body.filter(
		(clip) => !clip.name.startsWith("motion_cockpit_"),
	);
	expect(actions).toHaveLength(16);
	expect(
		actions.filter((a) => a.name.startsWith("motion_lab_")).map((a) => a.name),
	).toEqual([
		"motion_lab_bench",
		"motion_lab_inspect",
		"motion_lab_notice",
		"motion_lab_turn",
	]);
	for (const clip of actions) {
		for (const joint of ["AhogeBend_JNT", "AhogeTip_JNT"]) {
			const track = clip.tracks.find((t) => t.name === joint + ".quaternion")!;
			const first = track.values.slice(0, 4);
			expect(track.values.slice(-4), clip.name).toEqual(first);
			expect(
				track.values.some(
					(value, i) => Math.abs(value - first[i % 4]!) > 0.0001,
				),
				clip.name,
			).toBe(true);
		}
	}
});

test("lab clips leave mouth articulation live and release all joints on exit", async () => {
	const { scene, animations } = await load("maid");
	const pearl = scene.getObjectByName("Pearl_lights_head") as Mesh;
	const pos = pearl.geometry.getAttribute("position");
	expect(pos.count).toBe(596);
	for (let i = 0; i < pos.count; i++)
		expect(Math.abs(pos.getX(i))).toBeGreaterThan(0.045);
	const player = createGlbMotion(scene, animations);
	const arm = scene.getObjectByName("Wrist_L_JNT")!;
	const point = () => arm.getWorldPosition(new Vector3());
	const pose = {
		activity: "bench",
		x: 7.78,
		y: 6.91,
		sample: 2.4,
		yaw: 0,
		gaze: 0,
		tilt: 0,
	} as const;
	player.update(0, "neutral", 0);
	const rest = point();
	for (let i = 1; i <= 24; i++)
		player.update(
			i / 24,
			"speaking",
			0.7,
			1,
			null,
			[1, 0, 0, 0, 0],
			undefined,
			null,
			pose,
		);
	expect(point().z).toBeGreaterThan(0.39);
	const face = scene.getObjectByName("Face") as Mesh;
	expect(face.morphTargetInfluences![face.morphTargetDictionary!.A!]).toBe(1);
	player.update(0, "neutral", 0);
	expect(point().distanceTo(rest)).toBeLessThan(0.00001);
	player.dispose();
});
