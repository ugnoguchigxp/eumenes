import { AnimationClip, Mesh, NumberKeyframeTrack } from "three";
import { expect, test } from "vitest";
import { createGlbMotion } from "../glb/motion";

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
