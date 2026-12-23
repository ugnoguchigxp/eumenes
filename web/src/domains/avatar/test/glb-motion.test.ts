import { readFileSync } from "node:fs";
import {
	AnimationClip,
	Bone,
	Mesh,
	NumberKeyframeTrack,
	Object3D,
	QuaternionKeyframeTrack,
	Quaternion,
	Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, test } from "bun:test";
import type { AvatarCue } from "../contracts";
import { createGlbMotion } from "../glb/motion";
import { createMouthMotion } from "../glb/mouth";

function rig() {
	const face = new Mesh();
	face.morphTargetDictionary = {
		ParamMouthOpenY: 0,
		VowelE: 1,
		ParamMouthForm: 2,
	};
	face.morphTargetInfluences = [0, 0, 0];
	const clip = (name: string, x: number) =>
		new AnimationClip(name, 1, [
			new NumberKeyframeTrack(".position[x]", [0, 1], [0, x]),
			new NumberKeyframeTrack(
				".morphTargetInfluences",
				[0, 1],
				[1, 1, 0.4, 1, 1, 0.4],
			),
		]);
	const player = createGlbMotion(face, [
		clip("motion_neutral", 0),
		clip("motion_speaking", 1),
		clip("motion_agreeing", 2),
		clip("motion_curious", 3),
		clip("motion_greeting", 4),
		clip("emotion_enjoyment", 5),
	]);
	return { face, player };
}

test("the audio envelope owns opening even during a silent expressive gesture", () => {
	const { face, player } = rig();
	player.update(0.1, "greeting", 0);
	expect(face.morphTargetInfluences).toEqual([0, 0, expect.closeTo(0.4)]);
	player.update(0.2, "speaking", 0.35);
	expect(face.morphTargetInfluences![0]).toBe(0.35);
	player.update(0.3, "speaking", 1);
	expect(face.morphTargetInfluences![0]).toBe(0.7);
	player.update(0.4, "neutral", 0);
	expect(face.morphTargetInfluences![0]).toBe(0);
	player.dispose();
});

test("traced lips change shape with the voice and close smoothly when it stops", () => {
	const face = new Mesh();
	face.morphTargetDictionary = {
		ParamMouthOpenY: 0,
		SpeechSpread: 1,
		SpeechRound: 2,
		"Mouth form": 3,
	};
	const weights = (face.morphTargetInfluences = [0, 0, 0, 0]);
	const clip = (name: string) =>
		new AnimationClip(name, 1, [
			new NumberKeyframeTrack(
				".morphTargetInfluences",
				[0, 1],
				[0.5, 0.5, 0.5, 0.4, 0.5, 0.5, 0.5, 0.4],
			),
		]);
	const player = createGlbMotion(face, [
		clip("motion_neutral"),
		clip("motion_speaking"),
	]);
	let frame = 0;
	function play(level: number, frames = 24) {
		for (let i = 0; i < frames; i++) {
			player.update(++frame / 60, level ? "speaking" : "neutral", level);
		}
	}

	play(0.115);
	expect(weights[2]).toBeGreaterThan(weights[1]!);
	play(0.245);
	expect(weights[1]).toBeGreaterThan(weights[0]!);
	play(0.32);
	const beforePeak = weights[0]!;
	play(0.7, 1);
	expect(weights[0]!).toBeLessThan(beforePeak + 0.38);
	play(0.7);
	expect(weights[0]).toBeCloseTo(0.83);
	play(0, 1);
	expect(weights[0]).toBeGreaterThan(0);
	play(0);
	expect(weights.slice(0, 3)).toEqual([0, 0, 0]);
	expect(weights[3]).toBeCloseTo(0.4);

	play(0.5);
	player.update(0, "neutral", 0);
	expect(weights.slice(0, 3)).toEqual([0, 0, 0]);
	player.dispose();
});

test("the bundled maid uses complete vowel poses across the face and clears the speaking clip's mouth when silent", async () => {
	const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
	const bytes = readFileSync("web/public/avatars/maid.glb");
	const { scene, animations } = await loader.parseAsync(
		new Uint8Array(bytes).buffer,
		"",
	);
	const player = createGlbMotion(scene, animations);
	const parts = [
		"Face",
		"Face_Mouth",
		"Face_LipEdge",
		"Face_Lip",
		"Face_Teeth",
		"Face_Tongue",
	];
	const keys = ["Talk", "A", "I", "U", "E", "O"];
	function check(expected: number[]) {
		for (const name of parts) {
			const mesh = scene.getObjectByName(name) as Mesh;
			const weights = keys.map(
				(key) => mesh.morphTargetInfluences![mesh.morphTargetDictionary![key]!],
			);
			expect(weights, name).toEqual(expected);
		}
	}
	for (let i = 0; i < 5; i++) {
		const mix: [number, number, number, number, number] = [0, 0, 0, 0, 0];
		mix[i] = 1;
		player.update((i + 1) / 10, "speaking", 0.7, 1, null, mix);
		check([0, ...mix]);
	}
	player.update(0.6, "speaking", 0.4);
	check([0.4, 0, 0, 0, 0, 0]);
	player.update(0.7, "speaking", 0);
	check([0, 0, 0, 0, 0, 0]);

	// The surprised pose already has an open mouth. During a vowel the
	// jaw must match that vowel alone, while the eyes remain surprised.
	const face = scene.getObjectByName("Face") as Mesh;
	const position = face.geometry.attributes.position!;
	const base = position.clone();
	for (let i = 8; i <= 20; i++) {
		player.update(i / 10, "surprised", 0.7, 1, null, [1, 0, 0, 0, 0]);
	}
	const dict = face.morphTargetDictionary!;
	expect(face.morphTargetInfluences![dict.Astonished!]).toBeGreaterThan(0.7);
	const vowel = face.geometry.morphAttributes.position![dict.A!]!;
	const vertex = new Vector3();
	let jawError = 0;
	let eyeMotion = 0;
	for (let i = 0; i < base.count; i++) {
		// Compare before skinning so head rotation cannot affect the result.
		Mesh.prototype.getVertexPosition.call(face, i, vertex);
		const dy = vertex.y - base.getY(i);
		if (base.getY(i) < 1.388)
			jawError = Math.max(jawError, Math.abs(dy - vowel.getY(i)));
		else eyeMotion = Math.max(eyeMotion, Math.abs(dy));
	}
	expect(jawError).toBeLessThan(1e-6);
	expect(eyeMotion).toBeGreaterThan(0.001);
	player.update(2.1, "surprised", 0);
	expect(position.array).toEqual(base.array);
	player.dispose();
});

test.each(["maid", "batler"])(
	"%s turns its body but keeps the animated face and gaze when focused",
	async (name) => {
		const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
		const bytes = readFileSync(`web/public/avatars/${name}.glb`);
		const { scene, animations } = await loader.parseAsync(
			new Uint8Array(bytes).buffer,
			"",
		);
		const player = createGlbMotion(scene, animations);
		const rotation = (joint: string) =>
			scene
				.getObjectByName(joint)!
				.getWorldQuaternion(new Quaternion())
				.normalize();
		const iris = scene.getObjectByName("Face_Iris") as Mesh | undefined;
		const pose = () => {
			scene.updateMatrixWorld(true);
			// The maid's irises are skinned to the head. Batler has two animated eyes.
			const gaze = iris
				? iris
						.localToWorld(iris.getVertexPosition(0, new Vector3()))
						.sub(
							scene
								.getObjectByName("Head_JNT")!
								.getWorldPosition(new Vector3()),
						)
				: undefined;
			return {
				chest: rotation("Chest_JNT"),
				neck: rotation("Neck_JNT"),
				head: rotation("Head_JNT"),
				gaze,
				eyes: iris ? [] : [rotation("Eye_L_JNT"), rotation("Eye_R_JNT")],
			};
		};
		const bow: AvatarCue = {
			key: "bow",
			emotion: "apologetic",
			motion: "downcast",
			intensity: 1,
			speaking: false,
		};
		for (let i = 0; i <= 15; i++) {
			const draw = (yaw: number, focusCamera?: boolean) => {
				player.update(i / 10, "neutral", 0, 1, i ? bow : null, undefined, {
					yaw,
					focusCamera,
				});
				return pose();
			};
			const front = draw(0);
			const yaw = i % 2 ? -60 : 40;
			const angle = (Math.abs(yaw) * Math.PI) / 180;
			const focused = draw(yaw);
			expect(focused.chest.angleTo(front.chest)).toBeCloseTo(angle, 5);
			expect(focused.neck.angleTo(front.neck)).toBeCloseTo(angle / 2, 5);
			expect(focused.head.angleTo(front.head)).toBeLessThan(1e-5);
			if (name === "maid") {
				expect(focused.gaze!.distanceTo(front.gaze!)).toBeLessThan(1e-5);
			} else {
				for (const [index, eye] of focused.eyes.entries())
					expect(eye.angleTo(front.eyes[index]!)).toBeLessThan(1e-5);
			}
			const turned = draw(yaw, false);
			expect(turned.head.angleTo(front.head)).toBeCloseTo(angle, 5);
			expect(turned.chest.angleTo(focused.chest)).toBeLessThan(1e-5);
		}
		player.dispose();
	},
);

test("separate jaw and lip keys drive both surfaces on older exports", () => {
	const face = new Mesh();
	const lips = new Mesh();
	for (const mesh of [face, lips]) {
		mesh.morphTargetDictionary = {
			ParamMouthOpenY: 0,
			VowelA: 1,
			VowelI: 2,
			VowelU: 3,
			VowelE: 4,
			VowelO: 5,
			Frown: 6,
		};
		mesh.morphTargetInfluences = [0, 0, 0, 0, 0, 0, 0.2];
	}
	const mouth = createMouthMotion(new Object3D().add(face, lips));
	mouth.update(1, 1 / 24, 0.7, [0, 1, 0, 0, 0]);
	expect(face.morphTargetInfluences).toEqual([0.24, 0, 1, 0, 0, 0, 0.2]);
	expect(lips.morphTargetInfluences).toEqual(face.morphTargetInfluences);
	mouth.update(2, 1 / 24, 0.7, [0.4, 0, 0, 0.6, 0]);
	expect(face.morphTargetInfluences![0]).toBeCloseTo(0.524, 5);
	expect(face.morphTargetInfluences?.slice(1, 6)).toEqual([0.4, 0, 0, 0.6, 0]);
	mouth.update(3, 1 / 24, 0);
	expect(face.morphTargetInfluences).toEqual([0, 0, 0, 0, 0, 0, 0.2]);
});

test("batler uses the preview's vowel poses and restores the authored smile between frames", () => {
	const face = new Mesh();
	face.morphTargetDictionary = {
		ParamMouthOpenY: 0,
		SpeechSpread: 1,
		SpeechRound: 2,
		"Mouth form": 3,
	};
	const weights = (face.morphTargetInfluences = [0, 0, 0, 0.2]);
	const mouth = createMouthMotion(face);
	mouth.update(1, 1 / 24, 0.7, [0, 1, 0, 0, 0]);
	expect(weights).toEqual([0.008, 0.94, 0, 0.39]);
	mouth.restore();
	mouth.update(2, 1 / 24, 0.7, [0, 0, 0, 0, 1]);
	expect(weights).toEqual([0.46, 0, 0.84, 0.2]);
	mouth.restore();
	mouth.update(3, 1 / 24, 0.7, [0, 0, 1, 0, 0]);
	expect(weights[0]).toBeLessThan(0.1);
	expect(weights[2]).toBe(0.78);
});

test("one emotion spans speech clauses, finishes once and fades into continuing speech", () => {
	const { face, player } = rig();
	for (let i = 1; i <= 18; i++) {
		player.update(i / 10, "greeting", 0.2, 1, {
			key: String(i),
			gestureKey: "utterance",
			speaking: true,
			emotion: "joy",
			motion: "greeting",
		});
		if (i === 8) expect(face.position.x).toBeCloseTo(4, 1);
	}
	expect(face.position.x).toBeLessThan(1);
	expect(face.position.x).toBeGreaterThan(0.6);
	player.update(0, "neutral", 0);
	expect(face.position.x).toBe(0);
	player.dispose();
});

test("thinking and listening use distinct actions and blend out when interrupted", () => {
	const { face, player } = rig();
	for (let i = 1; i <= 8; i++) player.update(i / 10, "thinking", 0);
	expect(face.position.x).toBeCloseTo(2.4, 1);
	player.update(0.85, "listening", 0);
	expect(face.position.x).toBeGreaterThan(1.5);
	for (let i = 9; i <= 16; i++) player.update(i / 10, "listening", 0);
	expect(face.position.x).toBeCloseTo(1.6, 1);
	for (let i = 17; i <= 32; i++) player.update(i / 10, "neutral", 0);
	expect(face.position.x).toBe(0);
	player.dispose();
});

// A figure whose clips are told apart by how far they move `position.x`; the sadness clip lasts
// four seconds and the joints from the waist to the head hang one above the other.
function figure() {
	const face = new Mesh();
	face.morphTargetDictionary = { ParamMouthOpenY: 0 };
	face.morphTargetInfluences = [0];
	const rootJoint = new Bone();
	rootJoint.name = "Root_JNT";
	face.add(rootJoint);
	const joints = ["Spine_JNT", "Chest_JNT", "Neck_JNT", "Head_JNT"].map(
		(name) => {
			const joint = new Bone();
			joint.name = name;
			joint.position.set(0, 0.1, 0);
			return joint;
		},
	);
	let parent: Object3D = rootJoint;
	for (const joint of joints) {
		parent.add(joint);
		parent = joint;
	}
	const head = joints[3]!;
	const turned = (name: string, ...names: string[]) =>
		names.map(
			(joint) =>
				new QuaternionKeyframeTrack(
					`${joint}.quaternion`,
					[0, 4],
					[0, 0, 0, 1, 0, 0, 0, 1],
				),
		);
	const clip = (name: string, x: number, duration: number, animated: boolean) =>
		new AnimationClip(name, duration, [
			new NumberKeyframeTrack(".position[x]", [0, duration], [0, x]),
			// The chest is never animated: only the lean may ever touch it.
			...(animated ? turned(name, "Spine_JNT", "Neck_JNT", "Head_JNT") : []),
		]);
	const player = createGlbMotion(face, [
		clip("motion_neutral", 0, 1, true),
		clip("motion_speaking", 1, 1, true),
		clip("motion_agreeing", 2, 1, true),
		clip("motion_curious", 3, 1, true),
		clip("emotion_enjoyment", 5, 2, true),
		clip("emotion_sadness", 20, 4, true),
	]);
	let time = 0;
	player.update(0, "neutral", 0);
	const run = (
		seconds: number,
		motion: Parameters<typeof player.update>[1],
		cue?: AvatarCue | null,
		intensity = 1,
	) => {
		const end = time + seconds;
		while (time < end - 1e-9) {
			time += 0.05;
			player.update(time, motion, 0, intensity, cue);
		}
	};
	const pose = () => {
		face.updateMatrixWorld(true);
		return {
			position: head.getWorldPosition(new Vector3()),
			turn: head.getWorldQuaternion(new Quaternion()),
		};
	};
	return {
		face,
		player,
		run,
		pose,
		now: () => time,
		still: () => {
			time = 0;
			player.update(0, "neutral", 0);
		},
	};
}

const apology: AvatarCue = {
	key: "voice:1:0",
	gestureKey: "voice:1",
	motion: "speaking",
	emotion: "apologetic",
	speaking: true,
};

test("an emotion's gesture plays to its end after the cue is gone and a listening phase starts", () => {
	const { face, run } = figure();
	run(1, "speaking", apology);
	run(1.5, "neutral");
	// Still the sadness clip (x = 5t) and not a nod (at most 2) at 2.5 seconds.
	expect(face.position.x).toBeGreaterThan(10);
	run(1, "listening");
	expect(face.position.x).toBeGreaterThan(14);
	// The clip ends at 4 seconds. The nod that follows is played once: it holds near its end pose
	// and then fades for good.
	run(1.4, "listening");
	expect(face.position.x).toBeGreaterThan(1.5);
	expect(face.position.x).toBeLessThan(2.5);
	run(0.7, "listening");
	let previous = Infinity;
	for (let i = 0; i < 100; i++) {
		run(0.05, "listening");
		expect(face.position.x).toBeLessThanOrEqual(previous + 1e-9);
		previous = face.position.x;
	}
	expect(face.position.x).toBe(0);
});

test("the gesture continues through a gap and the next clause of the same utterance and emotion", () => {
	const { face, run } = figure();
	run(1, "speaking", apology);
	expect(face.position.x).toBeCloseTo(5, 0);
	run(0.5, "neutral");
	run(0.5, "speaking", { ...apology, key: "voice:1:1" });
	expect(face.position.x).toBeGreaterThan(9);
	// A different emotion starts its own gesture from the beginning.
	run(0.5, "speaking", { ...apology, key: "voice:1:2", emotion: "sadness" });
	expect(face.position.x).toBeLessThan(7);
});

test("another utterance, thinking or a still frame cut the gesture short", () => {
	for (const [motion, cue] of [
		["thinking", undefined],
		[
			"speaking",
			{ key: "voice:2:0", gestureKey: "voice:2", motion: "speaking" },
		],
	] as const) {
		const { face, run } = figure();
		run(1, "speaking", apology);
		run(1, motion, cue);
		expect(face.position.x).toBeLessThan(3.5);
	}
	const { face, run, still } = figure();
	run(1, "speaking", apology);
	still();
	expect(face.position.x).toBe(0);
	run(0.5, "neutral");
	expect(face.position.x).toBe(0);
});

test("another emotion of the same utterance replaces the gesture", () => {
	const { face, run } = figure();
	run(1, "speaking", apology);
	run(1, "speaking", { ...apology, emotion: "enjoyment" });
	expect(face.position.x).toBeLessThan(5.2);
	expect(face.position.x).toBeGreaterThan(2);
});

test("the sadness gesture leans the upper body down and returns to the idle pose", () => {
	const { run, pose, still } = figure();
	run(0.5, "neutral");
	const idle = pose();
	run(1.7, "speaking", apology);
	const bowed = pose();
	expect(idle.position.y - bowed.position.y).toBeGreaterThan(0.005);
	expect(bowed.position.z).toBeGreaterThan(0.04);
	expect(bowed.turn.angleTo(idle.turn)).toBeCloseTo((30 * Math.PI) / 180, 1);
	// It never builds up, however long the plateau lasts.
	run(0.3, "speaking", apology);
	expect(pose().turn.angleTo(idle.turn)).toBeCloseTo(
		bowed.turn.angleTo(idle.turn),
		4,
	);
	run(5, "neutral");
	const after = pose();
	expect(after.position.distanceTo(idle.position)).toBeLessThan(1e-9);
	expect(after.turn.angleTo(idle.turn)).toBeLessThan(1e-9);
	still();
	run(0.5, "neutral");
	expect(pose().position.distanceTo(idle.position)).toBeLessThan(1e-9);
});

test("a downcast emotion leans less than an apology and the lean follows the display strength", () => {
	const lean = (emotion: AvatarCue["emotion"], intensity: number) => {
		const { run, pose } = figure();
		run(0.5, "neutral");
		const idle = pose();
		run(1.8, "speaking", { ...apology, emotion }, intensity);
		return pose().turn.angleTo(idle.turn);
	};
	const full = lean("sadness", 1);
	expect(full).toBeCloseTo((18 * Math.PI) / 180, 1);
	expect(lean("worry", 1)).toBeCloseTo(full, 5);
	expect(lean("empathy", 1)).toBeCloseTo(full, 5);
	expect(lean("sadness", 0.5)).toBeCloseTo(full / 2, 2);
	expect(lean("apologetic", 1)).toBeGreaterThan(full);
});

test("other gestures do not lean", () => {
	const { run, pose } = figure();
	run(0.5, "neutral");
	const idle = pose();
	run(1, "speaking", { ...apology, emotion: "joy" });
	expect(pose().turn.angleTo(idle.turn)).toBeLessThan(1e-9);
});

const reply = (
	cue: string,
	runId: string | undefined,
	emotion = "apologetic",
) =>
	({
		key: `${cue}:0`,
		gestureKey: cue,
		motion: "speaking",
		speaking: true,
		emotion,
		...(runId ? { runId } : {}),
	}) as AvatarCue;

test("the cue of the same answer and emotion carries the gesture on, even after it has ended", () => {
	const { face, run } = figure();
	run(1, "speaking", reply("message:1", "run-1"));
	const before = face.position.x;
	run(0.5, "speaking", reply("voice:1", "run-1"));
	// The clip keeps going (x = 5t), it does not start over.
	expect(face.position.x).toBeGreaterThan(before + 1.5);
	run(1, "speaking", reply("voice:1", "run-1"));
	expect(face.position.x).toBeGreaterThan(9);
	// Ended and faded: another cue of the same answer does not play it again.
	run(4, "neutral");
	expect(face.position.x).toBe(0);
	run(1, "speaking", reply("voice:2", "run-1"));
	// Only the speaking loop (x = 1) shows, not the sadness clip (up to 20) again.
	expect(face.position.x).toBeLessThan(1.2);
});

test("another run, no run or another emotion is another utterance as before", () => {
	for (const next of [
		reply("voice:1", "run-2"),
		reply("voice:1", undefined),
		reply("voice:1", "run-1", "enjoyment"),
	]) {
		const { face, run } = figure();
		run(1.5, "speaking", reply("message:1", "run-1"));
		const before = face.position.x;
		// A new gesture starts over: the sadness clip had reached x = 7.5, the new one is near its start.
		run(0.5, "speaking", next);
		expect(face.position.x).toBeLessThan(before);
	}
	// Without a run on the first cue nothing is shared either.
	const { face, run } = figure();
	run(1.5, "speaking", reply("message:1", undefined));
	const before = face.position.x;
	run(0.5, "speaking", reply("voice:1", undefined));
	expect(face.position.x).toBeLessThan(before);
});

test("a downcast gesture without an emotion droops even right after a bow", () => {
	const { run, pose } = figure();
	run(0.5, "neutral");
	const idle = pose();
	run(5, "speaking", apology);
	run(5, "neutral");
	run(1.8, "downcast", {
		key: "plain:0",
		gestureKey: "plain",
		motion: "downcast",
		speaking: false,
	});
	expect(pose().turn.angleTo(idle.turn)).toBeCloseTo((18 * Math.PI) / 180, 1);
});
